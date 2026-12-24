import { z } from "zod";
import { monthKeyToNumber, numberToMonthKey, periodoKey } from "../finance/monthMap";
import { parseDecimalBR } from "../finance/format";
import { faturaDoCartao, limiteDoCartao, mesAnterior } from "../finance/cartoes";
import { possiveisPagamentosJaLancados } from "../finance/faturas";
import { monthSummary } from "../finance/summary";
import type { FinanceState, MonthKey } from "../finance/types";
import {
  AgentError,
  carregarEstado,
  chamar,
  falhaDoBanco,
  hojeBrasilia,
  parsePeriodo,
  type AgentDeps,
  type AgentResult,
} from "./core";
import { dataSchema, dinheiroSchema, exigirUuid, idemSchema, lerCorpo } from "./ops";
import { r2 } from "./month";
import { norm, type Falha } from "./resolve";

// Cartões pela integração: listar, criar, editar, pagar fatura e ajustar fatura inicial.
// A conta de limite e de fatura vem do MESMO módulo da tela (finance/cartoes.ts e faturas.ts).
// Regras finais no banco: db/20261222_agent_cartoes.sql.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX = 999_999_999;
const duasCasas = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

const nomeSchema = z
  .string({ invalid_type_error: "nome deve ser texto" })
  .trim()
  .min(1, "nome é obrigatório")
  .max(60, "nome deve ter até 60 caracteres");

const diaSchema = (campo: string) =>
  z.union([z.number().int(`${campo} deve ser um dia de 1 a 31`).min(1, `${campo} deve ser um dia de 1 a 31`).max(31, `${campo} deve ser um dia de 1 a 31`), z.null()], {
    errorMap: () => ({ message: `${campo} deve ser um dia de 1 a 31 (ou null para limpar)` }),
  });

const limiteSchema = z
  .union([z.number(), z.string(), z.null()], { errorMap: () => ({ message: "limite deve ser um valor em reais maior que zero (ou null para limpar)" }) })
  .transform((v, ctx): number | null => {
    if (v === null) return null;
    const n = typeof v === "number" ? (Number.isFinite(v) ? v : null) : v.trim() ? parseDecimalBR(v) : null;
    if (n === null || n <= 0 || n > MAX || !duasCasas(n)) {
      ctx.addIssue({ code: "custom", message: "limite deve ser um valor em reais maior que zero, com até 2 casas (ou null para limpar)" });
      return z.NEVER;
    }
    return Math.round(n * 100) / 100;
  });

export const criarCartaoSchema = z.object({
  nome: nomeSchema,
  dia_fechamento: diaSchema("dia_fechamento").optional(),
  dia_vencimento: diaSchema("dia_vencimento").optional(),
  limite: limiteSchema.optional(),
});
export const editarCartaoSchema = z
  .object({
    nome: nomeSchema.optional(),
    dia_fechamento: diaSchema("dia_fechamento").optional(),
    dia_vencimento: diaSchema("dia_vencimento").optional(),
    limite: limiteSchema.optional(),
  })
  .refine((o) => Object.values(o).some((v) => v !== undefined), {
    message: "envie pelo menos um campo: nome, dia_fechamento, dia_vencimento ou limite (null limpa)",
  });

const periodoSchema = z.string({ invalid_type_error: "deve ser texto AAAA-MM" }).trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "use o formato AAAA-MM (ex.: 2026-12)");

export const pagamentoFaturaSchema = z.object({
  valor: dinheiroSchema,
  /** Mês em que o pagamento conta (o mês da coluna "Pago" da tela). Padrão: o mês da `data`, ou o atual. */
  mes: periodoSchema.optional(),
  data: dataSchema.optional(),
  idempotency_key: idemSchema.optional(),
  confirmar_duplicidade: z.boolean().optional(),
});

export const faturaInicialSchema = z.object({
  valor: z
    .union([z.number(), z.string()], { errorMap: () => ({ message: "valor é obrigatório (zero limpa)" }) })
    .transform((v, ctx): number => {
      const n = typeof v === "number" ? (Number.isFinite(v) ? v : null) : v.trim() ? parseDecimalBR(v) : null;
      if (n === null || n < 0 || n > MAX || !duasCasas(n)) {
        ctx.addIssue({ code: "custom", message: "valor deve ser zero ou maior, com até 2 casas (zero limpa)" });
        return z.NEVER;
      }
      return Math.round(n * 100) / 100;
    }),
});

// ---------------------------------------------------------------------------
// Localizar cartão (id ou nome)
// ---------------------------------------------------------------------------
interface CartaoRef {
  id: string;
  nome: string;
}

export function localizarCartao(entrada: string, cartoes: CartaoRef[]): { ok: true; cartao: CartaoRef } | Falha {
  const texto = entrada.trim();
  if (!texto) return { ok: false, status: 400, codigo: "requisicao_invalida", mensagem: "Informe o cartão (nome ou id)." };
  if (UUID_RE.test(texto)) {
    const c = cartoes.find((x) => x.id.toLowerCase() === texto.toLowerCase());
    return c ? { ok: true, cartao: c } : { ok: false, status: 404, codigo: "cartao_nao_encontrado", mensagem: "Cartão não encontrado neste workspace." };
  }
  const n = norm(texto);
  const exatos = cartoes.filter((c) => norm(c.nome) === n);
  const achados = exatos.length ? exatos : cartoes.filter((c) => norm(c.nome).includes(n));
  if (achados.length === 1) return { ok: true, cartao: achados[0] };
  if (achados.length > 1) {
    return {
      ok: false, status: 422, codigo: "cartao_ambiguo",
      mensagem: `Mais de um cartão combina com "${texto}". Use o id do que você quer.`,
      extra: { candidatos: achados.map((c) => ({ id: c.id, nome: c.nome })) },
    };
  }
  return {
    ok: false, status: 404, codigo: "cartao_nao_encontrado",
    mensagem: `Não encontrei o cartão "${texto}". Chame listar_cartoes (GET /api/agent/cartoes) para ver os que existem.`,
    ...(cartoes.length ? { extra: { cartoes: cartoes.map((c) => ({ id: c.id, nome: c.nome })) } } : {}),
  };
}

async function idDoCartao(deps: AgentDeps, key: string, ref: string): Promise<{ id: string; nome: string | null }> {
  const texto = ref.trim();
  if (UUID_RE.test(texto)) return { id: texto.toLowerCase(), nome: null };
  const r = await chamar<{ cartoes: CartaoRef[] }>(deps, "finan_agent_referencias", { p_key: key });
  const f = localizarCartao(texto, r.cartoes ?? []);
  if (!f.ok) throw new AgentError(f.status, f.codigo, f.mensagem, f.extra);
  return { id: f.cartao.id, nome: f.cartao.nome };
}

// ---------------------------------------------------------------------------
// Montagem das respostas (números iguais aos da tela)
// ---------------------------------------------------------------------------
function cartaoOut(state: FinanceState, mes: MonthKey, cardId: string) {
  const c = state.cartoes.find((x) => x.id === cardId);
  if (!c) return null;
  const ano = state.ano;
  const ant = mesAnterior(mes);
  const fa = ant ? faturaDoCartao(state, ant, cardId) : null;
  return {
    id: c.id,
    nome: c.nome,
    dia_fechamento: c.diaFechamento ?? null,
    dia_vencimento: c.diaVencimento ?? null,
    ...limiteDoCartao(state, mes, cardId),
    fatura: { periodo: periodoKey(ano, mes), ...faturaDoCartao(state, mes, cardId) },
    mes_anterior:
      fa && ant
        ? { periodo: periodoKey(ano, ant), fatura_anterior: fa.fatura_anterior, pago: fa.pago, restante_anterior: fa.restante_anterior, compras_do_mes: fa.compras_do_mes, total_em_aberto: fa.total_em_aberto }
        : null,
    fatura_inicial_digitada: c.faturaInicial[mes] ?? null,
  };
}

function resumoDoMes(state: FinanceState, mes: MonthKey) {
  const s = monthSummary(state, mes);
  return {
    periodo: periodoKey(state.ano, mes),
    saida_real_total: r2(s.saidaRealTotal),
    saldo_real: r2(s.saldoReal),
    saldo_final_real: r2(s.saldoFinalReal),
  };
}

const NOTA_LIMITE =
  "Limite usado = compras do mês no cartão, a mesma conta da tela (não inclui fatura antiga em aberto).";
const NOTA_PAGAMENTO =
  "Cada pagamento é um registro único (valor, data, origem). Ele conta UMA vez nas saídas do mês em que foi pago e baixa o restante da fatura anterior daquele mês. Não lance o mesmo pagamento também como lançamento comum.";

// ---------------------------------------------------------------------------
// GET /cartoes?mes=AAAA-MM
// ---------------------------------------------------------------------------
export async function agentCartoes(deps: AgentDeps, key: string, periodo?: string | null): Promise<AgentResult> {
  const p = periodo?.trim() || hojeBrasilia(deps).slice(0, 7);
  const { ano, mes } = parsePeriodo(p);
  const state = await carregarEstado(deps, key, ano);
  const cartoes = state.cartoes.map((c) => cartaoOut(state, mes, c.id));
  return { status: 200, body: { periodo: p, cartoes, nota_limite: NOTA_LIMITE, nota_pagamento: NOTA_PAGAMENTO } };
}

async function recarregar(deps: AgentDeps, key: string, ano: number): Promise<FinanceState | null> {
  try {
    return await carregarEstado(deps, key, ano);
  } catch {
    return null; // o que foi pedido já foi gravado; só faltam os números novos
  }
}

// ---------------------------------------------------------------------------
// POST /cartoes
// ---------------------------------------------------------------------------
export async function agentCriarCartao(deps: AgentDeps, key: string, corpo: unknown): Promise<AgentResult> {
  const d = lerCorpo(criarCartaoSchema, corpo);
  const resp = await chamar<{ ok: boolean; cartao?: Record<string, unknown> }>(deps, "finan_agent_criar_cartao", { p_key: key, p_dados: d });
  if (!resp.ok) falhaDoBanco(resp);
  return { status: 201, body: { criado: true, cartao: resp.cartao } };
}

// ---------------------------------------------------------------------------
// PATCH /cartoes/{id ou nome}
// ---------------------------------------------------------------------------
export async function agentEditarCartao(deps: AgentDeps, key: string, ref: string, corpo: unknown): Promise<AgentResult> {
  const d = lerCorpo(editarCartaoSchema, corpo);
  const { id } = await idDoCartao(deps, key, ref);
  const resp = await chamar<{ ok: boolean; cartao?: { id: string } }>(deps, "finan_agent_editar_cartao", { p_key: key, p_id: id, p_dados: d });
  if (!resp.ok) falhaDoBanco(resp);
  const hoje = hojeBrasilia(deps);
  const { ano, mes } = parsePeriodo(hoje.slice(0, 7));
  const state = await recarregar(deps, key, ano);
  return { status: 200, body: { alterado: true, cartao: state ? cartaoOut(state, mes, id) ?? resp.cartao : resp.cartao, nota_limite: NOTA_LIMITE } };
}

// ---------------------------------------------------------------------------
// POST /cartoes/{id ou nome}/pagamentos
// ---------------------------------------------------------------------------
export async function agentRegistrarPagamentoFatura(
  deps: AgentDeps,
  key: string,
  ref: string,
  corpo: unknown,
  idempotencyHeader?: string | null,
): Promise<AgentResult> {
  const d = lerCorpo(pagamentoFaturaSchema, corpo);
  const idem = d.idempotency_key ?? (idempotencyHeader?.trim() || undefined);
  // O pagamento conta no mês em que foi feito (coluna "Pago" da tela), salvo se `mes` disser outro.
  const periodo = d.mes ?? (d.data ?? hojeBrasilia(deps)).slice(0, 7);
  const { ano, mes } = parsePeriodo(periodo);
  const { id: cardId } = await idDoCartao(deps, key, ref);

  const antes = await carregarEstado(deps, key, ano);
  if (!antes.cartoes.some((c) => c.id === cardId)) {
    throw new AgentError(404, "cartao_nao_encontrado", "Cartão não encontrado neste workspace.");
  }

  // Não contar duas vezes: se já existe um lançamento comum que parece ser este pagamento, avisa antes.
  if (!d.confirmar_duplicidade) {
    const parecidos = possiveisPagamentosJaLancados(antes, mes, cardId, d.valor);
    if (parecidos.length > 0) {
      const l = parecidos[0];
      throw new AgentError(
        409,
        "possivel_pagamento_ja_lancado",
        `Já existe o lançamento "${l.descricao}" de R$ ${l.valor.toFixed(2).replace(".", ",")} em ${l.data.slice(8, 10)}/${l.data.slice(5, 7)} que parece ser este pagamento. ` +
          "Para não contar duas vezes, apague esse lançamento e registre o pagamento da fatura. " +
          "Se for outro pagamento, repita com confirmar_duplicidade: true. Nada foi registrado.",
        { lancamentos: parecidos },
      );
    }
  }
  const restanteAntes = faturaDoCartao(antes, mes, cardId).restante_anterior;

  const resp = await chamar<{ ok: boolean; criado?: boolean; pagamento?: Record<string, unknown>; avisos?: unknown[] }>(
    deps,
    "finan_agent_registrar_pagamento_fatura",
    { p_key: key, p_card: cardId, p_dados: { ano, mes: monthKeyToNumber(mes), valor: d.valor, data: d.data, idempotency_key: idem } },
  );
  if (!resp.ok) falhaDoBanco(resp);

  const avisos: unknown[] = [...(resp.avisos ?? [])];
  // O pagamento baixa a fatura anterior do mês. Passar do que restava dela merece um olhar do usuário.
  if (resp.criado && d.valor > restanteAntes + 0.005) avisos.push("pagamento_maior_que_o_restante");
  const depois = await recarregar(deps, key, ano);
  return {
    status: resp.criado ? 201 : 200,
    body: {
      criado: !!resp.criado,
      pagamento: resp.pagamento,
      avisos,
      ...(depois
        ? { cartao: cartaoOut(depois, mes, cardId), resumo_mes: resumoDoMes(depois, mes) }
        : {}),
      nota: NOTA_PAGAMENTO,
    },
  };
}

// ---------------------------------------------------------------------------
// DELETE /cartoes/{id ou nome}/pagamentos/{pagamento}
// ---------------------------------------------------------------------------
export async function agentApagarPagamentoFatura(deps: AgentDeps, key: string, ref: string, pagamentoId: string): Promise<AgentResult> {
  exigirUuid(pagamentoId);
  const { id: cardId } = await idDoCartao(deps, key, ref);
  const resp = await chamar<{ ok: boolean; pagamento?: { ano: number; mes: number; valor: number } & Record<string, unknown> }>(
    deps,
    "finan_agent_apagar_pagamento_fatura",
    { p_key: key, p_card: cardId, p_id: pagamentoId },
  );
  if (!resp.ok) falhaDoBanco(resp);
  const p = resp.pagamento;
  let extra: Record<string, unknown> = {};
  if (p) {
    const mk = numberToMonthKey(Number(p.mes));
    const state = await recarregar(deps, key, Number(p.ano));
    if (state) extra = { cartao: cartaoOut(state, mk, cardId), resumo_mes: resumoDoMes(state, mk) };
  }
  return { status: 200, body: { apagado: true, pagamento: p, ...extra, nota: "O pago da fatura e a saída do mês voltaram, porque os dois vêm deste registro." } };
}

// ---------------------------------------------------------------------------
// PUT /cartoes/{id ou nome}/fatura-inicial/{periodo}
// ---------------------------------------------------------------------------
export async function agentAjustarFaturaInicial(deps: AgentDeps, key: string, ref: string, periodo: string, corpo: unknown): Promise<AgentResult> {
  const { ano, mes } = parsePeriodo(periodo);
  const d = lerCorpo(faturaInicialSchema, corpo);
  const { id: cardId } = await idDoCartao(deps, key, ref);
  const resp = await chamar<{ ok: boolean; valor?: number; anterior?: number | null }>(deps, "finan_agent_ajustar_fatura_inicial", {
    p_key: key,
    p_card: cardId,
    p_dados: { ano, mes: monthKeyToNumber(mes), valor: d.valor },
  });
  if (!resp.ok) falhaDoBanco(resp);
  const state = await recarregar(deps, key, ano);
  const cartao = state ? cartaoOut(state, mes, cardId) : null;
  const avisos: string[] = [];
  if (cartao?.fatura.fatura_anterior_calculada && d.valor > 0) {
    avisos.push(
      "fatura_inicial_nao_usada: este mês parte do que sobrou da fatura do mês anterior (cálculo automático), então o valor digitado só vale enquanto o mês anterior não tiver fatura.",
    );
  }
  return { status: 200, body: { ajustado: true, periodo, valor: resp.valor ?? d.valor, anterior: resp.anterior ?? null, avisos, ...(cartao ? { cartao } : {}) } };
}

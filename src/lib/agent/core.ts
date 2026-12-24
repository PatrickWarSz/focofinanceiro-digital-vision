import { z } from "zod";
import { catalogoDisponivel } from "../finance/categorias-padrao";
import { buildFinanceStateFromRows, type FinanceRows } from "../finance/rows";
import { validFinanceYear } from "../finance/year";
import type { MonthKey } from "../finance/types";
import { numberToMonthKey } from "../finance/monthMap";
import { lancamentoOut, mesCompleto, mesDeData, planejamentoDaCategoria, resumoDoMes } from "./month";
import {
  formasDePagamento,
  resolveCategoria,
  resolveFormaPagamento,
  type CartaoRef,
  type CategoriaRef,
} from "./resolve";

// Lógica da API de agentes SEM HTTP: recebe um `rpc` (Supabase) por injeção, o
// que permite testar tudo sem banco. Cada função devolve { status, body }.

export interface RpcResult {
  data: unknown;
  error: { code?: string; message: string } | null;
}
export interface AgentDeps {
  rpc(fn: string, args: Record<string, unknown>): Promise<RpcResult>;
  hoje?: () => string; // AAAA-MM-DD no fuso de Brasília (injetável nos testes)
}
export interface AgentResult {
  status: number;
  body: Record<string, unknown>;
}

export class AgentError extends Error {
  constructor(
    public status: number,
    public codigo: string,
    mensagem: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(mensagem);
  }
}

export function mapPgError(error: { code?: string; message: string }): AgentError {
  if (error.message.includes("assinatura_inativa")) {
    return new AgentError(
      403,
      "assinatura_inativa",
      "A assinatura do FocoFinanceiro está inativa ou vencida. Avise o usuário para regularizar no programa; depois o agente volta a operar.",
    );
  }
  if (error.code === "28000" || error.message.includes("chave_invalida")) {
    return new AgentError(401, "chave_invalida", "Chave de API inválida ou revogada.");
  }
  if (error.code === "42501" || error.message.includes("escopo_insuficiente")) {
    return new AgentError(403, "escopo_insuficiente", "Esta chave não tem permissão para essa operação.");
  }
  if (error.code === "22023" || error.message.includes("ano_invalido")) {
    return new AgentError(400, "periodo_invalido", "Período fora do intervalo permitido.");
  }
  console.error("[agent] erro do banco", error.code, error.message);
  return new AgentError(502, "erro_no_servidor", "Não foi possível concluir a operação agora. Tente de novo.");
}

export async function chamar<T>(deps: AgentDeps, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await deps.rpc(fn, args);
  if (error) throw mapPgError(error);
  return data as T;
}

export function hojeBrasilia(deps: AgentDeps): string {
  if (deps.hoje) return deps.hoje();
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

/**
 * Chama uma função que pode ainda não existir no banco (migração não rodada). Se não existir
 * (ou a chamada falhar de forma que não seja permissão), devolve null; erros de permissão e de
 * assinatura continuam subindo, como em qualquer rota.
 */
export async function chamarOpcional<T>(deps: AgentDeps, fn: string, args: Record<string, unknown>): Promise<T | null> {
  let r;
  try {
    r = await deps.rpc(fn, args);
  } catch {
    return null;
  }
  if (r.error) {
    const code = String((r.error as { code?: string }).code ?? "");
    if (code === "42501") return chamar<T>(deps, fn, args); // permissão/assinatura: repete para subir o erro certo
    return null;
  }
  return r.data as T;
}

export async function carregarEstado(deps: AgentDeps, key: string, ano: number) {
  const rows = await chamar<FinanceRows>(deps, "finan_agent_snapshot", { p_key: key, p_ano: ano });
  // Pagamentos de fatura registrados um a um somam ao "pago" de cada fatura (sem a migração, não há nenhum).
  const pag = await chamarOpcional<FinanceRows["pagamentos_fatura"]>(deps, "finan_agent_fatura_pagamentos", { p_key: key, p_ano: ano });
  return buildFinanceStateFromRows(ano, { ...rows, pagamentos_fatura: Array.isArray(pag) ? pag : [] });
}

// ---------------------------------------------------------------------------
// GET /api/agent/me
// ---------------------------------------------------------------------------
export async function agentMe(deps: AgentDeps, key: string): Promise<AgentResult> {
  const me = await chamar<{ chave: { escopos: string[] }; workspace: Record<string, unknown> }>(deps, "finan_agent_me", {
    p_key: key,
  });
  const hoje = hojeBrasilia(deps);
  const { ano, mes } = mesDeData(hoje);
  let mesAtual: Record<string, unknown> | null = null;
  if (me.chave.escopos.includes("read")) {
    const state = await carregarEstado(deps, key, ano);
    mesAtual = { periodo: `${ano}-${hoje.slice(5, 7)}`, resumo: resumoDoMes(state, mes) };
  }
  return { status: 200, body: { ...me, hoje, mes_atual: mesAtual } };
}

// ---------------------------------------------------------------------------
// GET /api/agent/categorias
// ---------------------------------------------------------------------------
export const USO: Record<CategoriaRef["grupo"], string> = {
  entrada: "Categoria de ENTRADA: use em lançamentos tipo=entrada.",
  essencial: "Categoria de saída essencial: use em lançamentos tipo=saida.",
  nao_essencial: "Categoria de saída não essencial: use em lançamentos tipo=saida.",
  pagamento: "FORMA DE PAGAMENTO, não categoria: informe em forma_pagamento, nunca em categoria.",
  contribuicao: "Contribuição/meta: ainda não aceita lançamentos pela API.",
};

export async function agentCategorias(deps: AgentDeps, key: string): Promise<AgentResult> {
  const ref = await chamar<{ categorias: CategoriaRef[]; cartoes: CartaoRef[] }>(deps, "finan_agent_referencias", {
    p_key: key,
  });
  return {
    status: 200,
    body: {
      categorias: ref.categorias.map((c) => ({ ...c, uso: USO[c.grupo] ?? "" })),
      formas_de_pagamento: formasDePagamento(ref.categorias),
      cartoes: ref.cartoes,
      regra:
        "Categoria é o que foi comprado (Mercado, Combustível...). Pix, Débito, Dinheiro e cartão são forma de pagamento, em campo separado.",
      // Sugestões que ainda não existem na conta. Para usar uma, crie com criar_categoria (se o usuário concordar).
      catalogo_opcional: catalogoDisponivel(ref.categorias).map((i) => ({ nome: i.nome, grupo: i.grupo })),
    },
  };
}

// ---------------------------------------------------------------------------
// GET /api/agent/mes/AAAA-MM
// ---------------------------------------------------------------------------
export function parsePeriodo(periodo: string): { ano: number; mes: MonthKey } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(periodo);
  if (!m || !validFinanceYear(Number(m[1]))) {
    throw new AgentError(400, "periodo_invalido", "Use o formato AAAA-MM, por exemplo 2026-12.");
  }
  return { ano: Number(m[1]), mes: numberToMonthKey(Number(m[2])) };
}

export const NOTA_TRANSFERENCIA =
  "Transferência entre contas próprias é neutra: não entra em entradas, saídas, categorias, donut nem no saldo do mês.";

export interface TransferenciaOut {
  id: string;
  data: string;
  valor: number;
  conta_origem: string;
  conta_destino: string;
  descricao: string | null;
  observacao: string | null;
  origem: string;
}

/** Transferências de um ano (já normalizadas). Só a chave com permissão de leitura chega aqui. */
export async function transferenciasDoAno(deps: AgentDeps, key: string, ano: number): Promise<TransferenciaOut[]> {
  const rows = await chamar<Array<Record<string, unknown>>>(deps, "finan_agent_transferencias", { p_key: key, p_ano: ano });
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => ({
    id: String(r.id),
    data: String(r.data),
    valor: Number(r.valor),
    conta_origem: String(r.conta_origem),
    conta_destino: String(r.conta_destino),
    descricao: (r.descricao as string | null) ?? null,
    observacao: (r.observacao as string | null) ?? null,
    origem: String(r.origem ?? "manual"),
  }));
}

export async function agentMes(deps: AgentDeps, key: string, periodo: string): Promise<AgentResult> {
  const { ano, mes } = parsePeriodo(periodo);
  const state = await carregarEstado(deps, key, ano);
  const body: Record<string, unknown> = { ...mesCompleto(state, mes) };
  // Transferências aparecem à parte e NÃO entram em nenhum total acima. Se o banco ainda não
  // recebeu a migração das transferências, o mês continua funcionando sem elas.
  try {
    const mm = periodo.slice(5, 7);
    const lista = (await transferenciasDoAno(deps, key, ano)).filter((t) => t.data.slice(5, 7) === mm);
    body.transferencias = lista;
    body.transferencias_nota = NOTA_TRANSFERENCIA;
  } catch (e) {
    if (!(e instanceof AgentError && e.status === 502)) throw e;
  }
  return { status: 200, body };
}

// ---------------------------------------------------------------------------
// POST /api/agent/lancamentos
// ---------------------------------------------------------------------------
function dinheiro(v: unknown): unknown {
  if (typeof v === "string") {
    const t = v.trim().replace(/^R\$\s*/i, "");
    if (/^\d+([.,]\d{1,2})?$/.test(t)) return Number(t.replace(",", "."));
    return NaN;
  }
  return v;
}

const dataValida = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export const dinheiroPreprocess = dinheiro;
export const dataValidaAAAAMMDD = dataValida;

export const lancamentoSchema = z
  .object({
    tipo: z.enum(["entrada", "saida"]),
    valor: z.preprocess(
      dinheiro,
      z
        .number({ invalid_type_error: "valor deve ser um número" })
        .positive("valor deve ser maior que zero")
        .max(999_999_999, "valor grande demais")
        .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "valor aceita no máximo 2 casas decimais"),
    ),
    categoria: z.string().trim().min(1).max(120).optional(),
    categoria_id: z.string().trim().min(1).max(120).optional(),
    descricao: z.string().trim().min(1, "descricao é obrigatória").max(120),
    data: z.string().refine(dataValida, "data deve ser uma data válida AAAA-MM-DD").optional(),
    forma_pagamento: z.string().trim().max(60).optional(),
    cartao: z.string().trim().max(120).optional(),
    observacao: z.string().trim().max(500).optional(),
    parcela_atual: z.number().int().min(1).max(99).optional(),
    parcela_total: z.number().int().min(1).max(99).optional(),
    idempotency_key: z.string().trim().min(1).max(120).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.categoria && !v.categoria_id) {
      ctx.addIssue({ code: "custom", path: ["categoria"], message: "categoria é obrigatória (nome ou id)" });
    }
    if ((v.parcela_atual == null) !== (v.parcela_total == null)) {
      ctx.addIssue({ code: "custom", path: ["parcela_atual"], message: "informe parcela_atual e parcela_total juntas" });
    } else if (v.parcela_atual != null && v.parcela_total != null && v.parcela_atual > v.parcela_total) {
      ctx.addIssue({ code: "custom", path: ["parcela_atual"], message: "parcela_atual não pode passar de parcela_total" });
    }
  });

function comParcela(descricao: string, atual?: number, total?: number): string {
  if (atual == null || total == null) return descricao;
  if (/\(\s*\d+\s*\/\s*\d+\s*\)/.test(descricao)) return descricao;
  return `${descricao} (${atual}/${total})`.slice(0, 160);
}

/** Status HTTP para um código de regra devolvido pelo banco. */
export function statusDoCodigo(codigo: string): number {
  if (codigo.endsWith("_nao_encontrada") || codigo.endsWith("_nao_encontrado")) return 404;
  if (
    codigo === "idempotency_key_reutilizada" ||
    codigo === "confirmacao_necessaria" ||
    codigo === "valor_maior_que_saldo" ||
    codigo === "divida_ja_quitada" ||
    codigo === "compromisso_ja_pago" ||
    codigo === "compromisso_cancelado" ||
    codigo === "lancamento_vinculado" ||
    codigo === "categoria_duplicada" ||
    codigo === "categoria_com_lancamentos" ||
    codigo === "cartao_duplicado"
  ) {
    return 409;
  }
  return 422;
}

/** Converte {ok:false,...} do banco em AgentError, preservando os campos extras. */
export function falhaDoBanco(resp: { codigo?: string; mensagem?: string } & Record<string, unknown>): never {
  const { ok: _ok, codigo, mensagem, ...resto } = resp;
  const c = (codigo as string) ?? "erro_desconhecido";
  throw new AgentError(statusDoCodigo(c), c, (mensagem as string) ?? "Operação recusada.", resto);
}

export async function agentCriarLancamento(
  deps: AgentDeps,
  key: string,
  corpo: unknown,
  idempotencyHeader?: string | null,
): Promise<AgentResult> {
  const parsed = lancamentoSchema.safeParse(corpo);
  if (!parsed.success) {
    throw new AgentError(400, "requisicao_invalida", "Corpo da requisição inválido.", {
      problemas: parsed.error.issues.map((i) => ({ campo: i.path.join("."), mensagem: i.message })),
    });
  }
  const dados = parsed.data;
  const idem = dados.idempotency_key ?? (idempotencyHeader?.trim() || undefined);

  const ref = await chamar<{ categorias: CategoriaRef[]; cartoes: CartaoRef[] }>(deps, "finan_agent_referencias", {
    p_key: key,
  });

  const cat = resolveCategoria(dados.categoria ?? dados.categoria_id ?? "", dados.tipo, ref.categorias, ref.cartoes);
  if (!cat.ok) throw new AgentError(cat.status, cat.codigo, cat.mensagem, cat.extra);

  const forma = resolveFormaPagamento(dados.forma_pagamento, dados.cartao, ref.categorias, ref.cartoes);
  if (!forma.ok) throw new AgentError(forma.status, forma.codigo, forma.mensagem, forma.extra);

  const resp = await chamar<{
    ok: boolean;
    criado?: boolean;
    codigo?: string;
    mensagem?: string;
    lancamento?: { id: string; data: string };
    avisos?: unknown[];
  }>(deps, "finan_agent_criar_lancamento", {
    p_key: key,
    p_dados: {
      tipo: dados.tipo,
      valor: dados.valor,
      descricao: comParcela(dados.descricao, dados.parcela_atual, dados.parcela_total),
      data: dados.data,
      forma_pagamento: forma.forma,
      cartao_id: forma.cardId,
      categoria_id: cat.categoria.id,
      observacao: dados.observacao,
      idempotency_key: idem,
    },
  });

  if (!resp.ok) falhaDoBanco(resp);

  // Confirma com o saldo da categoria no planejamento (se a chave também lê).
  const dataLanc = resp.lancamento!.data;
  const { ano, mes } = mesDeData(dataLanc);
  let planejamento: unknown = null;
  let lancamento: unknown = resp.lancamento;
  try {
    const state = await carregarEstado(deps, key, ano);
    const t = state.meses[mes].transactions.find((x) => x.id === resp.lancamento!.id);
    if (t) lancamento = lancamentoOut(state, t);
    planejamento = planejamentoDaCategoria(state, mes, cat.categoria.id);
  } catch (e) {
    if (!(e instanceof AgentError && e.status === 403)) throw e; // chave só de escrita: sem saldo
  }

  return {
    status: resp.criado ? 201 : 200,
    body: { criado: !!resp.criado, lancamento, planejamento, avisos: resp.avisos ?? [] },
  };
}

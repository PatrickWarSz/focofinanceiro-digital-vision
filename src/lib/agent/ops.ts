import { z } from "zod";
import { parcelaDoMes } from "../finance/debts";
import type { FinanceState, SnowballDebt } from "../finance/types";
import {
  AgentError,
  chamar,
  carregarEstado,
  dataValidaAAAAMMDD,
  dinheiroPreprocess,
  falhaDoBanco,
  hojeBrasilia,
  parsePeriodo,
  type AgentDeps,
  type AgentResult,
} from "./core";
import { lancamentoOut, mesDeData, r2 } from "./month";
import {
  categoriaPadraoAporte,
  categoriaPadraoDivida,
  norm,
  resolveCategoria,
  resolveFormaPagamento,
  type CartaoRef,
  type CategoriaRef,
  type Falha,
} from "./resolve";

// Etapa 2 da API de agentes: lançamentos (listar/editar/apagar), dívidas,
// metas e compromissos. Mesmo padrão da etapa 1: validação aqui, regra final
// no banco (funções finan_agent_*).

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function exigirUuid(id: string, nome = "id"): string {
  if (!UUID_RE.test(id)) throw new AgentError(400, "id_invalido", `${nome} inválido: esperado um UUID.`);
  return id.toLowerCase();
}

function problemas(e: z.ZodError) {
  return { problemas: e.issues.map((i) => ({ campo: i.path.join("."), mensagem: i.message })) };
}
export function lerCorpo<T extends z.ZodTypeAny>(schema: T, corpo: unknown): z.infer<T> {
  const r = schema.safeParse(corpo);
  if (!r.success) throw new AgentError(400, "requisicao_invalida", "Corpo da requisição inválido.", problemas(r.error));
  return r.data;
}
function falhou(f: Falha): never {
  throw new AgentError(f.status, f.codigo, f.mensagem, f.extra);
}

interface Referencias {
  categorias: CategoriaRef[];
  cartoes: CartaoRef[];
}
const referencias = (deps: AgentDeps, key: string) =>
  chamar<Referencias>(deps, "finan_agent_referencias", { p_key: key });

export const dinheiroSchema = z.preprocess(
  dinheiroPreprocess,
  z
    .number({ invalid_type_error: "valor deve ser um número" })
    .positive("valor deve ser maior que zero")
    .max(999_999_999, "valor grande demais")
    .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "valor aceita no máximo 2 casas decimais"),
);
export const dataSchema = z.string().refine(dataValidaAAAAMMDD, "data deve ser uma data válida AAAA-MM-DD");
export const idemSchema = z.string().trim().min(1).max(120);

/** Forma de pagamento em texto (sem cartão) para operações de dívida/compromisso. */
function formaSemCartao(
  forma: string | undefined,
  ref: Referencias,
  padrao?: string,
): string | undefined {
  if (!forma) return padrao;
  const r = resolveFormaPagamento(forma, undefined, ref.categorias, ref.cartoes);
  if (!r.ok) falhou(r);
  if (r.cardId) {
    throw new AgentError(422, "forma_pagamento_invalida", "Esta operação não aceita cartão: informe Pix, Débito, Dinheiro etc.");
  }
  return r.forma;
}

// ---------------------------------------------------------------------------
// GET /api/agent/lancamentos?mes=AAAA-MM&categoria=...&tipo=...
// ---------------------------------------------------------------------------
export async function agentListarLancamentos(
  deps: AgentDeps,
  key: string,
  q: { mes?: string | null; categoria?: string | null; tipo?: string | null },
): Promise<AgentResult> {
  const hoje = hojeBrasilia(deps);
  const periodo = q.mes || hoje.slice(0, 7);
  const { ano, mes } = parsePeriodo(periodo);
  if (q.tipo && q.tipo !== "entrada" && q.tipo !== "saida") {
    throw new AgentError(400, "requisicao_invalida", "tipo deve ser entrada ou saida.");
  }
  const state = await carregarEstado(deps, key, ano);
  let lista = [...state.meses[mes].transactions];

  if (q.categoria) {
    const alvo = norm(q.categoria);
    const ids = state.categorias
      .filter((c) => c.id === q.categoria || norm(c.nome).includes(alvo))
      .map((c) => c.id);
    if (!ids.length) {
      throw new AgentError(422, "categoria_nao_encontrada", `Não encontrei a categoria "${q.categoria}".`, {
        categorias: state.categorias.map((c) => c.nome),
      });
    }
    lista = lista.filter((t) => ids.includes(t.categoriaId));
  }
  if (q.tipo) lista = lista.filter((t) => t.tipo === q.tipo);
  lista.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));

  const soma = (tipo: string) => r2(lista.filter((t) => t.tipo === tipo).reduce((a, t) => a + t.valor, 0));
  return {
    status: 200,
    body: {
      periodo,
      total: lista.length,
      total_entradas: soma("entrada"),
      total_saidas: soma("saida"),
      lancamentos: lista.map((t) => lancamentoOut(state, t)),
    },
  };
}

// ---------------------------------------------------------------------------
// PATCH /api/agent/lancamentos/:id
// ---------------------------------------------------------------------------
const editarSchema = z
  .object({
    descricao: z.string().trim().min(1).max(120).optional(),
    valor: dinheiroSchema.optional(),
    data: dataSchema.optional(),
    categoria: z.string().trim().min(1).max(120).optional(),
    forma_pagamento: z.string().trim().min(1).max(60).optional(),
    cartao: z.string().trim().min(1).max(120).optional(),
    observacao: z.string().trim().max(500).nullable().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Informe ao menos um campo para alterar.");

export async function agentEditarLancamento(
  deps: AgentDeps,
  key: string,
  id: string,
  corpo: unknown,
): Promise<AgentResult> {
  exigirUuid(id);
  const d = lerCorpo(editarSchema, corpo);
  const patch: Record<string, unknown> = {};
  if (d.descricao !== undefined) patch.descricao = d.descricao;
  if (d.valor !== undefined) patch.valor = d.valor;
  if (d.data !== undefined) patch.data = d.data;
  if (d.observacao !== undefined) patch.observacao = d.observacao ?? "";

  if (d.categoria || d.forma_pagamento || d.cartao) {
    const ref = await referencias(deps, key);
    if (d.categoria) {
      // O tipo do lançamento é validado pelo banco; aqui basta achar a categoria.
      const asSaida = resolveCategoria(d.categoria, "saida", ref.categorias, ref.cartoes);
      const r = asSaida.ok ? asSaida : resolveCategoria(d.categoria, "entrada", ref.categorias, ref.cartoes);
      if (!r.ok) falhou(asSaida.ok ? r : asSaida);
      patch.categoria_id = r.categoria.id;
    }
    if (d.forma_pagamento || d.cartao) {
      const f = resolveFormaPagamento(d.forma_pagamento, d.cartao, ref.categorias, ref.cartoes);
      if (!f.ok) falhou(f);
      patch.forma_pagamento = f.forma;
      patch.cartao_id = f.cardId ?? null;
    }
  }

  const resp = await chamar<{ ok: boolean; lancamento?: Record<string, unknown> } & Record<string, unknown>>(
    deps,
    "finan_agent_editar_lancamento",
    { p_key: key, p_id: id, p_patch: patch },
  );
  if (!resp.ok) falhaBanco(resp);
  return { status: 200, body: { lancamento: resp.lancamento } };
}

// ---------------------------------------------------------------------------
// DELETE /api/agent/lancamentos/:id?confirmar=true
// ---------------------------------------------------------------------------
export async function agentApagarLancamento(
  deps: AgentDeps,
  key: string,
  id: string,
  confirmar: boolean,
): Promise<AgentResult> {
  exigirUuid(id);
  const resp = await chamar<{ ok: boolean; lancamento?: unknown; efeitos?: unknown } & Record<string, unknown>>(
    deps,
    "finan_agent_apagar_lancamento",
    { p_key: key, p_id: id, p_confirmar: confirmar },
  );
  if (!resp.ok) falhaBanco(resp);
  return { status: 200, body: { apagado: true, lancamento: resp.lancamento, efeitos: resp.efeitos ?? [] } };
}

function falhaBanco(resp: Record<string, unknown>): never {
  return falhaDoBanco(resp as { codigo?: string; mensagem?: string } & Record<string, unknown>);
}

// ---------------------------------------------------------------------------
// GET /api/agent/dividas
// ---------------------------------------------------------------------------
function ordemBolaDeNeve(lista: SnowballDebt[]): SnowballDebt[] {
  // Mesma ordem da tela: menor saldo primeiro, quitadas por último.
  return [...lista].sort((a, b) => {
    if (a.valorAtual === 0 && b.valorAtual > 0) return 1;
    if (b.valorAtual === 0 && a.valorAtual > 0) return -1;
    return a.valorAtual - b.valorAtual;
  });
}

export function dividasOut(state: FinanceState, periodo: string) {
  const ordenadas = ordemBolaDeNeve(state.snowball);
  const foco = ordenadas.find((d) => d.valorAtual > 0) ?? null;
  const { ano: anoPeriodo, mes: mesPeriodo } = mesDeData(`${periodo}-01`);
  const lista = ordenadas.map((d) => {
    const pagamentos = d.lancamentos
      .filter((l) => l.tipo === "pagamento")
      .sort((a, b) => b.dataLancamento.localeCompare(a.dataLancamento));
    const pagoNoMes = pagamentos.filter((l) => l.dataLancamento.slice(0, 7) === periodo).reduce((a, l) => a + l.valor, 0);
    const emAcordo = d.valorNegociado != null || d.emNegociacao;
    return {
      id: d.id,
      nome: d.nome,
      credor: d.credor ?? null,
      situacao: d.valorAtual === 0 ? "quitada" : d.aOrganizar ? "a_organizar" : emAcordo ? "em_acordo" : "em_aberto",
      saldo_inicial: r2(d.valorInicial),
      saldo_atual: r2(d.valorAtual),
      // parcela com vencimento no período consultado; sem parcela no mês = 0 (o saldo fica em saldo_atual)
      parcela_estimada: r2(parcelaDoMes(d, anoPeriodo, mesPeriodo)),
      pago_no_mes: r2(pagoNoMes),
      ultimo_pagamento: pagamentos[0] ? { data: pagamentos[0].dataLancamento, valor: r2(pagamentos[0].valor) } : null,
      acordo: emAcordo
        ? {
            em_negociacao: d.emNegociacao ?? false,
            valor_negociado: d.valorNegociado != null ? r2(d.valorNegociado) : null,
            data_limite: d.dataLimiteAcordo ?? null,
            desconto: d.valorNegociado != null ? r2(Math.max(d.valorAtual - d.valorNegociado, 0)) : null,
          }
        : null,
      negativada: d.negativada ?? false,
      eh_foco: foco?.id === d.id,
    };
  });
  return {
    foco_atual: foco ? { id: foco.id, nome: foco.nome, saldo_atual: r2(foco.valorAtual) } : null,
    total_saldo_atual: r2(state.snowball.reduce((a, d) => a + d.valorAtual, 0)),
    total_saldo_inicial: r2(state.snowball.reduce((a, d) => a + d.valorInicial, 0)),
    quitadas: state.snowball.filter((d) => d.valorAtual === 0).length,
    dividas: lista,
  };
}

export async function agentDividas(deps: AgentDeps, key: string): Promise<AgentResult> {
  const hoje = hojeBrasilia(deps);
  const state = await carregarEstado(deps, key, Number(hoje.slice(0, 4)));
  return { status: 200, body: dividasOut(state, hoje.slice(0, 7)) };
}

// ---------------------------------------------------------------------------
// POST /api/agent/dividas/:id/pagamento
// ---------------------------------------------------------------------------
const pagarDividaSchema = z
  .object({
    valor: dinheiroSchema.optional(),
    quitar: z.boolean().optional(),
    data: dataSchema.optional(),
    categoria: z.string().trim().min(1).max(120).optional(),
    forma_pagamento: z.string().trim().min(1).max(60).optional(),
    observacao: z.string().trim().max(500).optional(),
    descricao: z.string().trim().min(1).max(120).optional(),
    idempotency_key: idemSchema.optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.quitar && v.valor === undefined) {
      ctx.addIssue({ code: "custom", path: ["valor"], message: "informe valor ou quitar=true" });
    }
  });

export async function agentPagarDivida(
  deps: AgentDeps,
  key: string,
  id: string,
  corpo: unknown,
  idemHeader?: string | null,
): Promise<AgentResult> {
  exigirUuid(id);
  const d = lerCorpo(pagarDividaSchema, corpo);
  const ref = await referencias(deps, key);

  let categoria: CategoriaRef | null;
  if (d.categoria) {
    const r = resolveCategoria(d.categoria, "saida", ref.categorias, ref.cartoes, {
      grupos: ["essencial", "nao_essencial", "pagamento"],
    });
    if (!r.ok) falhou(r);
    categoria = r.categoria;
  } else {
    categoria = categoriaPadraoDivida(ref.categorias);
  }
  if (!categoria) {
    throw new AgentError(422, "categoria_obrigatoria", "Informe a categoria do pagamento (nenhuma categoria de dívida foi encontrada).", {
      categorias: ref.categorias.filter((c) => c.grupo !== "entrada" && c.grupo !== "contribuicao").map((c) => c.nome),
    });
  }

  const resp = await chamar<Record<string, unknown> & { ok: boolean; criado?: boolean }>(deps, "finan_agent_pagar_divida", {
    p_key: key,
    p_divida_id: id,
    p_dados: {
      valor: d.valor,
      quitar: d.quitar ?? false,
      data: d.data,
      categoria_id: categoria.id,
      forma_pagamento: formaSemCartao(d.forma_pagamento, ref),
      observacao: d.observacao,
      descricao: d.descricao,
      idempotency_key: d.idempotency_key ?? (idemHeader?.trim() || undefined),
    },
  });
  if (!resp.ok) falhaBanco(resp);
  const { ok: _ok, criado, ...resto } = resp;
  return { status: criado ? 201 : 200, body: { criado: !!criado, categoria_usada: categoria.nome, ...resto } };
}

// ---------------------------------------------------------------------------
// POST /api/agent/dividas/:id/ajuste
// ---------------------------------------------------------------------------
const ajusteSchema = z
  .object({
    tipo: z.enum(["aumento", "reducao"]),
    valor: dinheiroSchema,
    data: dataSchema.optional(),
    observacao: z.string().trim().min(1, "observacao é obrigatória").max(500),
    idempotency_key: idemSchema.optional(),
  })
  .strict();

export async function agentAjustarDivida(
  deps: AgentDeps,
  key: string,
  id: string,
  corpo: unknown,
  idemHeader?: string | null,
): Promise<AgentResult> {
  exigirUuid(id);
  const d = lerCorpo(ajusteSchema, corpo);
  const resp = await chamar<Record<string, unknown> & { ok: boolean; criado?: boolean }>(deps, "finan_agent_ajustar_divida", {
    p_key: key,
    p_divida_id: id,
    p_dados: { ...d, idempotency_key: d.idempotency_key ?? (idemHeader?.trim() || undefined) },
  });
  if (!resp.ok) falhaBanco(resp);
  const { ok: _ok, criado, ...resto } = resp;
  return { status: criado ? 201 : 200, body: { criado: !!criado, ...resto } };
}

// ---------------------------------------------------------------------------
// GET /api/agent/metas
// ---------------------------------------------------------------------------
export async function agentMetas(deps: AgentDeps, key: string): Promise<AgentResult> {
  const hoje = hojeBrasilia(deps);
  const state = await carregarEstado(deps, key, Number(hoje.slice(0, 4)));
  const metas = state.metas.map((m) => ({
    id: m.id,
    nome: m.nome,
    alvo: r2(m.alvo),
    guardado: r2(m.guardado),
    falta: r2(Math.max(m.alvo - m.guardado, 0)),
    percentual: m.alvo > 0 ? Math.min(100, r2((m.guardado / m.alvo) * 100)) : 0,
    prazo: m.prazo ?? null,
    contribuicao_mensal: m.contribuicaoMensal != null ? r2(m.contribuicaoMensal) : null,
    atingida: m.alvo > 0 && m.guardado >= m.alvo,
  }));
  return { status: 200, body: { metas } };
}

// ---------------------------------------------------------------------------
// POST /api/agent/metas/:id/contribuicao
// ---------------------------------------------------------------------------
const aporteSchema = z
  .object({
    valor: dinheiroSchema,
    data: dataSchema.optional(),
    categoria: z.string().trim().min(1).max(120).optional(),
    forma_pagamento: z.string().trim().min(1).max(60).optional(),
    observacao: z.string().trim().max(500).optional(),
    idempotency_key: idemSchema.optional(),
  })
  .strict();

export async function agentContribuirMeta(
  deps: AgentDeps,
  key: string,
  id: string,
  corpo: unknown,
  idemHeader?: string | null,
): Promise<AgentResult> {
  exigirUuid(id);
  const d = lerCorpo(aporteSchema, corpo);
  const ref = await referencias(deps, key);

  let categoria: CategoriaRef | null;
  if (d.categoria) {
    const r = resolveCategoria(d.categoria, "saida", ref.categorias, ref.cartoes, { grupos: ["contribuicao"] });
    if (!r.ok) falhou(r);
    categoria = r.categoria;
  } else {
    categoria = categoriaPadraoAporte(ref.categorias);
  }
  if (!categoria) {
    throw new AgentError(422, "categoria_obrigatoria", "Informe a categoria do aporte (grupo Contribuições/Metas).", {
      categorias: ref.categorias.filter((c) => c.grupo === "contribuicao").map((c) => c.nome),
    });
  }

  const resp = await chamar<Record<string, unknown> & { ok: boolean; criado?: boolean }>(deps, "finan_agent_contribuir_meta", {
    p_key: key,
    p_meta_id: id,
    p_dados: {
      valor: d.valor,
      data: d.data,
      categoria_id: categoria.id,
      forma_pagamento: formaSemCartao(d.forma_pagamento, ref),
      observacao: d.observacao,
      idempotency_key: d.idempotency_key ?? (idemHeader?.trim() || undefined),
    },
  });
  if (!resp.ok) falhaBanco(resp);
  const { ok: _ok, criado, ...resto } = resp;
  return { status: criado ? 201 : 200, body: { criado: !!criado, categoria_usada: categoria.nome, ...resto } };
}

// ---------------------------------------------------------------------------
// Compromissos: POST/GET /api/agent/compromissos, POST .../:id/pagar e /cancelar
// ---------------------------------------------------------------------------
const compromissoSchema = z
  .object({
    tipo: z.enum(["entrada", "saida"]).default("saida"),
    nome: z.string().trim().min(1, "nome é obrigatório").max(120),
    valor: dinheiroSchema,
    data: dataSchema,
    categoria: z.string().trim().min(1).max(120).optional(),
    forma_pagamento: z.string().trim().min(1).max(60).optional(),
    observacao: z.string().trim().max(500).optional(),
    idempotency_key: idemSchema.optional(),
  })
  .strict();

export async function agentCriarCompromisso(
  deps: AgentDeps,
  key: string,
  corpo: unknown,
  idemHeader?: string | null,
): Promise<AgentResult> {
  const d = lerCorpo(compromissoSchema, corpo);
  let categoriaId: string | undefined;
  let forma: string | undefined;
  if (d.categoria || d.forma_pagamento) {
    const ref = await referencias(deps, key);
    if (d.categoria) {
      const r = resolveCategoria(d.categoria, d.tipo, ref.categorias, ref.cartoes);
      if (!r.ok) falhou(r);
      categoriaId = r.categoria.id;
    }
    forma = formaSemCartao(d.forma_pagamento, ref);
  }
  const resp = await chamar<Record<string, unknown> & { ok: boolean; criado?: boolean }>(deps, "finan_agent_criar_compromisso", {
    p_key: key,
    p_dados: {
      tipo: d.tipo,
      nome: d.nome,
      valor: d.valor,
      data: d.data,
      categoria_id: categoriaId,
      forma_pagamento: forma,
      observacao: d.observacao,
      idempotency_key: d.idempotency_key ?? (idemHeader?.trim() || undefined),
    },
  });
  if (!resp.ok) falhaBanco(resp);
  const { ok: _ok, criado, ...resto } = resp;
  return { status: criado ? 201 : 200, body: { criado: !!criado, ...resto } };
}

const STATUS_VALIDOS = ["abertos", "previsto", "atrasado", "pago", "cancelado", "todos"];

export async function agentListarCompromissos(
  deps: AgentDeps,
  key: string,
  q: { status?: string | null; mes?: string | null },
): Promise<AgentResult> {
  const status = (q.status || "abertos").toLowerCase();
  if (!STATUS_VALIDOS.includes(status)) {
    throw new AgentError(400, "requisicao_invalida", `status deve ser um de: ${STATUS_VALIDOS.join(", ")}.`);
  }
  if (q.mes) parsePeriodo(q.mes);
  const lista = await chamar<Record<string, unknown>[]>(deps, "finan_agent_compromissos", {
    p_key: key,
    p_status: status,
    p_mes: q.mes || null,
  });
  const total = (tipo: string) =>
    r2(lista.filter((c) => c.tipo === tipo).reduce((a, c) => a + Number(c.valor), 0));
  return {
    status: 200,
    body: { status_filtro: status, total: lista.length, total_a_pagar: total("saida"), total_a_receber: total("entrada"), compromissos: lista },
  };
}

const pagarCompromissoSchema = z
  .object({
    data: dataSchema.optional(),
    valor: dinheiroSchema.optional(),
    categoria: z.string().trim().min(1).max(120).optional(),
    forma_pagamento: z.string().trim().min(1).max(60).optional(),
    observacao: z.string().trim().max(500).optional(),
  })
  .strict();

export async function agentPagarCompromisso(
  deps: AgentDeps,
  key: string,
  id: string,
  corpo: unknown,
): Promise<AgentResult> {
  exigirUuid(id);
  const d = lerCorpo(pagarCompromissoSchema, corpo ?? {});
  let categoriaId: string | undefined;
  let forma: string | undefined;
  if (d.categoria || d.forma_pagamento) {
    const ref = await referencias(deps, key);
    if (d.categoria) {
      // O banco confere se combina com o tipo do compromisso (entrada/saída).
      const s = resolveCategoria(d.categoria, "saida", ref.categorias, ref.cartoes);
      const r = s.ok ? s : resolveCategoria(d.categoria, "entrada", ref.categorias, ref.cartoes);
      if (!r.ok) falhou(s.ok ? r : s);
      categoriaId = r.categoria.id;
    }
    forma = formaSemCartao(d.forma_pagamento, ref);
  }
  const resp = await chamar<Record<string, unknown> & { ok: boolean; criado?: boolean }>(deps, "finan_agent_pagar_compromisso", {
    p_key: key,
    p_id: id,
    p_dados: { data: d.data, valor: d.valor, categoria_id: categoriaId, forma_pagamento: forma, observacao: d.observacao },
  });
  if (!resp.ok) falhaBanco(resp);
  const { ok: _ok, criado, ...resto } = resp;
  return { status: criado ? 201 : 200, body: { criado: !!criado, ...resto } };
}

export async function agentCancelarCompromisso(deps: AgentDeps, key: string, id: string): Promise<AgentResult> {
  exigirUuid(id);
  const resp = await chamar<Record<string, unknown> & { ok: boolean }>(deps, "finan_agent_cancelar_compromisso", {
    p_key: key,
    p_id: id,
  });
  if (!resp.ok) falhaBanco(resp);
  const { ok: _ok, ...resto } = resp;
  return { status: 200, body: resto };
}

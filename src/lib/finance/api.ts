import { supabase as supabaseClient } from "@/lib/supabase";
import {
  MONTHS,
  type MonthKey,
  type FinanceState,
  type MonthData,
  type DebtLedgerEntry,
  type DebtLedgerKind,
} from "./types";
import { monthKeyToNumber, numberToMonthKey } from "./monthMap";

/** Linha do banco → entrada do livro-razão da dívida. */
export function mapLancamento(l: any): DebtLedgerEntry {
  return {
    id: l.id,
    dividaId: l.divida_id,
    tipo: l.tipo as DebtLedgerKind,
    valor: Number(l.valor),
    valorEsperado: l.valor_esperado != null ? Number(l.valor_esperado) : undefined,
    data: l.data_lancamento,
    observacao: l.observacao ?? undefined,
    transacaoId: l.transacao_id ?? undefined,
    origem: l.origem ?? undefined,
  };
}

/** Só pagamentos, agrupados por "YYYY-MM" — o que a grade de meses mostra. */
export function pagamentosFromLedger(ledger: DebtLedgerEntry[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of ledger) {
    if (l.tipo !== "pagamento") continue;
    const key = l.data.slice(0, 7);
    out[key] = (out[key] ?? 0) + l.valor;
  }
  return out;
}


// Mesmo padrão de guard usado no UserMenu.tsx: se as env vars faltarem, falha
// de forma clara em vez de deixar `undefined.from(...)` estourar um erro obscuro.
if (!supabaseClient) {
  throw new Error(
    "Supabase não configurado — verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.",
  );
}
const supabase = supabaseClient;

// ============================================================================
// Workspace / bootstrap
// ============================================================================

export async function getMyWorkspaceId(): Promise<string | null> {
  const { data, error } = await supabase.rpc("get_my_workspace_id");
  if (error) {
    console.error("[finance/api] getMyWorkspaceId", error);
    return null;
  }
  return data as string | null;
}

export interface WorkspaceInfo {
  id: string;
  statusAssinatura: string;
  dataVencimento: string | null;
  modulosAtivos: string[];
  planoAtual: string;
  portalUrl: string | null;
  hasSubscription: boolean;
}

export async function getMyWorkspaceInfo(): Promise<WorkspaceInfo | null> {
  const workspaceId = await getMyWorkspaceId();
  if (!workspaceId) return null;
  const { data, error } = await supabase
    .from("workspaces")
    .select(
      "id, status_assinatura, data_vencimento, modulos_ativos, plano_atual, asaas_portal_url, asaas_subscription_id",
    )
    .eq("id", workspaceId)
    .single();
  if (error || !data) {
    console.error("[finance/api] getMyWorkspaceInfo", error);
    return null;
  }
  return {
    id: data.id,
    statusAssinatura: data.status_assinatura,
    dataVencimento: data.data_vencimento,
    modulosAtivos: data.modulos_ativos ?? [],
    planoAtual: data.plano_atual,
    portalUrl: data.asaas_portal_url ?? null,
    hasSubscription: !!data.asaas_subscription_id,
  };
}

export async function ensureCategoriasSeeded(workspaceId: string): Promise<void> {
  const { error } = await supabase.rpc("finan_seed_categorias_padrao", {
    p_workspace_id: workspaceId,
  });
  if (error) console.error("[finance/api] ensureCategoriasSeeded", error);
}

export async function cancelFinanceiroSubscription(workspaceId: string): Promise<void> {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error("Sessão expirada. Faça login novamente.");

  const { data, error } = await supabase.functions.invoke("asaas-cancel-sub", {
    body: { workspaceId },
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (error) throw new Error(error.message ?? "Erro ao cancelar assinatura.");
  if (!data?.success) throw new Error("Não foi possível cancelar a assinatura.");
}


export async function createFinanceiroCheckout(workspaceId: string): Promise<string> {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error("Sessão expirada. Faça login novamente.");

  const { data, error } = await supabase.functions.invoke("asaas-checkout", {
    body: { workspaceId, plan: "monthly" },
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (error) throw new Error(error.message ?? "Erro ao gerar cobrança.");
  if (!data?.invoiceUrl) throw new Error("Não foi possível gerar o link de pagamento.");
  return data.invoiceUrl as string;
}

// ============================================================================
// Load completo do estado de um ano (agrega as 12 tabelas no shape FinanceState)
// ============================================================================

function emptyMonth(): MonthData {
  return {
    entradas: [],
    essenciais: [],
    naoEssenciais: [],
    invoices: [],
    debts: [],
    contributions: [],
    transactions: [],
    notas: "",
  };
}

export async function loadFinanceState(ano: number): Promise<FinanceState> {
  const [
    categorias,
    cartoes,
    faturaInicial,
    estimativas,
    transacoes,
    faturas,
    dividas,
    contribuicoes,
    recorrencias,
    metas,
    snowball,
    lancamentos,
    notas,
  ] = await Promise.all([
    supabase.from("finan_categorias").select("*").eq("ativo", true).order("criado_em"),
    supabase.from("finan_cartoes").select("*").eq("ativo", true).order("criado_em"),
    supabase.from("finan_cartao_fatura_inicial").select("*").eq("ano", ano),
    supabase.from("finan_estimativas").select("*").eq("ano", ano),
    supabase.from("finan_transacoes").select("*").eq("ano", ano).order("data", { ascending: false }),
    supabase.from("finan_faturas_cartao").select("*").eq("ano", ano),
    supabase.from("finan_dividas_mes").select("*").eq("ano", ano),
    supabase.from("finan_contribuicoes").select("*").eq("ano", ano),
    supabase.from("finan_recorrencias").select("*").order("criado_em"),
    supabase.from("finan_metas").select("*").eq("ativo", true).order("criado_em"),
    supabase.from("finan_snowball_debts").select("*").eq("ativo", true).order("criado_em"),
    // Livro-razão das dívidas. Se a migração ainda não foi rodada, a query
    // falha silenciosamente e o app segue com a lista vazia.
    supabase.from("finan_dividas_lancamentos").select("*").order("data_lancamento"),
    supabase.from("finan_mes_notas").select("*").eq("ano", ano),
  ]);


  for (const [label, res] of Object.entries({
    categorias, cartoes, faturaInicial, estimativas, transacoes,
    faturas, dividas, contribuicoes, recorrencias, metas, snowball, notas,
  })) {
    if ((res as any).error) console.error(`[finance/api] loadFinanceState:${label}`, (res as any).error);
  }

  const meses = {} as Record<MonthKey, MonthData>;
  for (const m of MONTHS) meses[m.key] = emptyMonth();

  for (const row of estimativas.data ?? []) {
    const mes = numberToMonthKey(row.mes);
    const grupo = row.grupo as "entradas" | "essenciais" | "naoEssenciais";
    meses[mes][grupo].push({ categoriaId: row.categoria_id, estimado: Number(row.estimado) });
  }
  for (const row of faturas.data ?? []) {
    const mes = numberToMonthKey(row.mes);
    meses[mes].invoices.push({ cardId: row.card_id, valorPago: Number(row.valor_pago) });
  }
  for (const row of dividas.data ?? []) {
    const mes = numberToMonthKey(row.mes);
    meses[mes].debts.push({
      id: row.id, nome: row.nome, data: row.data ?? undefined,
      estimado: Number(row.estimado), valorPago: Number(row.valor_pago),
    });
  }
  for (const row of contribuicoes.data ?? []) {
    const mes = numberToMonthKey(row.mes);
    meses[mes].contributions.push({
      id: row.id, categoriaId: row.categoria_id, nome: row.nome,
      estimado: Number(row.estimado), valorPosto: Number(row.valor_posto),
    });
  }
  for (const row of transacoes.data ?? []) {
    const mes = numberToMonthKey(row.mes);
    meses[mes].transactions.push({
      id: row.id, data: row.data, tipo: row.tipo, categoriaId: row.categoria_id,
      descricao: row.descricao, valor: Number(row.valor), formaPagamento: row.forma_pagamento,
      cardId: row.card_id ?? undefined, parcelas: row.parcelas ?? undefined,
      proxMes: row.prox_mes, recurrenceId: row.recurrence_id ?? undefined,
    });
  }
  for (const row of notas.data ?? []) {
    meses[numberToMonthKey(row.mes)].notas = row.notas ?? "";
  }

  const faturaInicialByCard: Record<string, Partial<Record<MonthKey, number>>> = {};
  for (const row of faturaInicial.data ?? []) {
    faturaInicialByCard[row.card_id] ??= {};
    faturaInicialByCard[row.card_id][numberToMonthKey(row.mes)] = Number(row.valor);
  }

  return {
    ano,
    categorias: (categorias.data ?? []).map((c) => ({
      id: c.id, nome: c.nome, grupo: c.grupo, cor: c.cor ?? undefined,
    })),
    cartoes: (cartoes.data ?? []).map((c) => ({
      id: c.id, nome: c.nome, faturaInicial: faturaInicialByCard[c.id] ?? {},
    })),
    meses,
    recorrencias: (recorrencias.data ?? []).map((r) => ({
      id: r.id, ativo: r.ativo, tipo: r.tipo, categoriaId: r.categoria_id,
      descricao: r.descricao, valor: Number(r.valor), diaDoMes: r.dia_do_mes,
      formaPagamento: r.forma_pagamento, cardId: r.card_id ?? undefined,
      aplicadoEm: (r.aplicado_em ?? []).map((p: string) => numberToMonthKey(Number(p.split("-")[1]))),
    })),
    metas: (metas.data ?? []).map((g) => ({
      id: g.id, nome: g.nome, alvo: Number(g.alvo), guardado: Number(g.guardado),
      prazo: g.prazo ?? undefined, cor: g.cor ?? undefined, descricao: g.descricao ?? undefined,
      contribuicaoMensal: g.contribuicao_mensal != null ? Number(g.contribuicao_mensal) : undefined,
    })),
    snowball: (snowball.data ?? []).map((d) => {
      const ledger = (lancamentos.data ?? [])
        .filter((l: any) => l.divida_id === d.id)
        .map(mapLancamento);
      return {
        id: d.id, nome: d.nome, valorInicial: Number(d.valor_inicial), valorAtual: Number(d.valor_atual),
        prazoMeses: d.prazo_meses, minMensal: Number(d.min_mensal), dataInicio: d.data_inicio ?? undefined,
        // Compat: quando a migração ainda não rodou, o JSONB antigo segue valendo.
        pagamentos: ledger.length ? pagamentosFromLedger(ledger) : (d.pagamentos ?? {}),
        lancamentos: ledger,
        cor: d.cor ?? undefined, notas: d.notas ?? undefined,
      };
    }),

  };
}

// ============================================================================
// Categorias
// ============================================================================
export const categoriasApi = {
  insert: (id: string, nome: string, grupo: string) =>
    supabase.from("finan_categorias").insert({ id, nome, grupo }),
  update: (id: string, patch: Record<string, unknown>) =>
    supabase.from("finan_categorias").update(patch).eq("id", id),
  remove: (id: string) => supabase.from("finan_categorias").update({ ativo: false }).eq("id", id),
};

// ============================================================================
// Cartões
// ============================================================================
export const cartoesApi = {
  insert: (id: string, nome: string) => supabase.from("finan_cartoes").insert({ id, nome }),
  update: (id: string, patch: Record<string, unknown>) =>
    supabase.from("finan_cartoes").update(patch).eq("id", id),
  remove: (id: string) => supabase.from("finan_cartoes").update({ ativo: false }).eq("id", id),
  setFaturaInicial: (cardId: string, ano: number, mes: MonthKey, valor: number) =>
    supabase
      .from("finan_cartao_fatura_inicial")
      .upsert({ card_id: cardId, ano, mes: monthKeyToNumber(mes), valor }, { onConflict: "card_id,ano,mes" }),
};

// ============================================================================
// Mês: estimativas, fatura paga, notas
// ============================================================================
export const mesApi = {
  setEstimado: (
    ano: number, mes: MonthKey,
    grupo: "entradas" | "essenciais" | "naoEssenciais",
    categoriaId: string, estimado: number,
  ) =>
    supabase.from("finan_estimativas").upsert(
      { ano, mes: monthKeyToNumber(mes), grupo, categoria_id: categoriaId, estimado },
      { onConflict: "workspace_id,ano,mes,grupo,categoria_id" },
    ),
  setInvoicePago: (ano: number, mes: MonthKey, cardId: string, valor: number) =>
    supabase.from("finan_faturas_cartao").upsert(
      { ano, mes: monthKeyToNumber(mes), card_id: cardId, valor_pago: valor },
      { onConflict: "card_id,ano,mes" },
    ),
  setNotas: (ano: number, mes: MonthKey, notas: string) =>
    supabase.from("finan_mes_notas").upsert(
      { ano, mes: monthKeyToNumber(mes), notas },
      { onConflict: "workspace_id,ano,mes" },
    ),
};

// ============================================================================
// Transações
// ============================================================================
export const transacoesApi = {
  insert: (id: string, mes: MonthKey, ano: number, t: {
    tipo: string; categoriaId: string; descricao: string; valor: number;
    formaPagamento: string; cardId?: string; parcelas?: number; proxMes?: boolean;
    recurrenceId?: string; data?: string;
  }) =>
    supabase.from("finan_transacoes").insert({
      id,
      data: t.data ?? `${ano}-${String(monthKeyToNumber(mes)).padStart(2, "0")}-01`,
      tipo: t.tipo, categoria_id: t.categoriaId, descricao: t.descricao, valor: t.valor,
      forma_pagamento: t.formaPagamento, card_id: t.cardId ?? null, parcelas: t.parcelas ?? null,
      prox_mes: t.proxMes ?? false, recurrence_id: t.recurrenceId ?? null,
    }),
  update: (id: string, patch: Record<string, unknown>) =>
    supabase.from("finan_transacoes").update(patch).eq("id", id),
  remove: (id: string) => supabase.from("finan_transacoes").delete().eq("id", id),
};

// ============================================================================
// Dívidas do mês
// ============================================================================
export const dividasApi = {
  insert: (id: string, ano: number, mes: MonthKey, d: { nome: string; data?: string; estimado: number; valorPago: number }) =>
    supabase.from("finan_dividas_mes").insert({
      id, ano, mes: monthKeyToNumber(mes), nome: d.nome, data: d.data ?? null,
      estimado: d.estimado, valor_pago: d.valorPago,
    }),
  update: (id: string, patch: Record<string, unknown>) =>
    supabase.from("finan_dividas_mes").update(patch).eq("id", id),
  remove: (id: string) => supabase.from("finan_dividas_mes").delete().eq("id", id),
};

// ============================================================================
// Contribuições
// ============================================================================
export const contribuicoesApi = {
  insert: (id: string, ano: number, mes: MonthKey, c: { categoriaId: string; nome: string; estimado: number; valorPosto: number }) =>
    supabase.from("finan_contribuicoes").insert({
      id, ano, mes: monthKeyToNumber(mes), categoria_id: c.categoriaId, nome: c.nome,
      estimado: c.estimado, valor_posto: c.valorPosto,
    }),
  update: (id: string, patch: Record<string, unknown>) =>
    supabase.from("finan_contribuicoes").update(patch).eq("id", id),
  remove: (id: string) => supabase.from("finan_contribuicoes").delete().eq("id", id),
};

// ============================================================================
// Recorrências
// ============================================================================
export const recorrenciasApi = {
  insert: (id: string, r: {
    ativo: boolean; tipo: string; categoriaId: string; descricao: string; valor: number;
    diaDoMes: number; formaPagamento: string; cardId?: string;
  }) =>
    supabase.from("finan_recorrencias").insert({
      id, ativo: r.ativo, tipo: r.tipo, categoria_id: r.categoriaId, descricao: r.descricao,
      valor: r.valor, dia_do_mes: r.diaDoMes, forma_pagamento: r.formaPagamento, card_id: r.cardId ?? null,
    }),
  update: (id: string, patch: Record<string, unknown>) =>
    supabase.from("finan_recorrencias").update(patch).eq("id", id),
  remove: (id: string) => supabase.from("finan_recorrencias").delete().eq("id", id),
  markApplied: (id: string, aplicadoEm: string[]) =>
    supabase.from("finan_recorrencias").update({ aplicado_em: aplicadoEm }).eq("id", id),
};

// ============================================================================
// Metas
// ============================================================================
export const metasApi = {
  insert: (
    id: string,
    g: {
      nome: string;
      alvo: number;
      guardado: number;
      prazo?: string;
      cor?: string;
      descricao?: string;
      contribuicaoMensal?: number;
    },
  ) =>
    supabase.from("finan_metas").insert({
      id, nome: g.nome, alvo: g.alvo, guardado: g.guardado,
      prazo: g.prazo ?? null, cor: g.cor ?? null, descricao: g.descricao ?? null,
      contribuicao_mensal: g.contribuicaoMensal ?? null,
    }),
  update: (id: string, patch: Record<string, unknown>) =>
    supabase.from("finan_metas").update(patch).eq("id", id),
  remove: (id: string) => supabase.from("finan_metas").update({ ativo: false }).eq("id", id),
};

// ============================================================================
// Bola de Neve
// ============================================================================
export const snowballApi = {
  insert: (id: string, d: {
    nome: string; valorInicial: number; valorAtual: number; prazoMeses: number;
    minMensal: number; dataInicio?: string; cor?: string; notas?: string;
  }) =>
    supabase.from("finan_snowball_debts").insert({
      id, nome: d.nome, valor_inicial: d.valorInicial, valor_atual: d.valorAtual,
      prazo_meses: d.prazoMeses, min_mensal: d.minMensal, data_inicio: d.dataInicio ?? null,
      cor: d.cor ?? null, notas: d.notas ?? null,
    }),
  update: (id: string, patch: Record<string, unknown>) =>
    supabase.from("finan_snowball_debts").update(patch).eq("id", id),
  remove: (id: string) => supabase.from("finan_snowball_debts").update({ ativo: false }).eq("id", id),
  setPagamento: (id: string, pagamentos: Record<string, number>, valorAtual: number) =>
    supabase.from("finan_snowball_debts").update({ pagamentos, valor_atual: valorAtual }).eq("id", id),
};

// ============================================================================
// Bola de Neve — livro-razão (pagamentos reais, aumentos por juros, acordos)
// ============================================================================
export interface RegistrarLancamentoInput {
  dividaId: string;
  tipo: DebtLedgerKind;
  valor: number;
  data: string;
  valorEsperado?: number;
  observacao?: string;
  /** Quando informada, o banco cria a saída real no extrato do mês. */
  categoriaId?: string;
  formaPagamento?: string;
  descricao?: string;
  /** Quando o lançamento vem de uma transação já criada pelo app. */
  transacaoId?: string;
}

export const snowballLedgerApi = {
  async registrar(
    input: RegistrarLancamentoInput,
  ): Promise<{ lancamento: DebtLedgerEntry; valorAtual: number }> {
    const { data, error } = await supabase.rpc("finan_registrar_lancamento_divida", {
      p_divida_id: input.dividaId,
      p_tipo: input.tipo,
      p_valor: input.valor,
      p_data: input.data,
      p_observacao: input.observacao ?? null,
      p_valor_esperado: input.valorEsperado ?? null,
      p_transacao_id: input.transacaoId ?? null,
      p_categoria_id: input.categoriaId ?? null,
      p_forma_pagamento: input.formaPagamento ?? "Pix",
      p_descricao: input.descricao ?? null,
    });
    if (error) throw error;
    const payload = data as { lancamento: any; valor_atual: number };
    return {
      lancamento: mapLancamento(payload.lancamento),
      valorAtual: Number(payload.valor_atual),
    };
  },

  async remover(opts: {
    lancamentoId?: string;
    transacaoId?: string;
    apagarTransacao?: boolean;
  }): Promise<number | null> {
    const { data, error } = await supabase.rpc("finan_remover_lancamento_divida", {
      p_lancamento_id: opts.lancamentoId ?? null,
      p_transacao_id: opts.transacaoId ?? null,
      p_apagar_transacao: opts.apagarTransacao ?? true,
    });
    if (error) throw error;
    const v = (data as { valor_atual: number | null })?.valor_atual;
    return v == null ? null : Number(v);
  },
};


// ============================================================================
// Reset total (perigoso — usado só em Configurações, com confirmação na UI)
// ============================================================================
export async function resetAllCloud(): Promise<void> {
  const tables = [
    "finan_transacoes", "finan_estimativas", "finan_faturas_cartao", "finan_dividas_mes",
    "finan_contribuicoes", "finan_mes_notas", "finan_cartao_fatura_inicial",
    "finan_recorrencias", "finan_metas", "finan_snowball_debts",
    "finan_cartoes", "finan_categorias",
  ];
  for (const t of tables) {
    // RLS já restringe ao workspace do usuário logado.
    const { error } = await supabase.from(t).delete().not("id", "is", null);
    if (error) console.error(`[finance/api] resetAllCloud:${t}`, error);
  }
  const workspaceId = await getMyWorkspaceId();
  if (workspaceId) await ensureCategoriasSeeded(workspaceId);
}

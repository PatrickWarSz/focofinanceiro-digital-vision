import { supabase as supabaseClient } from "@/lib/supabase";
import { aplicarPagamentosFatura } from "./faturas";
import { MONTHS, type MonthKey, type FinanceState, type MonthData, type ItemDecisao, type Transferencia } from "./types";
import { monthKeyToNumber, numberToMonthKey } from "./monthMap";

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
    contribuicoes,
    recorrencias,
    metas,
    snowball,
    dividasLancamentos,
    notas,
    transferencias,
    pagamentosFatura,
  ] = await Promise.all([
    supabase.from("finan_categorias").select("*").eq("ativo", true).order("criado_em"),
    supabase.from("finan_cartoes").select("*").eq("ativo", true).order("criado_em"),
    supabase.from("finan_cartao_fatura_inicial").select("*").eq("ano", ano),
    supabase.from("finan_estimativas").select("*").eq("ano", ano),
    supabase.from("finan_transacoes").select("*").eq("ano", ano).order("data", { ascending: false }),
    supabase.from("finan_faturas_cartao").select("*").eq("ano", ano),
    supabase.from("finan_contribuicoes").select("*").eq("ano", ano),
    supabase.from("finan_recorrencias").select("*").order("criado_em"),
    supabase.from("finan_metas").select("*").eq("ativo", true).order("criado_em"),
    supabase.from("finan_snowball_debts").select("*").eq("ativo", true).order("criado_em"),
    // Não filtra por ano: o histórico da dívida atravessa anos, diferente do resto do estado.
    supabase.from("finan_dividas_lancamentos").select("*").order("data_lancamento"),
    supabase.from("finan_mes_notas").select("*").eq("ano", ano),
    // Antes de rodar a migração das transferências a tabela não existe: o erro só é registrado
    // (veja o laço abaixo) e a lista fica vazia, sem derrubar o resto do estado.
    supabase.from("finan_transferencias").select("*").gte("data", `${ano}-01-01`).lte("data", `${ano}-12-31`).order("data"),
    // Idem: sem a migração dos cartões a tabela não existe; o erro só é registrado e o "pago" antigo segue valendo.
    supabase.from("finan_fatura_pagamentos").select("*").eq("ano", ano).order("data"),
  ]);

  for (const [label, res] of Object.entries({
    categorias, cartoes, faturaInicial, estimativas, transacoes,
    faturas, contribuicoes, recorrencias, metas, snowball, dividasLancamentos, notas, transferencias, pagamentosFatura,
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
  // Pagamentos registrados somam ao "pago" (mesma regra da API, módulo compartilhado).
  if (!pagamentosFatura.error) aplicarPagamentosFatura(meses, (pagamentosFatura.data ?? []) as never);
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
      id: row.id,
      data: row.data,
      tipo: row.tipo,
      categoriaId: row.categoria_id,
      descricao: row.descricao,
      valor: Number(row.valor),
      formaPagamento: row.forma_pagamento,
      cardId: row.card_id ?? undefined,
      parcelas: row.parcelas ?? undefined,
      proxMes: row.prox_mes,
      status: (row.status as "realizado" | "previsto") ?? "realizado",
      grupoParcelamentoId: row.grupo_parcelamento_id ?? undefined,
      parcelaAtual: row.parcela_atual ?? undefined,
      totalParcelas: row.total_parcelas ?? undefined,
      valorTotalParcelamento: row.valor_total_parcelamento != null ? Number(row.valor_total_parcelamento) : undefined,
      recurrenceId: row.recurrence_id ?? undefined,
      origem: row.origem ?? undefined,
    });

  }
  for (const row of notas.data ?? []) {
    const mk = numberToMonthKey(row.mes);
    meses[mk].notas = row.notas ?? "";
    meses[mk].saldoInicial = row.saldo_inicial != null ? Number(row.saldo_inicial) : null;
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
      id: c.id,
      nome: c.nome,
      diaFechamento: c.dia_fechamento != null ? Number(c.dia_fechamento) : null,
      diaVencimento: c.dia_vencimento != null ? Number(c.dia_vencimento) : null,
      limite: c.limite != null ? Number(c.limite) : null,
      faturaInicial: faturaInicialByCard[c.id] ?? {},
    })),

    meses,
    transferencias: (transferencias.error ? [] : transferencias.data ?? []).map(
      (r): Transferencia => ({
        id: r.id, data: r.data, valor: Number(r.valor),
        contaOrigem: r.conta_origem, contaDestino: r.conta_destino,
        descricao: r.descricao ?? undefined, observacao: r.observacao ?? undefined,
        origem: r.origem ?? undefined,
      }),
    ),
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
    snowball: (snowball.data ?? []).map((d) => ({
      id: d.id, nome: d.nome, valorInicial: Number(d.valor_inicial), valorAtual: Number(d.valor_atual),
      prazoMeses: d.prazo_meses ?? null, minMensal: d.min_mensal != null ? Number(d.min_mensal) : null,
      dataInicio: d.data_inicio ?? undefined,
      lancamentos: (dividasLancamentos.data ?? [])
        .filter((l) => l.divida_id === d.id)
        .map((l) => ({
          id: l.id, dividaId: l.divida_id, tipo: l.tipo, valor: Number(l.valor),
          valorEsperado: l.valor_esperado != null ? Number(l.valor_esperado) : undefined,
          dataLancamento: l.data_lancamento, observacao: l.observacao ?? undefined,
          transacaoId: l.transacao_id ?? undefined, criadoEm: l.criado_em,
        })),
      pagamentos: d.pagamentos ?? {}, cor: d.cor ?? undefined, notas: d.notas ?? undefined,
      credor: d.credor ?? undefined, tipoCredor: d.tipo_credor ?? undefined,
      taxaJurosMensal: d.taxa_juros_mensal != null ? Number(d.taxa_juros_mensal) : undefined,
      negativada: d.negativada ?? false, emNegociacao: d.em_negociacao ?? false,
      valorNegociado: d.valor_negociado != null ? Number(d.valor_negociado) : undefined,
      dataLimiteAcordo: d.data_limite_acordo ?? undefined, aOrganizar: d.a_organizar ?? false,
    })),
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

// ----------------------------------------------------------------------------
// Categorias pela TELA, com as MESMAS regras e mensagens da integração: as funções
// finan_criar/renomear/apagar_categoria usam a mesma implementação interna do assistente
// (db/20261223_categorias_tela_semente.sql).
// ----------------------------------------------------------------------------
export type ResultadoCategoriaTela =
  | { kind: "ok"; dados: Record<string, any> } // eslint-disable-line @typescript-eslint/no-explicit-any
  | { kind: "recusa"; codigo: string; mensagem: string }
  /** A função ainda não existe no banco (migração não rodada): a tela usa o jeito antigo. */
  | { kind: "indisponivel" };

async function chamarCategoriaTela(fn: string, args: Record<string, unknown>): Promise<ResultadoCategoriaTela> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    const code = String((error as { code?: string }).code ?? "");
    if (code === "42883" || code === "PGRST202") return { kind: "indisponivel" };
    throw error;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = (data ?? {}) as Record<string, any>;
  if (r.ok === false) return { kind: "recusa", codigo: String(r.codigo ?? ""), mensagem: String(r.mensagem ?? "Não foi possível concluir.") };
  return { kind: "ok", dados: r };
}

export const categoriasTelaApi = {
  criar: (nome: string, grupo: string) => chamarCategoriaTela("finan_criar_categoria", { p_dados: { nome, grupo } }),
  renomear: (id: string, nome: string) => chamarCategoriaTela("finan_renomear_categoria", { p_id: id, p_dados: { nome } }),
  apagar: (id: string, destinoId?: string | null) =>
    chamarCategoriaTela("finan_apagar_categoria", { p_id: id, p_dados: destinoId ? { destino_id: destinoId } : {} }),
  uso: (id: string) => chamarCategoriaTela("finan_categoria_uso", { p_id: id }),
};

// ============================================================================
// Cartões
// ============================================================================
export const cartoesApi = {
  insert: (
    id: string,
    dados: { nome: string; diaFechamento?: number | null; diaVencimento?: number | null; limite?: number | null } | string,
  ) => {
    const payload =
      typeof dados === "string"
        ? { id, nome: dados }
        : {
            id,
            nome: dados.nome,
            dia_fechamento: dados.diaFechamento ?? null,
            dia_vencimento: dados.diaVencimento ?? null,
            limite: dados.limite ?? null,
          };
    return supabase.from("finan_cartoes").insert(payload as any);
  },
  update: (id: string, patch: Record<string, unknown>) =>
    supabase.from("finan_cartoes").update(patch).eq("id", id),
  remove: (id: string) => supabase.from("finan_cartoes").update({ ativo: false }).eq("id", id),
  setFaturaInicial: (cardId: string, ano: number, mes: MonthKey, valor: number) =>
    supabase
      .from("finan_cartao_fatura_inicial")
      .upsert({ card_id: cardId, ano, mes: monthKeyToNumber(mes), valor }, { onConflict: "card_id,ano,mes" }),
  // Busca a fatura inicial de TODOS os cartões pra um ano específico — usado
  // quando o ano escolhido no cadastro é diferente do ano carregado em
  // memória (ex.: cadastrando fatura de 2027 enquanto o app roda em 2026).
  getFaturaInicialPorAno: async (ano: number): Promise<Record<string, Partial<Record<MonthKey, number>>>> => {
    const { data, error } = await supabase
      .from("finan_cartao_fatura_inicial")
      .select("*")
      .eq("ano", ano);
    if (error) {
      console.error("[finance/api] getFaturaInicialPorAno", error);
      return {};
    }
    const byCard: Record<string, Partial<Record<MonthKey, number>>> = {};
    for (const row of data ?? []) {
      byCard[row.card_id] ??= {};
      byCard[row.card_id][numberToMonthKey(row.mes)] = Number(row.valor);
    }
    return byCard;
  },
};

// ============================================================================
// Mês: estimativas, fatura paga, notas
// ============================================================================
export async function loadMonthEstimates(
  ano: number,
  mes: MonthKey,
): Promise<Pick<MonthData, "entradas" | "essenciais" | "naoEssenciais">> {
  const { data, error } = await supabase
    .from("finan_estimativas")
    .select("grupo, categoria_id, estimado")
    .eq("ano", ano)
    .eq("mes", monthKeyToNumber(mes));
  if (error) throw error;

  const estimates: Pick<MonthData, "entradas" | "essenciais" | "naoEssenciais"> = {
    entradas: [],
    essenciais: [],
    naoEssenciais: [],
  };
  for (const row of data ?? []) {
    const grupo = row.grupo as "entradas" | "essenciais" | "naoEssenciais";
    estimates[grupo].push({ categoriaId: row.categoria_id, estimado: Number(row.estimado) });
  }
  return estimates;
}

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
  setSaldoInicial: (ano: number, mes: MonthKey, saldoInicial: number | null) =>
    supabase.from("finan_mes_notas").upsert(
      { ano, mes: monthKeyToNumber(mes), saldo_inicial: saldoInicial },
      { onConflict: "workspace_id,ano,mes" },
    ),
};


// ============================================================================
// Transações
// ============================================================================
export const transacoesApi = {
  insert: (
    id: string,
    mes: MonthKey,
    ano: number,
    t: {
      tipo: string;
      categoriaId: string;
      descricao: string;
      valor: number;
      formaPagamento: string;
      cardId?: string;
      parcelas?: number;
      proxMes?: boolean;
      recurrenceId?: string;
      data?: string;
      status?: "realizado" | "previsto";
      grupoParcelamentoId?: string;
      parcelaAtual?: number;
      totalParcelas?: number;
      valorTotalParcelamento?: number;
    },
  ) =>
    supabase.from("finan_transacoes").insert({
      id,
      data: t.data ?? `${ano}-${String(monthKeyToNumber(mes)).padStart(2, "0")}-01`,
      tipo: t.tipo,
      categoria_id: t.categoriaId,
      descricao: t.descricao,
      valor: t.valor,
      forma_pagamento: t.formaPagamento,
      card_id: t.cardId ?? null,
      parcelas: t.parcelas ?? null,
      prox_mes: t.proxMes ?? false,
      recurrence_id: t.recurrenceId ?? null,
      status: t.status ?? "realizado",
      grupo_parcelamento_id: t.grupoParcelamentoId ?? null,
      parcela_atual: t.parcelaAtual ?? null,
      total_parcelas: t.totalParcelas ?? null,
      valor_total_parcelamento: t.valorTotalParcelamento ?? null,
    } as any),
  update: (id: string, patch: Record<string, unknown>) =>
    supabase.from("finan_transacoes").update(patch).eq("id", id),
  remove: (id: string) => supabase.from("finan_transacoes").delete().eq("id", id),
  removeGroupFuturas: async (grupoId: string, currentId: string) => {
    await supabase.from("finan_transacoes").delete().eq("id", currentId);
    return supabase
      .from("finan_transacoes")
      .delete()
      .eq("grupo_parcelamento_id", grupoId)
      .eq("status", "previsto");
  },
};


// ============================================================================
// Dívidas do mês
// ============================================================================
// ============================================================================
// Contribuições
// ============================================================================
// ============================================================================
// Transferências entre contas próprias (neutras: fora de entradas, saídas e saldo)
// ============================================================================
export const transferenciasApi = {
  insert: (t: Transferencia) =>
    supabase.from("finan_transferencias").insert({
      id: t.id, data: t.data, valor: t.valor,
      conta_origem: t.contaOrigem, conta_destino: t.contaDestino,
      descricao: t.descricao ?? null, observacao: t.observacao ?? null,
      origem: "manual",
    }),
  remove: (id: string) => supabase.from("finan_transferencias").delete().eq("id", id),
};

// ============================================================================
// Pagamentos de fatura de cartão (um registro por pagamento)
// ============================================================================
export const pagamentosFaturaApi = {
  insert: (p: { id: string; cardId: string; ano: number; mes: MonthKey; data: string; valor: number }) =>
    supabase.from("finan_fatura_pagamentos").insert({
      id: p.id, card_id: p.cardId, ano: p.ano, mes: monthKeyToNumber(p.mes), data: p.data, valor: p.valor, origem: "manual",
    }),
  remove: (id: string) => supabase.from("finan_fatura_pagamentos").delete().eq("id", id),
};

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
    nome: string; valorInicial: number; valorAtual: number; prazoMeses: number | null;
    minMensal: number | null; dataInicio?: string; cor?: string; notas?: string;
    credor?: string; tipoCredor?: string; taxaJurosMensal?: number;
    negativada?: boolean; emNegociacao?: boolean; valorNegociado?: number;
    dataLimiteAcordo?: string; aOrganizar?: boolean;
  }) =>
    supabase.from("finan_snowball_debts").insert({
      id, nome: d.nome, valor_inicial: d.valorInicial, valor_atual: d.valorAtual,
      prazo_meses: d.prazoMeses, min_mensal: d.minMensal, data_inicio: d.dataInicio ?? null,
      cor: d.cor ?? null, notas: d.notas ?? null,
      credor: d.credor ?? null, tipo_credor: d.tipoCredor ?? null,
      taxa_juros_mensal: d.taxaJurosMensal ?? null,
      negativada: d.negativada ?? false, em_negociacao: d.emNegociacao ?? false,
      valor_negociado: d.valorNegociado ?? null, data_limite_acordo: d.dataLimiteAcordo ?? null,
      a_organizar: d.aOrganizar ?? false,
    }),
  update: (id: string, patch: Record<string, unknown>) =>
    supabase.from("finan_snowball_debts").update(patch).eq("id", id),
  remove: (id: string) => supabase.from("finan_snowball_debts").update({ ativo: false }).eq("id", id),
};

// ============================================================================
// Lançamentos da dívida (pagamentos e ajustes) — livro-razão via RPC atômica
// ============================================================================
export interface DividaLancamentoRow {
  id: string;
  divida_id: string;
  tipo: string;
  valor: number | string;
  valor_esperado: number | string | null;
  data_lancamento: string;
  observacao: string | null;
  transacao_id: string | null;
  criado_em: string;
}

export interface RegistrarLancamentoResult {
  lancamento: DividaLancamentoRow;
  valor_atual: number | string;
}

export const dividaLancamentosApi = {
  registrar: (params: {
    dividaId: string;
    tipo: "pagamento" | "ajuste_aumento" | "ajuste_reducao";
    valor: number;
    data?: string; // ISO yyyy-mm-dd; default = hoje no banco
    observacao?: string;
    valorEsperado?: number;
    /** Categoria da saída real no extrato. Sem categoria, o banco não cria transação. */
    categoriaId?: string;
    formaPagamento?: string;
    descricao?: string;
    /** Se a transação já foi criada por fora (ex.: TransactionSheet), só vincula — não duplica. */
    transacaoId?: string;
  }) =>
    supabase.rpc("finan_registrar_lancamento_divida", {
      p_divida_id: params.dividaId,
      p_tipo: params.tipo,
      p_valor: params.valor,
      p_data: params.data ?? undefined,
      p_observacao: params.observacao ?? undefined,
      p_valor_esperado: params.valorEsperado ?? undefined,
      p_transacao_id: params.transacaoId ?? undefined,
      p_categoria_id: params.categoriaId ?? undefined,
      p_forma_pagamento: params.formaPagamento ?? "Pix",
      p_descricao: params.descricao ?? undefined,
    }) as unknown as PromiseLike<{
      data: RegistrarLancamentoResult | null;
      error: { message: string } | null;
    }>,
  remover: (lancamentoId: string) =>
    supabase.rpc("finan_remover_lancamento_divida", { p_lancamento_id: lancamentoId }),
  /** Chamado quando uma transação vinculada a uma dívida é apagada pelo fluxo genérico. */
  reverterPorTransacao: (transacaoId: string) =>
    supabase.rpc("finan_remover_lancamento_divida", {
      p_transacao_id: transacaoId,
      p_apagar_transacao: false,
    }),
};


// ============================================================================
// Painel de Decisão (Fase 5) — itens que competem pelo dinheiro do mês
// ============================================================================
interface ItemDecisaoRow {
  id: string;
  titulo: string;
  tipo: string;
  custo_estimado: number | string;
  risco_de_adiar: string;
  divida_id: string | null;
  notas: string | null;
  resolvido: boolean;
  resolvido_em: string | null;
  criado_em: string;
  atualizado_em: string;
}

function rowToItemDecisao(row: ItemDecisaoRow): ItemDecisao {
  return {
    id: row.id,
    titulo: row.titulo,
    tipo: row.tipo as ItemDecisao["tipo"],
    custoEstimado: Number(row.custo_estimado),
    riscoDeAdiar: row.risco_de_adiar as ItemDecisao["riscoDeAdiar"],
    dividaId: row.divida_id ?? undefined,
    notas: row.notas ?? undefined,
    resolvido: row.resolvido,
    resolvidoEm: row.resolvido_em ?? undefined,
    criadoEm: row.criado_em,
    atualizadoEm: row.atualizado_em,
  };
}

export const itensDecisaoApi = {
  listar: async (): Promise<ItemDecisao[]> => {
    const { data, error } = await supabase
      .from("finan_itens_decisao")
      .select("*")
      .order("resolvido", { ascending: true })
      .order("criado_em", { ascending: false });
    if (error) {
      console.error("[finance/api] itensDecisaoApi.listar", error);
      return [];
    }
    return (data ?? []).map(rowToItemDecisao);
  },
  inserir: (id: string, item: {
    titulo: string; tipo: string; custoEstimado: number; riscoDeAdiar: string;
    dividaId?: string; notas?: string;
  }) =>
    supabase.from("finan_itens_decisao").insert({
      id, titulo: item.titulo, tipo: item.tipo, custo_estimado: item.custoEstimado,
      risco_de_adiar: item.riscoDeAdiar, divida_id: item.dividaId ?? null,
      notas: item.notas ?? null,
    }),
  update: (id: string, patch: Record<string, unknown>) =>
    supabase.from("finan_itens_decisao").update(patch).eq("id", id),
  remover: (id: string) => supabase.from("finan_itens_decisao").delete().eq("id", id),
};

// ============================================================================
// Reset total (perigoso — usado só em Configurações, com confirmação na UI)
// ============================================================================
export async function resetAllCloud(): Promise<void> {
  const tables = [
    "finan_transacoes", "finan_estimativas", "finan_faturas_cartao",
    "finan_contribuicoes", "finan_mes_notas", "finan_cartao_fatura_inicial",
    "finan_recorrencias", "finan_metas", "finan_snowball_debts",
    "finan_cartoes", "finan_categorias", "finan_itens_decisao", "finan_transferencias", "finan_fatura_pagamentos",
    // Tabela da antiga IA interna: sem uso no app, mas ainda pode ter dados do usuário.
    "finan_coach_memoria",
  ];
  for (const t of tables) {
    // RLS já restringe ao workspace do usuário logado.
    const { error } = await supabase.from(t).delete().not("id", "is", null);
    if (error) console.error(`[finance/api] resetAllCloud:${t}`, error);
  }
  const workspaceId = await getMyWorkspaceId();
  if (workspaceId) await ensureCategoriasSeeded(workspaceId);
}

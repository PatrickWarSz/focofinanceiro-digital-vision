import { MONTHS, type FinanceState, type MonthData, type MonthKey } from "./types";
import { numberToMonthKey } from "./monthMap";
import { aplicarPagamentosFatura } from "./faturas";

// Monta o FinanceState a partir das linhas cruas do banco (mesmo formato que
// o app carrega em loadFinanceState). Usado pela API de agentes, que recebe as
// linhas de uma só vez pela função finan_agent_snapshot.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

export interface FinanceRows {
  categorias: Row[];
  cartoes: Row[];
  fatura_inicial: Row[];
  estimativas: Row[];
  transacoes: Row[];
  faturas: Row[];
  contribuicoes: Row[];
  recorrencias: Row[];
  metas: Row[];
  snowball: Row[];
  dividas_lancamentos: Row[];
  notas: Row[];
  /** Pagamentos de fatura registrados um a um (opcional: bancos antigos não têm). */
  pagamentos_fatura?: Row[];
}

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

export function buildFinanceStateFromRows(ano: number, rows: FinanceRows): FinanceState {
  const meses = {} as Record<MonthKey, MonthData>;
  for (const m of MONTHS) meses[m.key] = emptyMonth();

  for (const row of rows.estimativas) {
    const grupo = row.grupo as "entradas" | "essenciais" | "naoEssenciais";
    meses[numberToMonthKey(row.mes)][grupo].push({
      categoriaId: row.categoria_id,
      estimado: Number(row.estimado),
    });
  }
  for (const row of rows.faturas) {
    meses[numberToMonthKey(row.mes)].invoices.push({
      cardId: row.card_id,
      valorPago: Number(row.valor_pago),
    });
  }
  // Pagamentos registrados somam ao "pago" (mesma regra da tela, módulo compartilhado).
  aplicarPagamentosFatura(meses, (rows.pagamentos_fatura ?? []) as never);
  for (const row of rows.contribuicoes) {
    meses[numberToMonthKey(row.mes)].contributions.push({
      id: row.id,
      categoriaId: row.categoria_id,
      nome: row.nome,
      estimado: Number(row.estimado),
      valorPosto: Number(row.valor_posto),
    });
  }
  for (const row of rows.transacoes) {
    meses[numberToMonthKey(row.mes)].transactions.push({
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
      recurrenceId: row.recurrence_id ?? undefined,
      observacao: row.observacao ?? undefined,
      origem: row.origem ?? undefined,
    });
  }
  for (const row of rows.notas) {
    const m = meses[numberToMonthKey(row.mes)];
    m.notas = row.notas ?? "";
    // null = "não informado" (diferente de zero). Mesma regra da carga da tela.
    m.saldoInicial = row.saldo_inicial != null ? Number(row.saldo_inicial) : null;
  }

  const faturaInicialByCard: Record<string, Partial<Record<MonthKey, number>>> = {};
  for (const row of rows.fatura_inicial) {
    faturaInicialByCard[row.card_id] ??= {};
    faturaInicialByCard[row.card_id][numberToMonthKey(row.mes)] = Number(row.valor);
  }

  return {
    ano,
    categorias: rows.categorias.map((c) => ({
      id: c.id,
      nome: c.nome,
      grupo: c.grupo,
      cor: c.cor ?? undefined,
    })),
    cartoes: rows.cartoes.map((c) => ({
      id: c.id,
      nome: c.nome,
      diaFechamento: c.dia_fechamento != null ? Number(c.dia_fechamento) : null,
      diaVencimento: c.dia_vencimento != null ? Number(c.dia_vencimento) : null,
      limite: c.limite != null ? Number(c.limite) : null,
      faturaInicial: faturaInicialByCard[c.id] ?? {},
    })),
    meses,
    recorrencias: rows.recorrencias.map((r) => ({
      id: r.id,
      ativo: r.ativo,
      tipo: r.tipo,
      categoriaId: r.categoria_id,
      descricao: r.descricao,
      valor: Number(r.valor),
      diaDoMes: r.dia_do_mes,
      formaPagamento: r.forma_pagamento,
      cardId: r.card_id ?? undefined,
      aplicadoEm: (r.aplicado_em ?? []).map((p: string) => numberToMonthKey(Number(p.split("-")[1]))),
    })),
    metas: rows.metas.map((g) => ({
      id: g.id,
      nome: g.nome,
      alvo: Number(g.alvo),
      guardado: Number(g.guardado),
      prazo: g.prazo ?? undefined,
      cor: g.cor ?? undefined,
      descricao: g.descricao ?? undefined,
      contribuicaoMensal: g.contribuicao_mensal != null ? Number(g.contribuicao_mensal) : undefined,
    })),
    snowball: rows.snowball.map((d) => ({
      id: d.id,
      nome: d.nome,
      valorInicial: Number(d.valor_inicial),
      valorAtual: Number(d.valor_atual),
      prazoMeses: d.prazo_meses ?? null,
      minMensal: d.min_mensal != null ? Number(d.min_mensal) : null,
      dataInicio: d.data_inicio ?? undefined,
      lancamentos: rows.dividas_lancamentos
        .filter((l) => l.divida_id === d.id)
        .map((l) => ({
          id: l.id,
          dividaId: l.divida_id,
          tipo: l.tipo,
          valor: Number(l.valor),
          valorEsperado: l.valor_esperado != null ? Number(l.valor_esperado) : undefined,
          dataLancamento: l.data_lancamento,
          observacao: l.observacao ?? undefined,
          transacaoId: l.transacao_id ?? undefined,
          criadoEm: l.criado_em,
        })),
      pagamentos: d.pagamentos ?? {},
      cor: d.cor ?? undefined,
      notas: d.notas ?? undefined,
      credor: d.credor ?? undefined,
      tipoCredor: d.tipo_credor ?? undefined,
      taxaJurosMensal: d.taxa_juros_mensal != null ? Number(d.taxa_juros_mensal) : undefined,
      negativada: d.negativada ?? false,
      emNegociacao: d.em_negociacao ?? false,
      valorNegociado: d.valor_negociado != null ? Number(d.valor_negociado) : undefined,
      dataLimiteAcordo: d.data_limite_acordo ?? undefined,
      aOrganizar: d.a_organizar ?? false,
    })),
  };
}

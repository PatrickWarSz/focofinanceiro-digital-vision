import { monthSummary, cardInvoiceAtual } from "../finance/summary";
import { periodoKey, numberToMonthKey } from "../finance/monthMap";
import { parcelaDoMes } from "../finance/debts";
import type { CategoryGroup, FinanceState, MonthKey, Transaction } from "../finance/types";

export const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

type GrupoMes = "entradas" | "essenciais" | "naoEssenciais";

const GRUPOS: { chave: string; grupo: GrupoMes; categoria: CategoryGroup }[] = [
  { chave: "entradas", grupo: "entradas", categoria: "entrada" },
  { chave: "essenciais", grupo: "essenciais", categoria: "essencial" },
  { chave: "nao_essenciais", grupo: "naoEssenciais", categoria: "nao_essencial" },
];

export function lancamentoOut(state: FinanceState, t: Transaction) {
  const cat = state.categorias.find((c) => c.id === t.categoriaId);
  return {
    id: t.id,
    data: t.data,
    tipo: t.tipo,
    valor: r2(t.valor),
    descricao: t.descricao,
    categoria: cat ? { id: cat.id, nome: cat.nome, grupo: cat.grupo } : { id: t.categoriaId },
    forma_pagamento: t.formaPagamento,
    cartao_id: t.cardId ?? null,
    observacao: t.observacao ?? null,
    origem: t.origem ?? "manual",
  };
}

/** Estimado, real e falta de uma categoria — mesma conta da tela do Mês. */
export function planejamentoDaCategoria(state: FinanceState, mes: MonthKey, categoriaId: string) {
  const s = monthSummary(state, mes);
  const cat = state.categorias.find((c) => c.id === categoriaId);
  const g = GRUPOS.find((x) => x.categoria === cat?.grupo);
  const estimado = g ? (state.meses[mes][g.grupo].find((r) => r.categoriaId === categoriaId)?.estimado ?? 0) : 0;
  const real = s.realPorCategoria(categoriaId);
  return {
    periodo: periodoKey(state.ano, mes),
    categoria: cat?.nome ?? null,
    estimado: r2(estimado),
    real: r2(real),
    falta: r2(estimado - real),
    saldo_real_mes: r2(s.saldoReal),
    saldo_estimado_mes: r2(s.saldoEstimado),
  };
}

export function resumoDoMes(state: FinanceState, mes: MonthKey) {
  const s = monthSummary(state, mes);
  return {
    entrada_estimada: r2(s.entradaEstimada),
    entrada_real: r2(s.entradaReal),
    saida_estimada_total: r2(s.saidaEstimadaTotal),
    saida_real_total: r2(s.saidaRealTotal),
    saldo_estimado: r2(s.saldoEstimado),
    saldo_real: r2(s.saldoReal),
    // Saldo inicial: null = não informado (nunca assumido como zero). Saldo final em caixa =
    // saldo inicial + entradas reais - saídas reais, a mesma conta do destaque da tela.
    saldo_inicial: s.saldoInicial === null ? null : r2(s.saldoInicial),
    saldo_inicial_informado: s.saldoInicial !== null,
    saldo_final_real: r2(s.saldoFinalReal),
    essencial_estimado: r2(s.essencialEstimado),
    nao_essencial_estimado: r2(s.naoEssEstimado),
    fatura_cartoes_estimada: r2(s.cardFaturaEstimada),
    dividas_estimada: r2(s.dividasEstimado),
    contribuicoes_estimada: r2(s.contribEstimada),
    pago_a_vista: r2(s.pagoAVista),
    pago_no_cartao: r2(s.pagoNoCartao),
    pago_no_prox_mes: r2(s.pagoNoProxMes),
    fatura_paga: r2(s.faturaPaga),
    dividas_pagas: r2(s.dividasPagas),
    contribuicoes_feitas: r2(s.contribFeitas),
  };
}

export function mesCompleto(state: FinanceState, mes: MonthKey) {
  const s = monthSummary(state, mes);
  const md = state.meses[mes];
  const periodo = periodoKey(state.ano, mes);

  const grupos: Record<string, unknown> = {};
  for (const g of GRUPOS) {
    // Mesma regra da tela: só aparece categoria com estimado > 0 ou movimento.
    const linhas = state.categorias
      .filter((c) => c.grupo === g.categoria)
      .map((c) => {
        const estimado = md[g.grupo].find((r) => r.categoriaId === c.id)?.estimado ?? 0;
        const real = s.realPorCategoria(c.id);
        return { categoria_id: c.id, nome: c.nome, estimado: r2(estimado), real: r2(real), falta: r2(estimado - real) };
      })
      .filter((l) => l.estimado > 0 || l.real !== 0);
    const estimado = linhas.reduce((a, l) => a + l.estimado, 0);
    const real = linhas.reduce((a, l) => a + l.real, 0);
    grupos[g.chave] = { categorias: linhas, total: { estimado: r2(estimado), real: r2(real), falta: r2(estimado - real) } };
  }

  const cartoes = state.cartoes.map((c) => {
    const f = cardInvoiceAtual(state, mes, c.id);
    return {
      cartao_id: c.id,
      nome: c.nome,
      fatura_anterior: r2(f.inicial),
      compras_do_mes: r2(f.novasCompras),
      total: r2(f.total),
      pago: r2(f.pago),
      restante: r2(Math.max(f.total - f.pago, 0)),
    };
  });

  const dividas = state.snowball
    .map((d) => {
      const pagoNoMes = d.lancamentos
        .filter((l) => l.tipo === "pagamento" && l.dataLancamento.slice(0, 7) === periodo)
        .reduce((a, l) => a + l.valor, 0);
      return { d, pagoNoMes };
    })
    .filter(({ d, pagoNoMes }) => d.valorAtual > 0 || pagoNoMes > 0)
    .map(({ d, pagoNoMes }) => {
      return {
        id: d.id,
        nome: d.nome,
        saldo_atual: r2(d.valorAtual),
        // Parcela com vencimento neste mês (mesma regra da tela). Sem parcela no mês = 0;
        // o saldo total aparece em saldo_atual e nunca vira parcela.
        parcela_estimada: r2(parcelaDoMes(d, state.ano, mes)),
        pago_no_mes: r2(pagoNoMes),
      };
    });

  const contribuicoes = md.contributions.map((c) => ({
    id: c.id,
    categoria_id: c.categoriaId,
    nome: c.nome,
    estimado: r2(c.estimado),
    valor_posto: r2(c.valorPosto),
    falta: r2(c.estimado - c.valorPosto),
  }));

  const lancamentos = [...md.transactions]
    .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0))
    .map((t) => lancamentoOut(state, t));

  return {
    periodo,
    ano: state.ano,
    mes,
    resumo: resumoDoMes(state, mes),
    ...grupos,
    fatura_cartoes: cartoes,
    dividas_a_pagar: dividas,
    contribuicoes,
    lancamentos,
    observacoes: md.notas ?? "",
  };
}

export function mesDeData(dataISO: string): { ano: number; mes: MonthKey } {
  return { ano: Number(dataISO.slice(0, 4)), mes: numberToMonthKey(Number(dataISO.slice(5, 7))) };
}

/**
 * Planejamento (esperado) do mês: TODAS as categorias de entrada, essencial e não essencial,
 * inclusive as com esperado zero, para o assistente saber o que dá para preencher.
 * (O GET /mes lista só as que têm esperado ou movimento, como a tela.)
 */
export function planejamentoDoMes(state: FinanceState, mes: MonthKey) {
  const s = monthSummary(state, mes);
  const md = state.meses[mes];
  const grupos: Record<string, unknown> = {};
  for (const g of GRUPOS) {
    const linhas = state.categorias
      .filter((c) => c.grupo === g.categoria)
      .map((c) => {
        const estimado = md[g.grupo].find((r) => r.categoriaId === c.id)?.estimado ?? 0;
        const real = s.realPorCategoria(c.id);
        return { categoria_id: c.id, nome: c.nome, estimado: r2(estimado), real: r2(real), falta: r2(estimado - real) };
      });
    const estimado = linhas.reduce((a, l) => a + l.estimado, 0);
    const real = linhas.reduce((a, l) => a + l.real, 0);
    grupos[g.chave] = { categorias: linhas, total: { estimado: r2(estimado), real: r2(real), falta: r2(estimado - real) } };
  }
  return {
    periodo: periodoKey(state.ano, mes),
    ...grupos,
    resumo: {
      entrada_estimada: r2(s.entradaEstimada),
      essencial_estimado: r2(s.essencialEstimado),
      nao_essencial_estimado: r2(s.naoEssEstimado),
      fatura_cartoes_estimada: r2(s.cardFaturaEstimada),
      dividas_estimada: r2(s.dividasEstimado),
      contribuicoes_estimada: r2(s.contribEstimada),
      saida_estimada_total: r2(s.saidaEstimadaTotal),
      saldo_estimado: r2(s.saldoEstimado),
      saldo_real: r2(s.saldoReal),
    },
  };
}

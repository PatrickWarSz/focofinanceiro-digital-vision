import { type FinanceState, type MonthKey } from "./types";
import { dividasEstimadoDoMes } from "./debts";
import { MONTHS } from "./types";
import { periodoKey } from "./monthMap";

// Cálculos do mês SEM React: usados pela tela (store.tsx) e pela API de
// agentes (src/lib/agent). Mover a lógica para cá não muda nenhum número.

export function monthSummary(state: FinanceState, mes: MonthKey) {
  const md = state.meses[mes];
  const cats = new Map(state.categorias.map((c) => [c.id, c]));
  const periodo = periodoKey(state.ano, mes); // "YYYY-MM"

  // Lançamentos de pagamento da Bola de Neve que caem neste mês — vêm do
  // razão persistido (finan_dividas_lancamentos), não mais do JSONB legado
  // nem do campo efêmero Transaction.snowballDebtId (que nunca sobrevivia a
  // um reload e causava dupla contagem no saldo real).
  const lancamentosPagamentoDoMes = state.snowball.flatMap((d) =>
    d.lancamentos.filter((l) => l.tipo === "pagamento" && l.dataLancamento.slice(0, 7) === periodo),
  );
  const transacaoIdsDeDivida = new Set(
    lancamentosPagamentoDoMes.map((l) => l.transacaoId).filter(Boolean),
  );

  const entradaEstimada = md.entradas.reduce((a, b) => a + (b.estimado || 0), 0);
  const essencialEstimado = md.essenciais.reduce((a, b) => a + (b.estimado || 0), 0);
  const naoEssEstimado = md.naoEssenciais.reduce((a, b) => a + (b.estimado || 0), 0);
  // Dívida só entra no estimado do mês pela parcela com vencimento NESTE mês
  // (regra única em debts.ts). Sem parcela no mês = 0; o saldo total fica na
  // Bola de Neve e nunca entra aqui.
  const dividasEstimado = dividasEstimadoDoMes(state.snowball, state.ano, mes);

  const contribEstimada = md.contributions.reduce((a, b) => a + (b.estimado || 0), 0);

  const txByCat: Record<string, number> = {};
  let entradaReal = 0;
  let saidaReal = 0;
  let pagoNoCartao = 0;
  let pagoAVista = 0;
  let pagoNoProxMes = 0;

  for (const t of md.transactions) {
    // Parcela futura ou compromisso previsto não entra no fluxo de caixa real do mês
    if (t.status === "previsto") continue;

    txByCat[t.categoriaId] = (txByCat[t.categoriaId] || 0) + t.valor;
    if (t.tipo === "entrada") entradaReal += t.valor;
    else if (transacaoIdsDeDivida.has(t.id)) {
      // Pagamento de dívida da Bola de Neve: entra no total via `dividasPagas`
      // (somado do razão). Não soma aqui de novo, senão o mesmo pagamento
      // conta duas vezes no saldo do mês.
    } else {
      saidaReal += t.valor;
      if (t.cardId) pagoNoCartao += t.valor;
      else pagoAVista += t.valor;
      if (t.proxMes) pagoNoProxMes += t.valor;
    }
  }

  const realPorCategoria = (id: string) => txByCat[id] || 0;

  const faturaPaga = md.invoices.reduce((a, b) => a + (b.valorPago || 0), 0);
  const dividasPagas = lancamentosPagamentoDoMes.reduce((a, l) => a + l.valor, 0);
  const contribFeitas = md.contributions.reduce((a, b) => a + (b.valorPosto || 0), 0);

    const cardFaturaEstimada = state.cartoes.reduce((acc, card) => {
    const { inicial } = cardInvoiceAtual(state, mes, card.id);
    return acc + inicial;
  }, 0);

  const saidaEstimadaTotal =
    essencialEstimado +
    naoEssEstimado +
    cardFaturaEstimada +
    dividasEstimado +
    contribEstimada -
    pagoNoProxMes;
  const saidaRealTotal = pagoAVista + faturaPaga + dividasPagas + contribFeitas;

  return {
    cats,
    entradaEstimada,
    entradaReal,
    essencialEstimado,
    naoEssEstimado,
    dividasEstimado,
    contribEstimada,
    cardFaturaEstimada,
    saidaEstimadaTotal,
    saidaRealTotal,
    saldoInicial: md.saldoInicial ?? null,
    saldoEstimado: entradaEstimada - saidaEstimadaTotal,
    saldoReal: entradaReal - saidaRealTotal,
    saldoFinalReal: (md.saldoInicial ?? 0) + (entradaReal - saidaRealTotal),
    realPorCategoria,
    pagoAVista,
    pagoNoCartao,
    pagoNoProxMes,
    faturaPaga,
    dividasPagas,
    contribFeitas,
  };
}

export function cardInvoiceAtual(
  state: FinanceState,
  mes: MonthKey,
  cardId: string,
): { inicial: number; novasCompras: number; total: number; pago: number; calculado: boolean } {
  const card = state.cartoes.find((c) => c.id === cardId);
  if (!card) return { inicial: 0, novasCompras: 0, total: 0, pago: 0, calculado: false };

  const idx = MONTHS.findIndex((m) => m.key === mes);
  let inicial: number;
  let calculado = false;

  if (idx > 0) {
    // Carry-over automático: o que sobrou sem pagar no mês anterior vira a
    // fatura inicial deste mês, sem precisar digitar nada. Só recorre ao
    // valor digitado manualmente quando o mês anterior não tem NENHUMA
    // fatura rastreada (ex.: antes de você começar a usar o app pra valer,
    // ou fatura pré-cadastrada de um ano futuro) — assim não some dado que
    // você já digitou de propósito pra bootstrapar o histórico.
    const mesAnterior = MONTHS[idx - 1].key;
    const anterior = cardInvoiceAtual(state, mesAnterior, cardId);
    if (anterior.total > 0) {
      inicial = Math.max(anterior.total - anterior.pago, 0);
      calculado = true;
    } else {
      inicial = card.faturaInicial[mes] || 0;
    }
  } else {
    // Janeiro: não tem mês anterior no ano corrente — sempre manual
    // (é o ponto de partida da dívida que já existia antes do app).
    inicial = card.faturaInicial[mes] || 0;
  }

  const novasCompras = state.meses[mes].transactions
    .filter((t) => t.cardId === cardId && !t.proxMes)
    .reduce((a, b) => a + b.valor, 0);
  const pago = state.meses[mes].invoices.find((i) => i.cardId === cardId)?.valorPago || 0;

  return { inicial, novasCompras, total: inicial + novasCompras, pago, calculado };
}

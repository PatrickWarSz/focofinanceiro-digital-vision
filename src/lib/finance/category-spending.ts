import { MONTHS, type FinanceState, type MonthKey } from "./types";
import { monthSummary } from "./summary";
import { periodoKey } from "./monthMap";

/** Distribution of actual cash outflow, using the same perimeter as monthSummary. */
export function categorySpending(state: FinanceState, months: readonly MonthKey[] = MONTHS.map(m => m.key)) {
  const totals = new Map<string, number>();
  const add = (name: string, amount: number) => {
    if (amount) totals.set(name, (totals.get(name) ?? 0) + amount);
  };
  for (const month of months) {
    const period = periodoKey(state.ano, month);
    const debtIds = new Set(state.snowball.flatMap(d => d.lancamentos
      .filter(l => l.tipo === "pagamento" && l.dataLancamento.slice(0, 7) === period)
      .map(l => l.transacaoId)));
    for (const transaction of state.meses[month].transactions) {
      if (transaction.tipo !== "saida" || transaction.cardId || debtIds.has(transaction.id)) continue;
      const category = state.categorias.find(c => c.id === transaction.categoriaId);
      const paymentName = /^(pix|débito|debito|crédito|credito|dinheiro)$/i;
      const name = !category || category.grupo === "pagamento" || paymentName.test(category.nome.trim())
        ? "A categorizar" : category.nome;
      add(name, transaction.valor);
    }
    const summary = monthSummary(state, month);
    add("Faturas pagas", summary.faturaPaga);
    add("Pagamentos de dívidas", summary.dividasPagas);
    add("Contribuições", summary.contribFeitas);
  }
  return Array.from(totals, ([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}
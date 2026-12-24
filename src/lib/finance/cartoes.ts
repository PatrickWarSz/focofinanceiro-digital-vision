import { MONTHS } from "./types";
import { cardInvoiceAtual } from "./summary";
import type { FinanceState, MonthKey } from "./types";

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Limite do cartão: a MESMA conta da tela de Cartões. "Usado" são as compras do mês
 * (não inclui fatura antiga em aberto, igual à tela); disponível nunca fica negativo.
 */
export function limiteDoCartao(state: FinanceState, mes: MonthKey, cardId: string) {
  const card = state.cartoes.find((c) => c.id === cardId);
  const total = card?.limite ?? 0;
  const usado = cardInvoiceAtual(state, mes, cardId).novasCompras;
  const temLimite = total > 0;
  return {
    limite_total: temLimite ? r2(total) : null,
    limite_usado: r2(usado),
    limite_disponivel: temLimite ? r2(Math.max(total - usado, 0)) : null,
    percentual_uso: temLimite ? Math.min(Math.round((usado / total) * 100), 100) : null,
  };
}

/**
 * Fatura do mês, com os MESMOS campos da tabela "Fatura dos cartões" da tela:
 *  - fatura_anterior = o que vinha de antes (digitado ou calculado do mês passado);
 *  - pago = o que foi pago NESTE mês (baixa a fatura anterior);
 *  - restante_anterior = fatura anterior - pago (nunca negativo);
 *  - compras_do_mes = compras novas no cartão.
 * `total_em_aberto` é o que ainda falta pagar somando as compras do mês (e é o que a conta
 * automática leva como "fatura anterior" para o mês seguinte).
 */
export function faturaDoCartao(state: FinanceState, mes: MonthKey, cardId: string) {
  const f = cardInvoiceAtual(state, mes, cardId);
  const inv = state.meses[mes].invoices.find((i) => i.cardId === cardId);
  return {
    fatura_anterior: r2(f.inicial),
    fatura_anterior_calculada: f.calculado,
    pago: r2(f.pago),
    restante_anterior: r2(Math.max(f.inicial - f.pago, 0)),
    pago_a_mais: f.pago > f.inicial ? r2(f.pago - f.inicial) : 0,
    compras_do_mes: r2(f.novasCompras),
    total_em_aberto: r2(Math.max(f.total - f.pago, 0)),
    pago_sem_registro_individual: r2(inv?.valorBase ?? (inv?.pagamentos ? 0 : f.pago)),
    pagamentos: (inv?.pagamentos ?? []).map((p) => ({ id: p.id, data: p.data, valor: r2(p.valor), origem: p.origem ?? "manual" })),
  };
}

export const mesAnterior = (mes: MonthKey): MonthKey | null => {
  const i = MONTHS.findIndex((m) => m.key === mes);
  return i > 0 ? MONTHS[i - 1].key : null;
};

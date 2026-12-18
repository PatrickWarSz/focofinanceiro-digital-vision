import { adjacentPeriod } from "./year";
import { periodoKey } from "./monthMap";
import type { MonthKey, Transaction } from "./types";

export interface GeneratedInstallment {
  id: string;
  year: number;
  month: MonthKey;
  transaction: Omit<Transaction, "id"> & { id: string };
  parcelaIndex: number;
  totalParcelas: number;
}

/**
 * Divide o valor total em N parcelas com arredondamento exato de centavos.
 * O centavo excedente é jogado na última parcela para fechar 100% da conta.
 */
export function calculateInstallmentValues(total: number, n: number): number[] {
  if (n <= 1) return [Number(total.toFixed(2))];
  const totalCents = Math.round(total * 100);
  const baseCents = Math.floor(totalCents / n);
  const remainder = totalCents - baseCents * n;

  const result: number[] = [];
  for (let i = 0; i < n; i++) {
    const cents = i === n - 1 ? baseCents + remainder : baseCents;
    result.push(Number((cents / 100).toFixed(2)));
  }
  return result;
}

/**
 * Gera todas as parcelas distribuídas pelos meses correspondentes.
 */
export function generateInstallments(params: {
  currentYear: number;
  currentMonth: MonthKey;
  baseTransaction: Omit<Transaction, "id">;
  totalParcelas: number;
  startNextMonth?: boolean;
}): GeneratedInstallment[] {
  const { currentYear, currentMonth, baseTransaction, totalParcelas, startNextMonth } = params;
  const count = Math.max(1, totalParcelas);
  const startOffset = startNextMonth ? 1 : 0;
  const values = calculateInstallmentValues(baseTransaction.valor, count);
  const cleanDesc = baseTransaction.descricao.replace(/\s*\(\d+\/\d+\)$/, "").trim();
  const groupId = crypto.randomUUID();

  const installments: GeneratedInstallment[] = [];

  for (let i = 0; i < count; i++) {
    const offset = startOffset + i;
    let period = { year: currentYear, month: currentMonth };
    for (let step = 0; step < offset; step++) {
      period = adjacentPeriod(period.year, period.month, 1);
    }
    const id = crypto.randomUUID();

    // Data correspondente no calendário
    let installmentDate = baseTransaction.data;
    if (installmentDate) {
      const [y, m, d] = installmentDate.split("-");
      if (y && m && d) {
        const dt = new Date(Number(y), Number(m) - 1, Number(d));
        dt.setMonth(dt.getMonth() + offset);
        const yyyy = dt.getFullYear();
        const mm = String(dt.getMonth() + 1).padStart(2, "0");
        const dd = String(dt.getDate()).padStart(2, "0");
        installmentDate = `${yyyy}-${mm}-${dd}`;
      }
    }

    const desc = count > 1 ? `${cleanDesc} (${i + 1}/${count})` : cleanDesc;

    installments.push({
      id,
      year: period.year,
      month: period.month,
      parcelaIndex: i + 1,
      totalParcelas: count,
      transaction: {
        ...baseTransaction,
        id,
        data: installmentDate ?? `${periodoKey(period.year, period.month)}-01`,
        descricao: desc,
        valor: values[i] ?? baseTransaction.valor,
        parcelas: count,
        proxMes: false,
        status: i === 0 && !startNextMonth ? "realizado" : "previsto",
        grupoParcelamentoId: groupId,
        parcelaAtual: i + 1,
        totalParcelas: count,
        valorTotalParcelamento: baseTransaction.valor,
      },
    });
  }

  return installments;
}

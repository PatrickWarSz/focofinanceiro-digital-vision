import { MONTHS, type MonthKey } from "./types";

const KEY_TO_NUM: Record<MonthKey, number> = MONTHS.reduce(
  (acc, m, idx) => ({ ...acc, [m.key]: idx + 1 }),
  {} as Record<MonthKey, number>,
);

const NUM_TO_KEY: Record<number, MonthKey> = MONTHS.reduce(
  (acc, m, idx) => ({ ...acc, [idx + 1]: m.key }),
  {} as Record<number, MonthKey>,
);

export function monthKeyToNumber(mes: MonthKey): number {
  return KEY_TO_NUM[mes];
}

export function numberToMonthKey(mes: number): MonthKey {
  return NUM_TO_KEY[mes];
}

/** "YYYY-MM" usado nos pagamentos da Bola de Neve / aplicadoEm de recorrências. */
export function periodoKey(ano: number, mes: MonthKey): string {
  return `${ano}-${String(monthKeyToNumber(mes)).padStart(2, "0")}`;
}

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

/**
 * Soma N meses a uma data ISO (yyyy-mm-dd) e "trava" o dia no último dia do
 * mês de destino quando ele não existe — ex.: 31/jan + 1 mês vira 28/fev
 * (ou 29 em ano bissexto), nunca "estoura" pra 3/mar.
 */
export function addMonthsClamped(dataISO: string, meses: number): string {
  const [ano, mes, dia] = dataISO.split("-").map(Number);
  const alvo = new Date(ano, mes - 1 + meses, 1);
  const ultimoDiaDoMesDestino = new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate();
  alvo.setDate(Math.min(dia, ultimoDiaDoMesDestino));
  const yyyy = alvo.getFullYear();
  const mm = String(alvo.getMonth() + 1).padStart(2, "0");
  const dd = String(alvo.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Quantos meses inteiros faltam entre hoje e uma data-alvo ISO (yyyy-mm-dd).
 * Conta em meses de calendário (não em "30 dias"), pra bater com a
 * granularidade mensal do resto do app. Nunca retorna negativo.
 */
export function mesesAteData(dataISO: string): number {
  const hoje = new Date();
  const [anoAlvo, mesAlvo, diaAlvo] = dataISO.split("-").map(Number);
  let meses = (anoAlvo - hoje.getFullYear()) * 12 + (mesAlvo - (hoje.getMonth() + 1));
  if (diaAlvo < hoje.getDate()) meses -= 1;
  return Math.max(0, meses);
}

/** Data de hoje em formato ISO (yyyy-mm-dd), sem hora. */
export function hojeISO(): string {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
}

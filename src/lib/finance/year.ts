import { MONTHS, type MonthKey } from "./types";

export function validFinanceYear(year: number): boolean {
  return Number.isInteger(year) && year >= 2000 && year <= 2100;
}

export function adjacentPeriod(year: number, month: MonthKey, direction: -1 | 1) {
  const index = MONTHS.findIndex((item) => item.key === month);
  const next = index + direction;
  return {
    year: year + (next < 0 ? -1 : next > 11 ? 1 : 0),
    month: MONTHS[(next + 12) % 12]?.key ?? month,
  };
}

export function periodStatus(year: number, month: MonthKey, today = new Date()) {
  const index = MONTHS.findIndex((item) => item.key === month);
  const difference = (year - today.getFullYear()) * 12 + index - today.getMonth();
  return difference === 0 ? "atual" : difference < 0 ? "passado" : "futuro";
}

export function dateForPeriod(year: number, month: MonthKey, today = new Date()): string {
  const index = MONTHS.findIndex((item) => item.key === month);
  const day = periodStatus(year, month, today) === "atual" ? today.getDate() : 1;
  return `${year}-${String(index + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
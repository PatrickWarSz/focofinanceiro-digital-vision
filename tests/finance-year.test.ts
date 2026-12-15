import { describe, expect, test } from "bun:test";
import { adjacentPeriod, dateForPeriod, periodStatus, validFinanceYear } from "../src/lib/finance/year";
import { periodoKey } from "../src/lib/finance/monthMap";

describe("controle de ano financeiro", () => {
  const december = new Date(2026, 11, 15);
  test("planejamento de janeiro de 2027 não pertence a 2026", () => {
    expect(periodoKey(2027, "JAN")).toBe("2027-01");
    expect(periodoKey(2026, "JAN")).toBe("2026-01");
  });
  test("dezembro avança para janeiro do ano seguinte", () => {
    expect(adjacentPeriod(2026, "DEZ", 1)).toEqual({ year: 2027, month: "JAN" });
  });
  test("janeiro volta para dezembro do ano anterior", () => {
    expect(adjacentPeriod(2027, "JAN", -1)).toEqual({ year: 2026, month: "DEZ" });
  });
  test("janeiro de 2027 é futuro em dezembro de 2026", () => {
    expect(periodStatus(2027, "JAN", december)).toBe("futuro");
  });
  test("novo lançamento usa a data do período aberto", () => {
    expect(dateForPeriod(2027, "JAN", december)).toBe("2027-01-01");
    expect(dateForPeriod(2026, "DEZ", december)).toBe("2026-12-15");
  });
  test("ano precisa ser inteiro e válido", () => {
    expect(validFinanceYear(2027)).toBe(true);
    expect(validFinanceYear(2027.5)).toBe(false);
    expect(validFinanceYear(NaN)).toBe(false);
  });
});
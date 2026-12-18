import { describe, expect, test } from "bun:test";
import { parseInitialBalance } from "../src/lib/finance/initial-balance";
import { formatBRL } from "../src/lib/finance/format";
import { monthSummary } from "../src/lib/finance/summary";
import { buildFinanceStateFromRows } from "../src/lib/finance/rows";
import { rowsDezembro } from "./agent-fixtures";

describe("saldo inicial com sinal", () => {
  test("aceita -159,48 sem transformar em zero ou null", () => {
    expect(parseInitialBalance("-159,48")).toBe(-159.48);
    expect(parseInitialBalance("159,48")).toBe(159.48);
    expect(parseInitialBalance("0,00")).toBe(0);
    expect(parseInitialBalance("-1.159,48")).toBe(-1159.48);
    expect(parseInitialBalance("inválido")).toBeNull();
    expect(parseInitialBalance("-")).toBeNull();
    expect(parseInitialBalance("")).toBeNull();
  });

  test("saldo atual reduz exatamente 159,48 sem alterar os demais cálculos", () => {
    const state = buildFinanceStateFromRows(2026, rowsDezembro());
    const before = monthSummary(state, "DEZ");
    state.meses.DEZ.saldoInicial = parseInitialBalance("-159,48");
    const after = monthSummary(state, "DEZ");
    expect(after.saldoFinalReal).toBeCloseTo(before.saldoFinalReal - 159.48, 2);
    expect(after.saldoInicial).toBe(-159.48);
    expect(after.saldoReal).toBe(before.saldoReal);
    expect(after.saldoEstimado).toBe(before.saldoEstimado);
    expect(after.saidaRealTotal).toBe(before.saidaRealTotal);
  });

  test("exibe claramente o sinal negativo", () => {
    expect(formatBRL(parseInitialBalance("-159,48")).replace(/\s/g, " ")).toBe("-R$ 159,48");
  });

  test("transporta saldo final negativo e preserva o valor na serialização", () => {
    const state = buildFinanceStateFromRows(2026, rowsDezembro());
    state.meses.OUT.saldoInicial = parseInitialBalance("-159,48");
    state.meses.NOV.saldoInicial = monthSummary(state, "OUT").saldoFinalReal;
    const reloaded = JSON.parse(JSON.stringify(state)) as typeof state;
    expect(reloaded.meses.NOV.saldoInicial).toBe(-159.48);
    expect(monthSummary(reloaded, "NOV").saldoFinalReal).toBe(-159.48);
  });
});
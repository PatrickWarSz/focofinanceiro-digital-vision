import { describe, expect, test } from "bun:test";
import { categorySpending } from "../src/lib/finance/category-spending";
import { buildFinanceStateFromRows } from "../src/lib/finance/rows";
import { monthSummary } from "../src/lib/finance/summary";
import { IDS, rowsDezembro } from "./agent-fixtures";

describe("distribuição das saídas reais", () => {
  test("forma de pagamento fica em A categorizar, incluindo R$ 543,76", () => {
    const state = buildFinanceStateFromRows(2026, rowsDezembro([{ id: "legacy", mes: 12, tipo: "saida", categoria_id: IDS.pix, valor: 543.76 }]));
    expect(categorySpending(state, ["DEZ"]).find(row => row.name === "A categorizar")?.value).toBe(543.76);
  });
  test("compras no cartão não duplicam faturas, e pagamentos de dívida aparecem uma vez", () => {
    const rows = rowsDezembro();
    rows.faturas.push({ card_id: IDS.cartao, mes: 12, valor_pago: 100 });
    rows.contribuicoes.push({ id: "c", mes: 12, categoria_id: IDS.aporte, nome: "Meta", estimado: 30, valor_posto: 30 });
    const state = buildFinanceStateFromRows(2026, rows);
    const data = categorySpending(state, ["DEZ"]);
    expect(data.reduce((sum, item) => sum + item.value, 0)).toBe(530);
    expect(monthSummary(state, "DEZ").saidaRealTotal).toBe(530);
    expect(data.find(row => row.name === "Pagamentos de dívidas")?.value).toBe(200);
  });
  test("nenhuma categoria some depois da oitava", () => {
    const rows = rowsDezembro(Array.from({ length: 10 }, (_, i) => ({ id: `t-extra-${i}`, mes: 12, tipo: "saida", categoria_id: `extra-${i}`, valor: 1 })));
    rows.categorias.push(...Array.from({ length: 10 }, (_, i) => ({ id: `extra-${i}`, nome: `Categoria ${i}`, grupo: "essencial" })));
    const state = buildFinanceStateFromRows(2026, rows);
    expect(categorySpending(state, ["DEZ"]).length).toBe(12);
    expect(categorySpending(state).reduce((sum, item) => sum + item.value, 0)).toBe(410);
  });
  test("o gráfico não modifica o resumo financeiro", () => {
    const state = buildFinanceStateFromRows(2026, rowsDezembro());
    const before = monthSummary(state, "DEZ");
    categorySpending(state);
    expect(monthSummary(state, "DEZ").saldoReal).toBe(before.saldoReal);
    expect(monthSummary(state, "DEZ").cardFaturaEstimada).toBe(100);
    expect(monthSummary(state, "DEZ").dividasEstimado).toBe(200);
  });
});
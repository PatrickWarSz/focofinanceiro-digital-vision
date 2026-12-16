import { describe, expect, test } from "bun:test";
import { calendarMonthRange, calendarTotals, commitmentBills, isCalendarOverdue, type Compromisso } from "../src/lib/finance/calendar";
import { generateInstallments } from "../src/lib/finance/installments";

const rows: Compromisso[] = [
  { id: "boleto", workspace_id: "minha-conta", tipo: "saida", nome: "Boleto", valor: "238.54", data: "2026-12-10", status: "previsto", observacao: "Vencimento combinado" },
  { id: "salario", workspace_id: "minha-conta", tipo: "entrada", nome: "Salário", valor: 3000, data: "2026-12-20", status: "previsto", observacao: null },
  { id: "pago", workspace_id: "minha-conta", tipo: "saida", nome: "Já pago", valor: 500, data: "2026-12-01", status: "pago", observacao: null },
  { id: "cancelado", workspace_id: "minha-conta", tipo: "entrada", nome: "Cancelado", valor: 900, data: "2026-12-15", status: "cancelado", observacao: null },
  { id: "outra-conta", workspace_id: "outra-conta", tipo: "saida", nome: "Privado", valor: 9999, data: "2026-12-10", status: "previsto", observacao: null },
  { id: "janeiro", workspace_id: "minha-conta", tipo: "saida", nome: "Janeiro", valor: 100, data: "2027-01-01", status: "previsto", observacao: null },
];
const bills = commitmentBills(rows, "minha-conta", 2026, 11);

describe("compromissos do calendário", () => {
  test("mostra apenas o workspace atual", () => {
    expect(bills.map((bill) => bill.sourceId)).toEqual(["boleto", "salario", "pago", "cancelado"]);
    expect(commitmentBills(rows, "outra-conta", 2026, 11).map((bill) => bill.sourceId)).toEqual(["outra-conta"]);
  });
  test("filtra o mês incluindo último dia e excluindo primeiro dia do seguinte", () => {
    const lastDay = { ...rows[0], id: "ultimo-dia", workspace_id: "minha-conta", tipo: "saida" as const, nome: "Último dia", valor: 10, data: "2026-12-31", status: "previsto" as const, observacao: null };
    expect(commitmentBills([...rows, lastDay], "minha-conta", 2026, 11).map((bill) => bill.sourceId)).toContain("ultimo-dia");
    expect(calendarMonthRange(2026, 11)).toEqual({ start: "2026-12-01", end: "2027-01-01" });
    expect(commitmentBills(rows, "minha-conta", 2027, 0).map((bill) => bill.sourceId)).toEqual(["janeiro"]);
  });
  test("posiciona no dia exato e mantém nome, valor, data, observação e status", () => {
    expect(bills[0]).toMatchObject({ nome: "Boleto", valor: 238.54, dia: 10, data: "2026-12-10", observacao: "Vencimento combinado", status: "previsto", tipo: "saida" });
    expect(bills[1]).toMatchObject({ nome: "Salário", valor: 3000, dia: 20, tipo: "entrada" });
  });
  test("destaca previsto com data passada inclusive em mês anterior", () => {
    const bill = bills[0];
    if (!bill) throw new Error("Boleto ausente");
    expect(isCalendarOverdue(bill, "2026-12", "2026-12-16")).toBe(true);
    expect(isCalendarOverdue(bill, "2026-12", "2027-01-01")).toBe(true);
    expect(isCalendarOverdue(bill, "2026-12", "2026-12-10")).toBe(false);
    expect(isCalendarOverdue(bill, "2026-12", "2026-12-09")).toBe(false);
  });
  test("pago e cancelado não somam em nenhum total nem ficam atrasados", () => {
    expect(calendarTotals(bills, "saida")).toEqual({ total: 238.54, pago: 0, restante: 238.54 });
    expect(calendarTotals(bills, "entrada")).toEqual({ total: 3000, pago: 0, restante: 3000 });
    for (const bill of bills.filter((item) => item.status !== "previsto")) {
      expect(isCalendarOverdue(bill, "2026-12", "2027-01-01")).toBe(false);
    }
  });
  test("totais separados preservam recorrência e dívida sem somar entrada na saída", () => {
    const all = [...bills,
      { id: "rec", source: "recorrencia" as const, sourceId: "rec", nome: "Aluguel", valor: 1000, dia: 5, pago: false },
      { id: "debt", source: "snowball" as const, sourceId: "debt", nome: "Dívida", valor: 200, dia: 10, pago: true },
    ];
    expect(calendarTotals(all, "saida")).toEqual({ total: 1438.54, pago: 200, restante: 1238.54 });
    expect(calendarTotals(all, "entrada")).toEqual({ total: 3000, pago: 0, restante: 3000 });
  });
});

test("parcelas atravessam vários meses usando o helper de períodos adjacentes", () => {
  const result = generateInstallments({ currentYear: 2026, currentMonth: "DEZ", totalParcelas: 3,
    baseTransaction: { tipo: "saida", categoriaId: "mercado", descricao: "Compra", valor: 300, formaPagamento: "Pix", data: "2026-12-10" } });
  expect(result.map((item) => [item.year, item.month])).toEqual([[2026, "DEZ"], [2027, "JAN"], [2027, "FEV"]]);
});
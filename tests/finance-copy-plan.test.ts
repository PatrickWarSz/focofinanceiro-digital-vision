import { describe, expect, test } from "bun:test";
import { buildCopiedPlan } from "../src/lib/finance/copyPlan";
import type { Category, MonthData } from "../src/lib/finance/types";

const categories: Category[] = [
  { id: "salario", nome: "Salário", grupo: "entrada" },
  { id: "aluguel", nome: "Aluguel", grupo: "essencial" },
  { id: "mercado", nome: "Mercado", grupo: "essencial" },
  { id: "lazer", nome: "Lazer", grupo: "nao_essencial" },
];

function month(overrides: Partial<MonthData> = {}): MonthData {
  return {
    entradas: [],
    essenciais: [],
    naoEssenciais: [],
    invoices: [],
    contributions: [],
    transactions: [],
    notas: "",
    ...overrides,
  };
}

describe("cópia das estimativas do mês anterior", () => {
  test("copia entradas, essenciais e não essenciais sem tocar nos valores reais", () => {
    const current = month({
      transactions: [
        {
          id: "real-1",
          data: "2027-01-03",
          tipo: "saida",
          categoriaId: "mercado",
          descricao: "Compra já lançada",
          valor: 125.9,
          formaPagamento: "Pix",
        },
      ],
      invoices: [{ cardId: "cartao-1", valorPago: 300 }],
      notas: "Não apagar esta anotação",
    });
    const previous = month({
      entradas: [{ categoriaId: "salario", estimado: 5000 }],
      essenciais: [
        { categoriaId: "aluguel", estimado: 1500 },
        { categoriaId: "mercado", estimado: 900 },
      ],
      naoEssenciais: [{ categoriaId: "lazer", estimado: 250 }],
    });

    const result = buildCopiedPlan(current, previous, categories);

    expect(result.copiedCount).toBe(4);
    expect(result.month.entradas).toEqual([{ categoriaId: "salario", estimado: 5000 }]);
    expect(result.month.essenciais).toEqual([
      { categoriaId: "aluguel", estimado: 1500 },
      { categoriaId: "mercado", estimado: 900 },
    ]);
    expect(result.month.naoEssenciais).toEqual([{ categoriaId: "lazer", estimado: 250 }]);
    expect(result.month.transactions).toBe(current.transactions);
    expect(result.month.invoices).toBe(current.invoices);
    expect(result.month.notas).toBe("Não apagar esta anotação");
  });

  test("zera no destino uma estimativa que não existe mais no plano de origem", () => {
    const current = month({
      essenciais: [{ categoriaId: "mercado", estimado: 1200 }],
    });
    const previous = month({
      essenciais: [{ categoriaId: "aluguel", estimado: 1500 }],
    });

    const result = buildCopiedPlan(current, previous, categories);

    expect(result.month.essenciais).toEqual([
      { categoriaId: "aluguel", estimado: 1500 },
      { categoriaId: "mercado", estimado: 0 },
    ]);
    expect(result.changes).toContainEqual({
      grupo: "essenciais",
      categoriaId: "mercado",
      estimado: 0,
    });
  });

  test("não copia estimativas de categorias que já foram removidas", () => {
    const current = month();
    const previous = month({
      essenciais: [
        { categoriaId: "aluguel", estimado: 1500 },
        { categoriaId: "categoria-apagada", estimado: 800 },
      ],
    });

    const result = buildCopiedPlan(current, previous, categories);

    expect(result.copiedCount).toBe(1);
      expect(result.month.essenciais).toEqual([
      { categoriaId: "aluguel", estimado: 1500 },
      { categoriaId: "mercado", estimado: 0 },
    ]);
    expect(result.changes.some((change) => change.categoriaId === "categoria-apagada")).toBe(false);
  });
});

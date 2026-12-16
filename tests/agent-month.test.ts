import { describe, expect, test } from "bun:test";
import { buildFinanceStateFromRows } from "../src/lib/finance/rows";
import { monthSummary } from "../src/lib/finance/summary";
import { mesCompleto } from "../src/lib/agent/month";
import { IDS, rowsDezembro } from "./agent-fixtures";

const state = buildFinanceStateFromRows(2026, rowsDezembro());

describe("cálculo do mês (mesmo da tela)", () => {
  const s = monthSummary(state, "DEZ");

  test("entradas e saídas reais", () => {
    expect(s.entradaReal).toBe(3000);
    expect(s.pagoAVista).toBe(200); // mercado 120 + 80; o cartão e a dívida ficam de fora
    expect(s.pagoNoCartao).toBe(50);
  });

  test("pagamento de dívida entra uma única vez (pelo razão)", () => {
    expect(s.dividasPagas).toBe(200);
    expect(s.saidaRealTotal).toBe(200 + 200); // à vista + dívidas
    expect(s.saldoReal).toBe(2600);
  });

  test("estimado soma essenciais, não essenciais, fatura e dívidas", () => {
    expect(s.cardFaturaEstimada).toBe(100); // apenas fatura anterior a liquidar (compras já entram nas categorias)
    expect(s.dividasEstimado).toBe(200);
    expect(s.saidaEstimadaTotal).toBe(1600 + 300 + 100 + 200);
    expect(s.saldoEstimado).toBe(800);

  });
});

describe("resposta de /mes", () => {
  const out = mesCompleto(state, "DEZ") as Record<string, any>;

  test("estimado, real e falta por categoria", () => {
    const mercado = out.essenciais.categorias.find((c: any) => c.categoria_id === IDS.mercado);
    expect(mercado).toMatchObject({ nome: "Mercado", estimado: 600, real: 200, falta: 400 });
    const lazer = out.nao_essenciais.categorias.find((c: any) => c.categoria_id === IDS.lazer);
    expect(lazer).toMatchObject({ estimado: 300, real: 50, falta: 250 });
    expect(out.entradas.total).toEqual({ estimado: 3000, real: 3000, falta: 0 });
  });

  test("categoria sem estimado mas com movimento aparece (regra da tela)", () => {
    const parcelas = out.essenciais.categorias.find((c: any) => c.categoria_id === IDS.parcelasDividas);
    expect(parcelas).toMatchObject({ estimado: 0, real: 200, falta: -200 });
  });

  test("categorias sem estimado e sem movimento ficam de fora", () => {
    expect(out.nao_essenciais.categorias.length).toBe(1);
  });

  test("cartões, dívidas e lançamentos", () => {
    expect(out.fatura_cartoes[0]).toMatchObject({ nome: "Cartão Teste", fatura_anterior: 100, compras_do_mes: 50, total: 150, restante: 150 });
    expect(out.dividas_a_pagar[0]).toMatchObject({ nome: "Dívida teste", saldo_atual: 800, parcela_estimada: 200, pago_no_mes: 200 });
    expect(out.lancamentos.length).toBe(5);
    expect(out.lancamentos[0].data >= out.lancamentos[4].data).toBe(true);
    expect(out.observacoes).toBe("Mês de teste");
  });

  test("outro mês do mesmo ano vem vazio, sem quebrar", () => {
    const jan = mesCompleto(state, "JAN") as Record<string, any>;
    expect(jan.resumo.entrada_real).toBe(0);
    expect(jan.lancamentos).toEqual([]);
  });
});

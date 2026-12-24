import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { LedgerHero } from "../src/components/finance/LedgerHero";
import { destaqueDoMes } from "../src/lib/finance/destaque";
import { buildFinanceStateFromRows } from "../src/lib/finance/rows";
import { monthSummary } from "../src/lib/finance/summary";
import { rowsDezembro } from "./agent-fixtures";

const ler = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// Números reais da conferência de 20/12: fluxo R$ 3.067,59, saldo inicial -R$ 159,48, caixa R$ 2.908,11.
const dez = { saldoInicial: -159.48, saldoReal: 3067.59, saldoFinalReal: 2908.11, saldoEstimado: 2805.94 };

describe("destaque do mês: o número grande é o caixa", () => {
  test("com saldo inicial informado: destaque = saldo em caixa; entradas − saídas vira 'fluxo do mês'", () => {
    const d = destaqueDoMes(dez);
    expect(d.modo).toBe("caixa");
    expect(d.rotulo).toBe("Saldo em caixa");
    expect(d.valor).toBe(2908.11);
    expect(d.fluxo.rotulo).toContain("Fluxo do mês");
    expect(d.fluxo.valor).toBe(3067.59);
    expect(d.aviso).toBeNull();
  });
  test("o estimado e o percentual continuam comparando fluxo com fluxo estimado (mesma conta de antes)", () => {
    const d = destaqueDoMes(dez);
    expect(d.fluxo.estimado).toBe(2805.94);
    expect(d.fluxo.percentualDoEstimado).toBe(Math.round((3067.59 / 2805.94) * 100)); // 109
    expect(d.fluxo.percentualDoEstimado).toBe(109);
  });
  test("sem saldo inicial: diz que é fluxo e que falta informar, em vez de fingir que é o saldo", () => {
    for (const sem of [null, undefined]) {
      const d = destaqueDoMes({ ...dez, saldoInicial: sem });
      expect(d.modo).toBe("fluxo");
      expect(d.rotulo).toBe("Fluxo do mês");
      expect(d.valor).toBe(3067.59);
      expect(d.aviso).toContain("não informou o saldo inicial");
      expect(d.aviso).toContain("não o saldo da sua conta");
    }
  });
  test("saldo inicial ZERO informado é caixa (zero é um valor, não 'não informado')", () => {
    expect(destaqueDoMes({ ...dez, saldoInicial: 0, saldoFinalReal: 3067.59 }).modo).toBe("caixa");
  });
  test("estimado zero não divide por zero", () => {
    expect(destaqueDoMes({ ...dez, saldoEstimado: 0 }).fluxo.percentualDoEstimado).toBeNull();
  });
  test("nenhum cálculo mudou: o caixa do destaque é exatamente o saldoFinalReal do resumo", () => {
    const rows: any = rowsDezembro();
    rows.notas = [{ mes: 12, notas: "", saldo_inicial: -159.48 }];
    const s = monthSummary(buildFinanceStateFromRows(2026, rows), "DEZ");
    const d = destaqueDoMes({ saldoInicial: s.saldoInicial, saldoReal: s.saldoReal, saldoFinalReal: s.saldoFinalReal, saldoEstimado: s.saldoEstimado });
    expect(d.valor).toBeCloseTo(-159.48 + s.saldoReal, 2);
    expect(d.fluxo.valor).toBe(s.saldoReal);
  });
});

describe("LedgerHero na tela", () => {
  const props = { label: "Dezembro", entradaEstimada: 5000, entradaReal: 5874.18, saidaEstimada: 2194.06, saidaReal: 2806.59, saldoEstimado: 2805.94, saldoReal: 3067.59 };
  test("com saldo inicial: título 'Saldo em caixa', valor do caixa e a linha 'Fluxo do mês'", () => {
    const h = renderToStaticMarkup(<LedgerHero {...props} saldoInicial={-159.48} saldoFinalReal={2908.11} />);
    expect(h).toContain("Saldo em caixa");
    expect(h).toContain("2.908,11");
    expect(h).toContain("Fluxo do mês (entradas − saídas)");
    expect(h).toContain("3.067,59");
    expect(h).toContain("109% do estimado");
    expect(h).not.toContain("não informou o saldo inicial");
    // o fluxo NÃO é mais chamado de "Saldo"
    expect(h).not.toMatch(/Saldo · Dezembro/);
    expect(h.indexOf("2.908,11")).toBeLessThan(h.indexOf("Fluxo do mês"));
  });
  test("sem saldo inicial: título 'Fluxo do mês', aviso claro e nenhum 'saldo em caixa' inventado", () => {
    const h = renderToStaticMarkup(<LedgerHero {...props} saldoInicial={null} saldoFinalReal={3067.59} />);
    expect(h).toContain("Fluxo do mês · Dezembro");
    expect(h).toContain("não informou o saldo inicial");
    expect(h).not.toContain("Saldo em caixa");
    expect(h).toContain("3.067,59");
  });
  test("saldo negativo continua em vermelho (número do destaque)", () => {
    const h = renderToStaticMarkup(<LedgerHero {...props} saldoInicial={-5000} saldoFinalReal={-1932.41} />);
    expect(h).toContain("text-destructive");
    expect(h).toContain("1.932,41");
  });
});

describe("rótulos de saldo na tela do mês", () => {
  const mes = ler("src/routes/mes.$mes.tsx");
  test("a ponte usa o mesmo nome do destaque e o cartão não finge que 'não informado' é zero", () => {
    expect(mes).toContain("(saldo em caixa)");
    expect(mes).not.toContain("(saldo final em caixa)");
    expect(mes).not.toContain("Não informado (R$ 0,00)");
    expect(mes).toContain('id="saldo-inicial"');
    expect(mes).toContain("saldoInicial={s.saldoInicial}");
    expect(mes).toContain("saldoFinalReal={s.saldoFinalReal}");
  });
  test("o Painel de Decisão não foi tocado por este pacote", () => {
    expect(ler("src/routes/painel-decisao.tsx")).toContain("const sobra = summary.saldoReal;");
  });
});

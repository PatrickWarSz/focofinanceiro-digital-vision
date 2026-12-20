import { describe, expect, test } from "bun:test";
import { monthSummary } from "../src/lib/finance/summary";
import { buildFinanceStateFromRows } from "../src/lib/finance/rows";
import {
  contasUsadas,
  transferenciasDoMes,
  validarTransferencia,
  viaAssistente,
} from "../src/lib/finance/transferencias";
import type { Transferencia } from "../src/lib/finance/types";
import { rowsDezembro } from "./agent-fixtures";

const base = { valorTexto: "46,54", contaOrigem: "Conta digital", contaDestino: "Conta corrente", data: "2026-12-16" };
const T = (o: Partial<Transferencia> = {}): Transferencia => ({
  id: "t1", data: "2026-12-16", valor: 46.54, contaOrigem: "Conta digital", contaDestino: "Conta corrente", origem: "manual", ...o,
});

describe("formulário de transferência", () => {
  test("dados válidos viram a transferência com valor em número e contas limpas", () => {
    const r = validarTransferencia({ ...base, contaOrigem: "  Conta   digital ", descricao: " saque " });
    expect(r).toEqual({ ok: true, dados: { data: "2026-12-16", valor: 46.54, contaOrigem: "Conta digital", contaDestino: "Conta corrente", descricao: "saque" } });
  });
  test("valor: aceita 1.234,50; recusa texto, zero e negativo, com frase em português", () => {
    expect((validarTransferencia({ ...base, valorTexto: "1.234,50" }) as any).dados.valor).toBe(1234.5);
    for (const ruim of ["abc", "0", "0,00", "", "12,345"]) {
      const r: any = validarTransferencia({ ...base, valorTexto: ruim });
      expect(r.ok).toBe(false);
      expect(r.erros.valor).toBeTruthy();
      expect(r.erros.valor).not.toMatch(/undefined|NaN/);
    }
  });
  test("contas iguais (sem acento nem caixa) são recusadas; contas vazias também", () => {
    const igual: any = validarTransferencia({ ...base, contaOrigem: "Itaú", contaDestino: " ITAU " });
    expect(igual.erros.contaDestino).toContain("mesma conta");
    const vazia: any = validarTransferencia({ ...base, contaOrigem: " ", contaDestino: "" });
    expect(Object.keys(vazia.erros).sort()).toEqual(["contaDestino", "contaOrigem"]);
  });
  test("data inexistente e descrição longa são recusadas", () => {
    expect((validarTransferencia({ ...base, data: "2026-02-31" }) as any).erros.data).toBeTruthy();
    expect((validarTransferencia({ ...base, descricao: "x".repeat(161) }) as any).erros.descricao).toBeTruthy();
  });
});

describe("lista do mês", () => {
  test("filtra pelo mês e ordena da mais recente para a mais antiga", () => {
    const estado = { ano: 2026, transferencias: [T({ id: "a", data: "2026-12-02" }), T({ id: "b", data: "2026-12-20" }), T({ id: "c", data: "2026-11-30" })] };
    expect(transferenciasDoMes(estado, "DEZ").map((t) => t.id)).toEqual(["b", "a"]);
    expect(transferenciasDoMes({ ano: 2026 }, "DEZ")).toEqual([]);
  });
  test("contas já usadas são sugeridas sem repetir (sem acento nem caixa)", () => {
    const lista = contasUsadas([T(), T({ id: "2", contaOrigem: "conta DIGITAL", contaDestino: "Poupança" })]);
    expect(lista[0]).toBe("Conta digital");
    expect(lista).toHaveLength(3);
    expect(contasUsadas(undefined)).toEqual([]);
  });
  test("selo 'via assistente' só para o que veio do assistente", () => {
    expect(viaAssistente("agente")).toBe(true);
    for (const o of ["manual", undefined, null, ""]) expect(viaAssistente(o as any)).toBe(false);
  });
});

describe("transferência é neutra: nenhum total do mês muda", () => {
  test("entradas, saídas, saldo e planejamento idênticos com e sem transferências (R$ 46,54 e R$ 2.500,00)", () => {
    const sem = buildFinanceStateFromRows(2026, rowsDezembro());
    const com = { ...sem, transferencias: [T(), T({ id: "t2", valor: 2500, data: "2026-12-10" })] };
    const fotografia = (s: typeof sem) => {
      const resumo: any = monthSummary(s, "DEZ");
      return {
        numeros: JSON.parse(JSON.stringify(resumo)), // todos os totais (a função realPorCategoria sai do JSON)
        porCategoria: s.categorias.map((c) => [c.id, resumo.realPorCategoria(c.id)]), // e o real de cada categoria (donut)
      };
    };
    expect(fotografia(com)).toEqual(fotografia(sem));
    expect(com.meses.DEZ.transactions).toEqual(sem.meses.DEZ.transactions);
  });
});

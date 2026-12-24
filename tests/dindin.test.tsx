import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { estadoDoDindin } from "../src/lib/finance/assistente";

const agora = new Date("2026-12-24T15:00:00Z");
const a = (operacao: string, min = 1, status: "ok" | "erro" = "ok") => ({
  id: min, operacao, status, codigo: null, chaveNome: null,
  criadoEm: new Date(agora.getTime() - min * 60000).toISOString(),
});
const e = (l: ReturnType<typeof a>[], metaBatida = false, conectado = true) =>
  estadoDoDindin(l, { conectado, metaBatida, agora });

describe("estado do Dindin", () => {
  test("dorme sem conexão, sem ação ou com ação antiga", () => {
    expect(e([a("criar_lancamento")], false, false)).toBe("dormindo");
    expect(e([])).toBe("dormindo");
    expect(e([a("criar_lancamento", 11)])).toBe("dormindo");
  });
  test("segue a ação mais recente que deu certo", () => {
    expect(e([a("snapshot", 5), a("criar_lancamento", 1)])).toBe("lancando");
    expect(e([a("snapshot")])).toBe("conferindo");
    expect(e([a("editar_cartao")])).toBe("trabalhando");
    expect(e([a("criar_lancamento", 1, "erro"), a("snapshot", 2)])).toBe("conferindo");
  });
  test("só comemora aporte quando há meta batida", () => {
    expect(e([a("contribuir_meta")], true)).toBe("comemorando");
    expect(e([a("contribuir_meta")])).toBe("lancando");
  });
  test("todas as imagens existem", () => {
    for (const n of ["trabalhando", "lancando", "conferindo", "dormindo", "comemorando"])
      expect(existsSync(`public/dindin/${n}.webp`)).toBe(true);
  });
});

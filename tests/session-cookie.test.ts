import { describe, expect, test } from "bun:test";
import {
  COMPARTILHADO_MAX_AGE_SEGUNDOS,
  FLAG_COOKIE_MIGRADO,
  SESSAO_MAX_AGE_SEGUNDOS,
  migrarCookieSessaoLegado,
  montarCookieEscrita,
  montarCookieRemocao,
} from "@/lib/session-cookie";

const PROD = { hostname: "financeiro.vexodev.com.br", protocol: "https:" };
const LOCAL = { hostname: "localhost", protocol: "http:" };

describe("cookie de sessão do app", () => {
  test("é só deste site: sem atributo Domain (não vale para outros *.vexodev.com.br)", () => {
    const c = montarCookieEscrita("sb-x-financeiro-auth-token", "abc", {}, PROD);
    expect(c).not.toMatch(/domain=/i);
    expect(c).toContain("path=/");
  });
  test("validade de 30 dias (antes era 1 ano)", () => {
    expect(SESSAO_MAX_AGE_SEGUNDOS).toBe(30 * 24 * 60 * 60);
    expect(montarCookieEscrita("k", "v", {}, PROD)).toContain(`max-age=${SESSAO_MAX_AGE_SEGUNDOS}`);
    expect(montarCookieEscrita("k", "v", {}, PROD)).not.toContain("max-age=31536000");
  });
  test("Secure em https, SameSite=Lax sempre, sem Secure em localhost", () => {
    expect(montarCookieEscrita("k", "v", {}, PROD)).toMatch(/SameSite=Lax; secure$/);
    const l = montarCookieEscrita("k", "v", {}, LOCAL);
    expect(l).toContain("SameSite=Lax");
    expect(l).not.toContain("secure");
  });
  test("valor é codificado (nada de ; ou espaço vazando para os atributos)", () => {
    const c = montarCookieEscrita("k", 'a; domain=.evil.com "x"', {}, PROD);
    expect(c.startsWith("k=a%3B%20domain%3D.evil.com%20%22x%22;")).toBe(true);
  });
});

describe("cookie compartilhado do login central", () => {
  test("continua no domínio dos apps Vexo, como o hub define", () => {
    const c = montarCookieEscrita("sb-x-auth-token", "v", { escopo: "compartilhado" }, PROD);
    expect(c).toContain("domain=.vexodev.com.br;");
    expect(c).toContain(`max-age=${COMPARTILHADO_MAX_AGE_SEGUNDOS}`);
  });
  test("fora do domínio da Vexo (localhost, outro host) não leva Domain", () => {
    expect(montarCookieEscrita("k", "v", { escopo: "compartilhado" }, LOCAL)).not.toMatch(/domain=/);
    expect(montarCookieEscrita("k", "v", { escopo: "compartilhado" }, { hostname: "exemplo.com", protocol: "https:" })).not.toMatch(/domain=/);
  });
  test("remoção respeita o escopo", () => {
    expect(montarCookieRemocao("k", "compartilhado", PROD)).toContain("domain=.vexodev.com.br;");
    expect(montarCookieRemocao("k", "app", PROD)).not.toMatch(/domain=/);
    expect(montarCookieRemocao("k", "app", PROD)).toContain("expires=Thu, 01 Jan 1970");
  });
});

describe("migração do cookie antigo", () => {
  function ambiente(valores: Record<string, string>, flag: Record<string, string> = {}) {
    const escritos: string[] = [];
    return {
      escritos,
      flag,
      args: {
        chaves: ["sb-x-financeiro-auth-token", "sb-x-financeiro-auth-token-code-verifier"],
        amb: PROD,
        cookies: { ler: (k: string) => valores[k] ?? null, escrever: (c: string) => void escritos.push(c) },
        flag: { getItem: (k: string) => flag[k] ?? null, setItem: (k: string, v: string) => void (flag[k] = v) },
      },
    };
  }

  test("copia a sessão para o cookie só deste site e expira o de domínio inteiro, sem derrubar ninguém", () => {
    const a = ambiente({ "sb-x-financeiro-auth-token": '{"s":1}' });
    expect(migrarCookieSessaoLegado(a.args)).toBe(true);
    expect(a.escritos).toHaveLength(2);
    expect(a.escritos[0]).toContain("sb-x-financeiro-auth-token=");
    expect(a.escritos[0]).not.toMatch(/domain=/);
    expect(decodeURIComponent(a.escritos[0])).toContain('{"s":1}');
    expect(a.escritos[1]).toContain("domain=.vexodev.com.br;");
    expect(a.escritos[1]).toContain("expires=Thu, 01 Jan 1970");
  });
  test("roda uma vez só por aparelho", () => {
    const a = ambiente({ "sb-x-financeiro-auth-token": "v" });
    expect(migrarCookieSessaoLegado(a.args)).toBe(true);
    expect(a.flag[FLAG_COOKIE_MIGRADO]).toBe("1");
    a.escritos.length = 0;
    expect(migrarCookieSessaoLegado(a.args)).toBe(false);
    expect(a.escritos).toHaveLength(0);
  });
  test("sem sessão guardada: não escreve nada", () => {
    const a = ambiente({});
    expect(migrarCookieSessaoLegado(a.args)).toBe(false);
    expect(a.escritos).toHaveLength(0);
  });
  test("localStorage indisponível não quebra", () => {
    const a = ambiente({ "sb-x-financeiro-auth-token": "v" });
    a.args.flag = { getItem: () => { throw new Error("bloqueado"); }, setItem: () => { throw new Error("bloqueado"); } };
    expect(() => migrarCookieSessaoLegado(a.args)).not.toThrow();
  });
});

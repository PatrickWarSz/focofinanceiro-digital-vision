import { beforeEach, describe, expect, test } from "bun:test";
import { AgentError } from "../src/lib/agent/core";
import { checkRate, extractKey, readJsonBody, resetRateLimits, runAgent } from "../src/lib/agent/http";

const req = (headers: Record<string, string> = {}, body?: string) =>
  new Request("https://x.test/api/agent/me", { method: body ? "POST" : "GET", headers, body });

beforeEach(() => resetRateLimits());

describe("chave de API", () => {
  test("aceita Bearer (qualquer caixa) e X-API-Key", () => {
    expect(extractKey(req({ authorization: "Bearer ffk_abc" }))).toBe("ffk_abc");
    expect(extractKey(req({ authorization: "bearer ffk_abc" }))).toBe("ffk_abc");
    expect(extractKey(req({ "x-api-key": "ffk_abc" }))).toBe("ffk_abc");
    expect(extractKey(req())).toBeNull();
    expect(extractKey(req({ authorization: "Bearer " }))).toBeNull();
  });
});

describe("runAgent", () => {
  test("sem chave → 401 com www-authenticate e request_id", async () => {
    const r = await runAgent(req(), async () => ({ status: 200, body: {} }));
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toContain("Bearer");
    const j: any = await r.json();
    expect(j).toMatchObject({ ok: false, codigo: "chave_ausente" });
    expect(j.request_id).toBe(r.headers.get("x-request-id"));
  });

  test("sucesso: ok=true, sem cache", async () => {
    const r = await runAgent(req({ authorization: "Bearer ffk_abcdefghijkl" }), async (k) => ({ status: 201, body: { k } }));
    expect(r.status).toBe(201);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toMatchObject({ ok: true, k: "ffk_abcdefghijkl" });
  });

  test("AgentError vira JSON padronizado com os detalhes", async () => {
    const r = await runAgent(req({ authorization: "Bearer ffk_abcdefghijkl" }), async () => {
      throw new AgentError(422, "categoria_ambigua", "msg", { candidatas: [1] });
    });
    expect(r.status).toBe(422);
    expect(await r.json()).toMatchObject({ ok: false, codigo: "categoria_ambigua", candidatas: [1] });
  });

  test("erro inesperado → 500 genérico, sem vazar a mensagem", async () => {
    const r = await runAgent(req({ authorization: "Bearer ffk_abcdefghijkl" }), async () => {
      throw new Error("senha do banco: 123");
    });
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain("senha");
  });

  test("limite de requisições → 429 com retry-after", async () => {
    const h = { authorization: "Bearer ffk_abcdefghijkl", "x-forwarded-for": "1.2.3.4" };
    let ultimo!: Response;
    for (let i = 0; i < 61; i++) ultimo = await runAgent(req(h), async () => ({ status: 200, body: {} }));
    expect(ultimo.status).toBe(429);
    expect(Number(ultimo.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("limite de taxa e corpo", () => {
  test("janela reinicia depois do tempo", () => {
    for (let i = 0; i < 3; i++) expect(checkRate("a", 3, 1000, 0).ok).toBe(true);
    expect(checkRate("a", 3, 1000, 10).ok).toBe(false);
    expect(checkRate("a", 3, 1000, 1500).ok).toBe(true);
  });
  test("corpo grande demais, vazio e JSON quebrado", async () => {
    await expect(readJsonBody(req({}, "x".repeat(17000)))).rejects.toMatchObject({ status: 413 });
    await expect(readJsonBody(req({}, "  "))).rejects.toMatchObject({ status: 400 });
    await expect(readJsonBody(req({}, "{oops"))).rejects.toMatchObject({ codigo: "json_invalido" });
    expect(await readJsonBody(req({}, '{"a":1}'))).toEqual({ a: 1 });
  });
});

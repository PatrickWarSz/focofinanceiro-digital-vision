import { describe, expect, test } from "bun:test";
import type { AgentDeps, RpcResult } from "../src/lib/agent/core";
import { agentMes } from "../src/lib/agent/core";
import { agentAjustarPlanejamento, agentAjustarSaldoInicial, agentPlanejamento, agentSaldoInicial } from "../src/lib/agent/saldo";
import { tratarMensagemMcp } from "../src/lib/agent/mcp";
import { buildFinanceStateFromRows } from "../src/lib/finance/rows";
import { monthSummary } from "../src/lib/finance/summary";
import { rowsDezembro } from "./agent-fixtures";

const ok = (data: unknown): RpcResult => ({ data, error: null });
const erroPg = (code: string, message: string): RpcResult => ({ data: null, error: { code, message } });
type Handler = (args: Record<string, any>) => RpcResult;

function fake(handlers: Record<string, Handler>) {
  const calls: { fn: string; args: Record<string, any> }[] = [];
  const deps: AgentDeps = {
    hoje: () => "2026-12-20",
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      const h = handlers[fn];
      if (!h) throw new Error(`rpc inesperada: ${fn}`);
      return h(args);
    },
  };
  return { deps, calls };
}
const escritas = (calls: { fn: string }[]) => calls.filter((c) => c.fn.startsWith("finan_agent_ajustar"));

/** Banco falso com estado: o snapshot reflete o que as funções de ajuste gravaram. */
function banco(saldoInicial: number | null | undefined) {
  const rows: any = rowsDezembro();
  rows.notas = saldoInicial === undefined ? [] : [{ mes: 12, notas: "anotação", saldo_inicial: saldoInicial }];
  const handlers: Record<string, Handler> = {
    finan_agent_snapshot: () => ok(JSON.parse(JSON.stringify(rows))),
    finan_agent_transferencias: () => ok([]),
    finan_agent_referencias: () => ok({ categorias: rows.categorias.map(({ id, nome, grupo }: any) => ({ id, nome, grupo })), cartoes: [] }),
    finan_agent_ajustar_saldo_inicial: (a) => {
      const v = a.p_dados.valor;
      const antes = rows.notas.find((n: any) => n.mes === a.p_dados.mes);
      const anterior = antes?.saldo_inicial ?? null;
      if (antes) antes.saldo_inicial = v;
      else rows.notas.push({ mes: a.p_dados.mes, notas: null, saldo_inicial: v });
      return ok({ ok: true, ano: a.p_dados.ano, mes: a.p_dados.mes, saldo_inicial: v, anterior, informado: v !== null, alterado: anterior !== v });
    },
    finan_agent_ajustar_planejamento: (a) => {
      const itens = a.p_dados.itens.map((it: any) => {
        const cat = rows.categorias.find((c: any) => c.id === it.categoria_id);
        const grupo = cat.grupo === "entrada" ? "entradas" : cat.grupo === "essencial" ? "essenciais" : "naoEssenciais";
        const e = rows.estimativas.find((x: any) => x.mes === a.p_dados.mes && x.categoria_id === it.categoria_id);
        const anterior = e ? Number(e.estimado) : 0;
        if (e) e.estimado = it.estimado;
        else rows.estimativas.push({ mes: a.p_dados.mes, grupo, categoria_id: it.categoria_id, estimado: it.estimado });
        return { categoria_id: it.categoria_id, nome: cat.nome, grupo: cat.grupo, anterior, estimado: it.estimado };
      });
      return ok({ ok: true, ano: a.p_dados.ano, mes: a.p_dados.mes, itens });
    },
  };
  return { rows, ...fake(handlers) };
}

describe("resumo do mês traz saldo inicial e saldo final em caixa", () => {
  test("informado (negativo): o saldo final soma o saldo inicial ao fluxo do mês, igual à tela", () => {
    const rows: any = rowsDezembro();
    rows.notas = [{ mes: 12, notas: "", saldo_inicial: -159.48 }];
    const state = buildFinanceStateFromRows(2026, rows);
    const s = monthSummary(state, "DEZ");
    expect(state.meses.DEZ.saldoInicial).toBe(-159.48);
    expect(s.saldoFinalReal).toBeCloseTo(-159.48 + s.saldoReal, 2);
  });
  test("não informado continua nulo (nunca vira zero) e o fluxo do mês não muda", () => {
    const state = buildFinanceStateFromRows(2026, rowsDezembro());
    expect(state.meses.DEZ.saldoInicial ?? null).toBeNull();
    const rows: any = rowsDezembro();
    rows.notas = [{ mes: 12, notas: "só texto", saldo_inicial: null }];
    expect(buildFinanceStateFromRows(2026, rows).meses.DEZ.saldoInicial).toBeNull();
  });
  test("GET /mes: resumo com saldo_inicial, informado e saldo_final_real; os outros números não mudam", async () => {
    const sem = banco(undefined);
    const com = banco(-159.48);
    const a: any = (await agentMes(sem.deps, "k", "2026-12")).body;
    const b: any = (await agentMes(com.deps, "k", "2026-12")).body;
    expect(a.resumo).toMatchObject({ saldo_inicial: null, saldo_inicial_informado: false });
    expect(a.resumo.saldo_final_real).toBe(a.resumo.saldo_real);
    expect(b.resumo).toMatchObject({ saldo_inicial: -159.48, saldo_inicial_informado: true });
    expect(b.resumo.saldo_final_real).toBeCloseTo(-159.48 + b.resumo.saldo_real, 2);
    const { saldo_inicial: _a, saldo_inicial_informado: _b, saldo_final_real: _c, ...restoA } = a.resumo;
    const { saldo_inicial: _d, saldo_inicial_informado: _e, saldo_final_real: _f, ...restoB } = b.resumo;
    expect(restoB).toEqual(restoA);
  });
});

describe("saldo inicial pela integração", () => {
  test("consultar: não informado diz isso e orienta a não inventar", async () => {
    const r: any = (await agentSaldoInicial(banco(undefined).deps, "k", "2026-12")).body;
    expect(r).toMatchObject({ periodo: "2026-12", informado: false, saldo_inicial: null });
    expect(r.nota).toContain("nunca invente");
  });
  test("consultar: informado mostra o valor e a fórmula do saldo final", async () => {
    const r: any = (await agentSaldoInicial(banco(-159.48).deps, "k", "2026-12")).body;
    expect(r).toMatchObject({ informado: true, saldo_inicial: -159.48 });
    expect(r.nota).toContain("Saldo final em caixa = saldo inicial");
    expect(r.saldo_final_real).toBeCloseTo(-159.48 + r.saldo_real_mes, 2);
  });
  test("ajustar para NEGATIVO: grava, e o saldo final recalculado vem na resposta", async () => {
    const b = banco(undefined);
    const antes: any = (await agentSaldoInicial(b.deps, "k", "2026-12")).body;
    const r = await agentAjustarSaldoInicial(b.deps, "k", "2026-12", { valor: -159.48 });
    const corpo: any = r.body;
    expect(r.status).toBe(200);
    expect(escritas(b.calls)[0].args.p_dados).toEqual({ ano: 2026, mes: 12, valor: -159.48 });
    expect(corpo).toMatchObject({ ajustado: true, alterado: true, anterior: null, informado: true, saldo_inicial: -159.48 });
    expect(corpo.saldo_final_real).toBeCloseTo(antes.saldo_final_real - 159.48, 2);
  });
  test("aceita texto no formato da tela (-159,48 e 1.234,50) pelo MESMO parser", async () => {
    const a = banco(undefined);
    await agentAjustarSaldoInicial(a.deps, "k", "2026-12", { valor: "-159,48" });
    expect(escritas(a.calls)[0].args.p_dados.valor).toBe(-159.48);
    const b = banco(undefined);
    await agentAjustarSaldoInicial(b.deps, "k", "2026-12", { valor: "1.234,50" });
    expect(escritas(b.calls)[0].args.p_dados.valor).toBe(1234.5);
  });
  test("zero é um valor informado; null volta para não informado (vazio, não zero)", async () => {
    const b = banco(300);
    const zero: any = (await agentAjustarSaldoInicial(b.deps, "k", "2026-12", { valor: 0 })).body;
    expect(zero).toMatchObject({ informado: true, saldo_inicial: 0, anterior: 300 });
    const vazio: any = (await agentAjustarSaldoInicial(b.deps, "k", "2026-12", { valor: null })).body;
    expect(vazio).toMatchObject({ informado: false, saldo_inicial: null });
    expect(escritas(b.calls)[1].args.p_dados.valor).toBeNull();
  });
  test("valor ausente, vazio, texto ruim, 3 casas e absurdo são recusados ANTES de gravar", async () => {
    const b = banco(undefined);
    for (const corpo of [{}, { valor: "" }, { valor: "   " }, { valor: "abc" }, { valor: "-" }, { valor: 10.555 }, { valor: 1e9 }, { valor: true }, { valor: NaN }]) {
      await expect(agentAjustarSaldoInicial(b.deps, "k", "2026-12", corpo)).rejects.toMatchObject({ status: 400, codigo: "requisicao_invalida" });
    }
    // a explicação detalhada vai em "problemas": vazio manda usar null para limpar
    const e: any = await agentAjustarSaldoInicial(b.deps, "k", "2026-12", { valor: "" }).catch((x) => x);
    expect(JSON.stringify(e.extra)).toContain("null");
    expect(escritas(b.calls)).toHaveLength(0);
  });
  test("mês inválido é recusado (400)", async () => {
    await expect(agentAjustarSaldoInicial(banco(undefined).deps, "k", "2026-13", { valor: 1 })).rejects.toMatchObject({ status: 400, codigo: "periodo_invalido" });
    await expect(agentSaldoInicial(banco(undefined).deps, "k", "dezembro")).rejects.toMatchObject({ status: 400 });
  });
  test("chave 'só consultar' e assinatura inativa são recusadas (403)", async () => {
    const a = fake({ finan_agent_ajustar_saldo_inicial: () => erroPg("42501", "escopo_insuficiente") });
    await expect(agentAjustarSaldoInicial(a.deps, "k", "2026-12", { valor: 1 })).rejects.toMatchObject({ status: 403, codigo: "escopo_insuficiente" });
    const b = fake({ finan_agent_ajustar_saldo_inicial: () => erroPg("42501", "assinatura_inativa") });
    await expect(agentAjustarSaldoInicial(b.deps, "k", "2026-12", { valor: 1 })).rejects.toMatchObject({ codigo: "assinatura_inativa" });
  });
});

describe("planejamento (esperado) pela integração", () => {
  test("consultar lista TODAS as categorias, inclusive as com esperado zero, e os totais", async () => {
    const b = banco(undefined);
    const r: any = (await agentPlanejamento(b.deps, "k", "2026-12")).body;
    const todas = ["entradas", "essenciais", "nao_essenciais"].flatMap((g) => r[g].categorias);
    expect(todas.length).toBe(b.rows.categorias.filter((c: any) => ["entrada", "essencial", "nao_essencial"].includes(c.grupo)).length);
    expect(todas.some((c: any) => c.estimado === 0)).toBe(true);
    expect(r.resumo).toHaveProperty("saldo_estimado");
    expect(r.resumo).toHaveProperty("saida_estimada_total");
  });
  test("ajustar por nome e por id; o saldo estimado recalculado muda de verdade", async () => {
    const b = banco(undefined);
    const antes: any = (await agentPlanejamento(b.deps, "k", "2026-12")).body;
    const r: any = (
      await agentAjustarPlanejamento(b.deps, "k", "2026-12", {
        itens: [{ categoria: "mercado", estimado: 1000 }, { categoria: "salario", estimado: "6.000,00" }],
      })
    ).body;
    const payload = escritas(b.calls)[0].args.p_dados;
    expect(payload.mes).toBe(12);
    expect(payload.itens.map((i: any) => i.estimado)).toEqual([1000, 6000]);
    expect(r.ajustado).toBe(true);
    expect(r.itens).toHaveLength(2);
    expect(r.resumo.entrada_estimada).not.toBe(antes.resumo.entrada_estimada);
    expect(r.resumo.entrada_estimada).toBeGreaterThanOrEqual(6000);
  });
  test("zero limpa o esperado (aceito)", async () => {
    const b = banco(undefined);
    const r: any = (await agentAjustarPlanejamento(b.deps, "k", "2026-12", { itens: [{ categoria: "mercado", estimado: 0 }] })).body;
    expect(r.itens[0].estimado).toBe(0);
  });
  test("tudo ou nada: se UM nome não existe, nada é gravado e o erro diz qual item", async () => {
    const b = banco(undefined);
    const e: any = await agentAjustarPlanejamento(b.deps, "k", "2026-12", {
      itens: [{ categoria: "mercado", estimado: 10 }, { categoria: "categoria inexistente", estimado: 5 }],
    }).catch((x) => x);
    expect(e).toMatchObject({ status: 404, codigo: "categoria_nao_encontrada" });
    expect(e.message).toContain("Item 2");
    expect(e.extra.item).toBe(2);
    expect(escritas(b.calls)).toHaveLength(0);
  });
  test("entradas inválidas são recusadas antes do banco (400)", async () => {
    const b = banco(undefined);
    for (const corpo of [
      {}, { itens: [] }, { itens: "x" }, { itens: [{ categoria: "mercado" }] }, { itens: [{ categoria: "mercado", estimado: -1 }] },
      { itens: [{ categoria: "mercado", estimado: "abc" }] }, { itens: [{ categoria: "mercado", estimado: "" }] },
      { itens: [{ categoria: "", estimado: 1 }] }, { itens: [{ categoria: "mercado", estimado: 10.555 }] },
      { itens: Array.from({ length: 101 }, () => ({ categoria: "mercado", estimado: 1 })) },
    ]) {
      await expect(agentAjustarPlanejamento(b.deps, "k", "2026-12", corpo)).rejects.toMatchObject({ status: 400, codigo: "requisicao_invalida" });
    }
    expect(escritas(b.calls)).toHaveLength(0);
  });
  test("recusas do banco viram o status certo (forma de pagamento, duplicada, 403)", async () => {
    for (const [codigo, status] of [["categoria_sem_planejamento", 422], ["item_duplicado", 422]] as const) {
      const f = fake({ finan_agent_ajustar_planejamento: () => ok({ ok: false, codigo, mensagem: "m", item: 2 }) });
      await expect(agentAjustarPlanejamento(f.deps, "k", "2026-12", { itens: [{ categoria: U, estimado: 1 }] })).rejects.toMatchObject({ status, codigo });
    }
    const f = fake({ finan_agent_ajustar_planejamento: () => erroPg("42501", "escopo_insuficiente") });
    await expect(agentAjustarPlanejamento(f.deps, "k", "2026-12", { itens: [{ categoria: U, estimado: 1 }] })).rejects.toMatchObject({ status: 403 });
  });
});
const U = "11111111-1111-4111-8111-111111111111";

describe("MCP: saldo inicial e planejamento", () => {
  const msg = (name: string, args: Record<string, unknown>) => ({ jsonrpc: "2.0" as const, id: 1, method: "tools/call", params: { name, arguments: args } });
  const texto = (r: any) => JSON.parse(r.result.content[0].text);
  test("ferramentas aparecem com schema correto; ajustar_saldo_inicial aceita número ou null", async () => {
    const r: any = await tratarMensagemMcp(banco(undefined).deps, "k", { jsonrpc: "2.0", id: 1, method: "tools/list" });
    const por = (n: string) => r.result.tools.find((t: any) => t.name === n);
    expect(por("ajustar_saldo_inicial").inputSchema.properties.valor.type).toEqual(["number", "null"]);
    expect(por("ajustar_saldo_inicial").inputSchema.required).toEqual(["periodo", "valor"]);
    expect(por("ajustar_planejamento").inputSchema.properties.itens.type).toBe("array");
    expect(por("consultar_saldo_inicial").annotations.readOnlyHint).toBe(true);
    expect(por("consultar_planejamento").annotations.readOnlyHint).toBe(true);
    expect(por("ajustar_saldo_inicial").annotations.destructiveHint).toBe(true);
  });
  test("ajustar_saldo_inicial negativo, null e consulta", async () => {
    const b = banco(undefined);
    const neg = texto(await tratarMensagemMcp(b.deps, "k", msg("ajustar_saldo_inicial", { periodo: "2026-12", valor: -159.48 })));
    expect(neg).toMatchObject({ ok: true, saldo_inicial: -159.48, informado: true });
    const nulo = texto(await tratarMensagemMcp(b.deps, "k", msg("ajustar_saldo_inicial", { periodo: "2026-12", valor: null })));
    expect(nulo).toMatchObject({ ok: true, informado: false });
    const cons = texto(await tratarMensagemMcp(b.deps, "k", msg("consultar_saldo_inicial", { periodo: "2026-12" })));
    expect(cons.informado).toBe(false);
    const semValor = texto(await tratarMensagemMcp(b.deps, "k", msg("ajustar_saldo_inicial", { periodo: "2026-12" })));
    expect(semValor).toMatchObject({ ok: false, codigo: "requisicao_invalida" });
  });
  test("ajustar_planejamento e consultar_planejamento", async () => {
    const b = banco(undefined);
    const r = texto(await tratarMensagemMcp(b.deps, "k", msg("ajustar_planejamento", { periodo: "2026-12", itens: [{ categoria: "mercado", estimado: 900 }] })));
    expect(r).toMatchObject({ ok: true, ajustado: true });
    const sem = texto(await tratarMensagemMcp(b.deps, "k", msg("ajustar_planejamento", { itens: [] })));
    expect(sem.codigo).toBe("requisicao_invalida");
    const c = texto(await tratarMensagemMcp(b.deps, "k", msg("consultar_planejamento", {})));
    expect(c.resumo).toBeDefined();
  });
});

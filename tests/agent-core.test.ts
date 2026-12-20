import { describe, expect, test } from "bun:test";
import { AgentError, agentCategorias, agentCriarLancamento, agentMe, agentMes, mapPgError, type AgentDeps, type RpcResult } from "../src/lib/agent/core";
import { IDS, rowsDezembro } from "./agent-fixtures";

type Handler = (args: Record<string, any>) => RpcResult;
function fake(handlers: Record<string, Handler>) {
  const calls: { fn: string; args: Record<string, any> }[] = [];
  const deps: AgentDeps = {
    hoje: () => "2026-12-15",
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      const h = handlers[fn];
      if (!h) throw new Error(`rpc inesperada: ${fn}`);
      return h(args);
    },
  };
  return { deps, calls };
}
const ok = (data: unknown): RpcResult => ({ data, error: null });
const erro = (code: string, message: string): RpcResult => ({ data: null, error: { code, message } });

const rows = rowsDezembro();
const referencias = ok({
  categorias: rows.categorias.map((c: any) => ({ id: c.id, nome: c.nome, grupo: c.grupo })),
  cartoes: rows.cartoes,
});
const novaLinha = {
  id: "t-novo", ano: 2026, mes: 12, data: "2026-12-15", tipo: "saida", categoria_id: IDS.mercado,
  descricao: "Bala", valor: 1, forma_pagamento: "Débito", prox_mes: false, observacao: "teste", origem: "agente",
};
const snapshotComNovo = ok(rowsDezembro([novaLinha]));
const corpo = { tipo: "saida", valor: 1, categoria: "mercado", descricao: "Bala", forma_pagamento: "débito", data: "2026-12-15", observacao: "teste" };

describe("POST /lancamentos", () => {
  test("resolve nomes, cria e confirma com o saldo da categoria", async () => {
    const { deps, calls } = fake({
      finan_agent_referencias: () => referencias,
      finan_agent_criar_lancamento: () => ok({ ok: true, criado: true, lancamento: novaLinha, avisos: [] }),
      finan_agent_snapshot: () => snapshotComNovo,
    });
    const r = await agentCriarLancamento(deps, "ffk_x", corpo, "msg-123");
    expect(r.status).toBe(201);
    const enviado = calls.find((c) => c.fn === "finan_agent_criar_lancamento")!.args.p_dados;
    expect(enviado).toMatchObject({ categoria_id: IDS.mercado, forma_pagamento: "Débito", valor: 1, idempotency_key: "msg-123" });
    expect((r.body.planejamento as any)).toMatchObject({ categoria: "Mercado", estimado: 600, real: 201, falta: 399 });
    expect((r.body.lancamento as any).categoria.nome).toBe("Mercado");
  });

  test("forma de pagamento como categoria é recusada ANTES de gravar", async () => {
    const { deps, calls } = fake({ finan_agent_referencias: () => referencias });
    await expect(agentCriarLancamento(deps, "k", { ...corpo, categoria: "Débito" })).rejects.toMatchObject({
      status: 422, codigo: "categoria_e_forma_de_pagamento",
    });
    expect(calls.some((c) => c.fn === "finan_agent_criar_lancamento")).toBe(false);
  });

  test("corpo inválido: valor, campo desconhecido, parcelas incompletas", async () => {
    const { deps } = fake({});
    for (const ruim of [
      { ...corpo, valor: 0 },
      { ...corpo, valor: 10.555 },
      { ...corpo, valor: "abc" },
      { ...corpo, extra: 1 },
      { ...corpo, parcela_atual: 2 },
      { ...corpo, parcela_atual: 5, parcela_total: 3 },
      { ...corpo, data: "2026-02-31" },
      { ...corpo, categoria: undefined },
    ]) {
      await expect(agentCriarLancamento(deps, "k", ruim)).rejects.toMatchObject({ status: 400, codigo: "requisicao_invalida" });
    }
  });

  test("valor como texto brasileiro e parcela vira (X/N) na descrição", async () => {
    const { deps, calls } = fake({
      finan_agent_referencias: () => referencias,
      finan_agent_criar_lancamento: () => ok({ ok: true, criado: true, lancamento: novaLinha, avisos: [] }),
      finan_agent_snapshot: () => snapshotComNovo,
    });
    await agentCriarLancamento(deps, "k", { ...corpo, valor: "R$ 12,50", parcela_atual: 2, parcela_total: 6 });
    const d = calls.find((c) => c.fn === "finan_agent_criar_lancamento")!.args.p_dados;
    expect(d.valor).toBe(12.5);
    expect(d.descricao).toBe("Bala (2/6)");
  });

  test("repetição com a mesma chave devolve 200 e criado=false", async () => {
    const { deps } = fake({
      finan_agent_referencias: () => referencias,
      finan_agent_criar_lancamento: () => ok({ ok: true, criado: false, lancamento: novaLinha, avisos: [] }),
      finan_agent_snapshot: () => snapshotComNovo,
    });
    const r = await agentCriarLancamento(deps, "k", { ...corpo, idempotency_key: "abc" });
    expect(r.status).toBe(200);
    expect(r.body.criado).toBe(false);
  });

  test("chave de idempotência reutilizada com outros dados → 409", async () => {
    const { deps } = fake({
      finan_agent_referencias: () => referencias,
      finan_agent_criar_lancamento: () => ok({ ok: false, codigo: "idempotency_key_reutilizada", mensagem: "x" }),
    });
    await expect(agentCriarLancamento(deps, "k", corpo)).rejects.toMatchObject({ status: 409 });
  });

  test("chave só de escrita: cria e responde sem planejamento", async () => {
    const { deps } = fake({
      finan_agent_referencias: () => referencias,
      finan_agent_criar_lancamento: () => ok({ ok: true, criado: true, lancamento: novaLinha, avisos: [] }),
      finan_agent_snapshot: () => erro("42501", "escopo_insuficiente"),
    });
    const r = await agentCriarLancamento(deps, "k", corpo);
    expect(r.status).toBe(201);
    expect(r.body.planejamento).toBeNull();
  });

  test("avisos do banco (possível duplicado) chegam ao agente", async () => {
    const aviso = [{ codigo: "possivel_duplicado", lancamento_ids: ["t1"] }];
    const { deps } = fake({
      finan_agent_referencias: () => referencias,
      finan_agent_criar_lancamento: () => ok({ ok: true, criado: true, lancamento: novaLinha, avisos: aviso }),
      finan_agent_snapshot: () => snapshotComNovo,
    });
    const r = await agentCriarLancamento(deps, "k", corpo);
    expect(r.body.avisos).toEqual(aviso);
  });
});

describe("GET /categorias, /mes, /me", () => {
  test("categorias explica o uso de cada grupo e lista formas de pagamento", async () => {
    const { deps } = fake({ finan_agent_referencias: () => referencias });
    const r = await agentCategorias(deps, "k");
    const lista = r.body.categorias as any[];
    expect(lista.find((c) => c.nome === "Débito").uso).toContain("FORMA DE PAGAMENTO");
    expect(r.body.formas_de_pagamento).toEqual(["Pix", "Débito"]);
  });

  test("mes valida o período e devolve o planejamento", async () => {
    const { deps, calls } = fake({ finan_agent_snapshot: () => ok(rowsDezembro()), finan_agent_transferencias: () => ok([]) });
    await expect(agentMes(deps, "k", "2026-13")).rejects.toMatchObject({ status: 400 });
    await expect(agentMes(deps, "k", "dezembro")).rejects.toMatchObject({ status: 400 });
    const r = await agentMes(deps, "k", "2026-12");
    expect((r.body.resumo as any).saldo_real).toBe(2600);
    expect(calls.find((c) => c.fn === "finan_agent_snapshot")!.args.p_ano).toBe(2026);
  });

  test("me traz o resumo do mês atual quando a chave lê", async () => {
    const { deps } = fake({
      finan_agent_me: () => ok({ chave: { escopos: ["read", "write"] }, workspace: { id: "w" } }),
      finan_agent_snapshot: () => ok(rowsDezembro()),
    });
    const r = await agentMe(deps, "k");
    expect((r.body.mes_atual as any).periodo).toBe("2026-12");
    expect(r.body.hoje).toBe("2026-12-15");
  });

  test("me de chave só de escrita não consulta o mês", async () => {
    const { deps, calls } = fake({ finan_agent_me: () => ok({ chave: { escopos: ["write"] }, workspace: {} }) });
    const r = await agentMe(deps, "k");
    expect(r.body.mes_atual).toBeNull();
    expect(calls.length).toBe(1);
  });
});

describe("erros do banco", () => {
  test("mapeia chave inválida, escopo e período", () => {
    expect(mapPgError({ code: "28000", message: "chave_invalida" })).toMatchObject({ status: 401, codigo: "chave_invalida" });
    expect(mapPgError({ code: "42501", message: "escopo_insuficiente" })).toMatchObject({ status: 403 });
    expect(mapPgError({ code: "22023", message: "ano_invalido" })).toMatchObject({ status: 400 });
  });
  test("assinatura vencida ou cancelada vira 403 com mensagem clara", () => {
    const e = mapPgError({ code: "42501", message: "assinatura_inativa" });
    expect(e).toMatchObject({ status: 403, codigo: "assinatura_inativa" });
    expect(e.message).toContain("regularizar");
    // e não se confunde com falta de permissão da chave
    expect(mapPgError({ code: "42501", message: "escopo_insuficiente" }).codigo).toBe("escopo_insuficiente");
  });
  test("erro desconhecido não vaza detalhes do banco", () => {
    const e = mapPgError({ code: "XX000", message: 'relation "finan_x" does not exist' });
    expect(e).toBeInstanceOf(AgentError);
    expect(e.status).toBe(502);
    expect(e.message).not.toContain("finan_x");
  });
});

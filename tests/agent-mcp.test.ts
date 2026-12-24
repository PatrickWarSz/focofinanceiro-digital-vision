import { describe, expect, test } from "bun:test";
import type { AgentDeps, RpcResult } from "../src/lib/agent/core";
import { FERRAMENTAS, MCP_VERSOES, tratarMensagemMcp } from "../src/lib/agent/mcp";
import { IDS, rowsDezembro } from "./agent-fixtures";

const ok = (data: unknown): RpcResult => ({ data, error: null });
const erro = (code: string, message: string): RpcResult => ({ data: null, error: { code, message } });
const UUID = "11111111-1111-4111-8111-111111111111";

function fake(handlers: Record<string, (a: Record<string, any>) => RpcResult>) {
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
const rows = rowsDezembro();
const referencias = ok({
  categorias: rows.categorias.map((c: any) => ({ id: c.id, nome: c.nome, grupo: c.grupo })),
  cartoes: rows.cartoes,
});
const msg = (method: string, params?: Record<string, unknown>, id: number | null = 1) => ({ jsonrpc: "2.0" as const, id, method, params });
const texto = (r: any) => JSON.parse(r.result.content[0].text);

describe("handshake", () => {
  test("initialize negocia a versão e confere a chave", async () => {
    const { deps, calls } = fake({ finan_agent_me: () => ok({ chave: { escopos: ["write"] }, workspace: {} }) });
    const r: any = await tratarMensagemMcp(deps, "k", msg("initialize", { protocolVersion: "2025-03-26" }));
    expect(r.result.protocolVersion).toBe("2025-03-26");
    expect(r.result.capabilities.tools).toBeDefined();
    expect(r.result.serverInfo.name).toBe("focofinanceiro");
    expect(calls[0].fn).toBe("finan_agent_me");
    const antiga: any = await tratarMensagemMcp(deps, "k", msg("initialize", { protocolVersion: "1999-01-01" }));
    expect(antiga.result.protocolVersion).toBe(MCP_VERSOES[0]);
  });

  test("chave inválida no initialize sobe como erro 401 (a camada HTTP responde 401)", async () => {
    const { deps } = fake({ finan_agent_me: () => erro("28000", "chave_invalida") });
    await expect(tratarMensagemMcp(deps, "k", msg("initialize"))).rejects.toMatchObject({ status: 401 });
  });

  test("notificações não têm resposta; ping responde vazio", async () => {
    const { deps } = fake({});
    expect(await tratarMensagemMcp(deps, "k", { jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    const p: any = await tratarMensagemMcp(deps, "k", msg("ping"));
    expect(p.result).toEqual({});
  });

  test("método desconhecido e mensagem malformada", async () => {
    const { deps } = fake({});
    const a: any = await tratarMensagemMcp(deps, "k", msg("coisa/estranha"));
    expect(a.error.code).toBe(-32601);
    const b: any = await tratarMensagemMcp(deps, "k", { id: 3, method: "x" } as any);
    expect(b.error.code).toBe(-32600);
  });
});

describe("tools/list", () => {
  test("expõe as 23 ferramentas com schema e dicas de leitura", async () => {
    const { deps } = fake({});
    const r: any = await tratarMensagemMcp(deps, "k", msg("tools/list"));
    const nomes = r.result.tools.map((t: any) => t.name);
    expect(nomes).toEqual([
      "listar_categorias",
      "lancar_gasto",
      "lancar_entrada",
      "consultar_mes",
      "consultar_dividas",
      "registrar_pagamento_divida",
      "consultar_metas",
      "criar_categoria",
      "renomear_categoria",
      "apagar_categoria",
      "registrar_transferencia",
      "consultar_saldo_inicial",
      "ajustar_saldo_inicial",
      "consultar_planejamento",
      "ajustar_planejamento",
      "listar_cartoes",
      "criar_cartao",
      "editar_cartao",
      "registrar_pagamento_fatura",
      "apagar_pagamento_fatura",
      "ajustar_fatura_inicial",
      "consultar_transferencias",
      "apagar_transferencia",
    ]);
    for (const t of r.result.tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.description.length).toBeGreaterThan(20);
    }
    const gasto = r.result.tools.find((t: any) => t.name === "lancar_gasto");
    expect(gasto.inputSchema.required).toContain("idempotency_key");
    expect(r.result.tools.find((t: any) => t.name === "consultar_mes").annotations.readOnlyHint).toBe(true);
    expect(FERRAMENTAS.length).toBe(23);
  });
});

describe("tools/call", () => {
  test("lancar_gasto cria uma saída e ignora um 'tipo' enviado por engano", async () => {
    const nova = { id: "t-novo", ano: 2026, mes: 12, data: "2026-12-15", tipo: "saida", categoria_id: IDS.mercado, descricao: "Bala", valor: 1, forma_pagamento: "Débito", prox_mes: false };
    const { deps, calls } = fake({
      finan_agent_referencias: () => referencias,
      finan_agent_criar_lancamento: () => ok({ ok: true, criado: true, lancamento: nova, avisos: [] }),
      finan_agent_snapshot: () => ok(rowsDezembro([nova])),
    });
    const r: any = await tratarMensagemMcp(deps, "k", msg("tools/call", {
      name: "lancar_gasto",
      arguments: { tipo: "entrada", valor: 1, categoria: "mercado", descricao: "Bala", forma_pagamento: "débito", idempotency_key: "wa-1" },
    }));
    expect(r.result.isError).toBe(false);
    const corpo = texto(r);
    expect(corpo.ok).toBe(true);
    expect(corpo.planejamento.falta).toBe(399);
    const enviado = calls.find((c) => c.fn === "finan_agent_criar_lancamento")!.args.p_dados;
    expect(enviado).toMatchObject({ tipo: "saida", idempotency_key: "wa-1", categoria_id: IDS.mercado });
  });

  test("lancar_entrada usa tipo entrada", async () => {
    const { deps, calls } = fake({
      finan_agent_referencias: () => referencias,
      finan_agent_criar_lancamento: () => ok({ ok: false, codigo: "x", mensagem: "m" }),
    });
    await tratarMensagemMcp(deps, "k", msg("tools/call", {
      name: "lancar_entrada",
      arguments: { valor: 10, categoria: "Salário", descricao: "Pagamento", forma_pagamento: "Pix", idempotency_key: "k" },
    }));
    expect(calls.find((c) => c.fn === "finan_agent_criar_lancamento")!.args.p_dados.tipo).toBe("entrada");
  });

  test("regra de negócio vira resultado com isError (não erro de protocolo)", async () => {
    const { deps } = fake({ finan_agent_referencias: () => referencias });
    const r: any = await tratarMensagemMcp(deps, "k", msg("tools/call", {
      name: "lancar_gasto",
      arguments: { valor: 5, categoria: "Débito", descricao: "x", forma_pagamento: "Pix", idempotency_key: "k" },
    }));
    expect(r.error).toBeUndefined();
    expect(r.result.isError).toBe(true);
    expect(texto(r)).toMatchObject({ ok: false, codigo: "categoria_e_forma_de_pagamento" });
  });

  test("argumento desconhecido é recusado com a lista de problemas", async () => {
    const { deps } = fake({});
    const r: any = await tratarMensagemMcp(deps, "k", msg("tools/call", {
      name: "lancar_gasto",
      arguments: { valor: 5, categoria: "Mercado", descricao: "x", forma_pagamento: "Pix", foo: 1 },
    }));
    expect(r.result.isError).toBe(true);
    expect(texto(r).codigo).toBe("requisicao_invalida");
  });

  test("ferramenta desconhecida é erro de protocolo", async () => {
    const { deps } = fake({});
    const r: any = await tratarMensagemMcp(deps, "k", msg("tools/call", { name: "apagar_tudo", arguments: {} }));
    expect(r.error.code).toBe(-32602);
  });

  test("consultar_mes sem período usa o mês atual", async () => {
    const { deps, calls } = fake({ finan_agent_snapshot: () => ok(rowsDezembro()), finan_agent_transferencias: () => ok([]) });
    const r: any = await tratarMensagemMcp(deps, "k", msg("tools/call", { name: "consultar_mes", arguments: {} }));
    expect(texto(r).periodo).toBe("2026-12");
    expect(calls[0].args.p_ano).toBe(2026);
  });

  test("registrar_pagamento_divida aceita o NOME da dívida e resolve o id", async () => {
    const r0 = rowsDezembro();
    r0.snowball[0].id = UUID; // a API exige UUID de verdade
    const { deps, calls } = fake({
      finan_agent_snapshot: () => ok(r0),
      finan_agent_referencias: () => referencias,
      finan_agent_pagar_divida: () => ok({ ok: true, criado: true, valor_atual: 600, transacao_id: "t", lancamento_divida: {}, avisos: [] }),
    });
    const r: any = await tratarMensagemMcp(deps, "k", msg("tools/call", {
      name: "registrar_pagamento_divida",
      arguments: { divida: "divida teste", valor: 200, idempotency_key: "wa-9" },
    }));
    expect(texto(r).ok).toBe(true);
    const c = calls.find((x) => x.fn === "finan_agent_pagar_divida")!;
    expect(c.args.p_divida_id).toBe(UUID);
    expect(c.args.p_dados.idempotency_key).toBe("wa-9");
  });

  test("dívida inexistente lista as opções", async () => {
    const { deps } = fake({ finan_agent_snapshot: () => ok(rowsDezembro()) });
    const r: any = await tratarMensagemMcp(deps, "k", msg("tools/call", {
      name: "registrar_pagamento_divida",
      arguments: { divida: "Banco Inexistente", valor: 1, idempotency_key: "k" },
    }));
    expect(r.result.isError).toBe(true);
    expect(texto(r)).toMatchObject({ codigo: "divida_nao_encontrada", dividas: ["Dívida teste"] });
  });

  test("chave revogada no meio de uma chamada sobe como 401", async () => {
    const { deps } = fake({ finan_agent_snapshot: () => erro("28000", "chave_invalida") });
    await expect(
      tratarMensagemMcp(deps, "k", msg("tools/call", { name: "consultar_metas", arguments: {} })),
    ).rejects.toMatchObject({ status: 401 });
  });

  test("UUID da dívida é usado direto, sem consultar o banco", async () => {
    const { deps, calls } = fake({
      finan_agent_referencias: () => referencias,
      finan_agent_pagar_divida: () => ok({ ok: true, criado: true, valor_atual: 0, transacao_id: "t", lancamento_divida: {}, avisos: ["divida_quitada"] }),
    });
    await tratarMensagemMcp(deps, "k", msg("tools/call", {
      name: "registrar_pagamento_divida",
      arguments: { divida: UUID, quitar: true, idempotency_key: "q" },
    }));
    expect(calls.some((c) => c.fn === "finan_agent_snapshot")).toBe(false);
    expect(calls.find((c) => c.fn === "finan_agent_pagar_divida")!.args.p_divida_id).toBe(UUID);
  });
});

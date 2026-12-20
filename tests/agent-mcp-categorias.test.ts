import { describe, expect, test } from "bun:test";
import type { AgentDeps, RpcResult } from "../src/lib/agent/core";
import { FERRAMENTAS, tratarMensagemMcp } from "../src/lib/agent/mcp";

const ok = (data: unknown): RpcResult => ({ data, error: null });
const erroPg = (code: string, message: string): RpcResult => ({ data: null, error: { code, message } });
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

function fake(handlers: Record<string, (a: Record<string, any>) => RpcResult>) {
  const calls: { fn: string; args: Record<string, any> }[] = [];
  const deps: AgentDeps = {
    hoje: () => "2026-12-18",
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      const h = handlers[fn];
      if (!h) throw new Error(`rpc inesperada: ${fn}`);
      return h(args);
    },
  };
  return { deps, calls };
}
const chamar = (nome: string, args: Record<string, unknown>) => ({ jsonrpc: "2.0" as const, id: 1, method: "tools/call", params: { name: nome, arguments: args } });
const texto = (r: any) => JSON.parse(r.result.content[0].text);

describe("MCP: ferramentas de categoria e transferência", () => {
  test("estão na lista com schema, dica de leitura e dica de ação destrutiva corretas", async () => {
    const { deps } = fake({});
    const r: any = await tratarMensagemMcp(deps, "k", { jsonrpc: "2.0", id: 1, method: "tools/list" });
    const por = (n: string) => r.result.tools.find((t: any) => t.name === n);
    for (const n of ["criar_categoria", "renomear_categoria", "apagar_categoria", "registrar_transferencia", "consultar_transferencias", "apagar_transferencia"]) {
      expect(por(n)).toBeDefined();
      expect(por(n).inputSchema.type).toBe("object");
      expect(por(n).description.length).toBeGreaterThan(40);
    }
    expect(por("criar_categoria").inputSchema.required).toEqual(["nome", "grupo"]);
    expect(por("criar_categoria").inputSchema.properties.grupo.enum).toEqual(["entrada", "essencial", "nao_essencial"]);
    expect(por("apagar_categoria").inputSchema.required).toEqual(["categoria"]);
    expect(por("registrar_transferencia").inputSchema.required).toContain("idempotency_key");
    expect(por("consultar_transferencias").annotations.readOnlyHint).toBe(true);
    for (const n of ["criar_categoria", "registrar_transferencia"]) expect(por(n).annotations).toEqual({ readOnlyHint: false, destructiveHint: false });
    for (const n of ["renomear_categoria", "apagar_categoria", "apagar_transferencia"]) expect(por(n).annotations).toEqual({ readOnlyHint: false, destructiveHint: true });
    expect(FERRAMENTAS.filter((t) => t.somenteLeitura).map((t) => t.name)).toContain("consultar_transferencias");
  });

  test("criar_categoria: cria e devolve id, nome e grupo", async () => {
    const { deps, calls } = fake({
      finan_agent_criar_categoria: () => ok({ ok: true, criada: true, categoria: { id: U1, nome: "Manutenção pessoal", grupo: "nao_essencial" } }),
    });
    const r: any = await tratarMensagemMcp(deps, "k", chamar("criar_categoria", { nome: "Manutenção pessoal", grupo: "nao_essencial" }));
    expect(r.result.isError).toBe(false);
    expect(texto(r)).toMatchObject({ ok: true, criada: true, categoria: { id: U1, nome: "Manutenção pessoal", grupo: "nao_essencial" } });
    expect(calls[0].args.p_dados).toEqual({ nome: "Manutenção pessoal", grupo: "nao_essencial" });
  });

  test("criar_categoria duplicada: isError, código e a categoria que já existe", async () => {
    const { deps } = fake({
      finan_agent_criar_categoria: () => ok({ ok: false, codigo: "categoria_duplicada", mensagem: "Já existe", categoria: { id: U2, nome: "Mercado", grupo: "essencial" } }),
    });
    const r: any = await tratarMensagemMcp(deps, "k", chamar("criar_categoria", { nome: "mercado", grupo: "essencial" }));
    expect(r.result.isError).toBe(true);
    expect(texto(r)).toMatchObject({ ok: false, codigo: "categoria_duplicada", categoria: { id: U2 } });
  });

  test("renomear_categoria e apagar_categoria exigem a categoria e passam o destino", async () => {
    const { deps, calls } = fake({
      finan_agent_renomear_categoria: () => ok({ ok: true, alterada: true, lancamentos: 2, categoria: { id: U1, nome: "Novo", grupo: "essencial" } }),
      finan_agent_apagar_categoria: () => ok({ ok: true, apagada: true, categoria: { id: U1, nome: "Velha", grupo: "essencial" }, destino: { id: U2, nome: "Mercado", grupo: "essencial" }, lancamentos_movidos: 2 }),
    });
    const sem: any = await tratarMensagemMcp(deps, "k", chamar("renomear_categoria", { nome: "Novo" }));
    expect(texto(sem)).toMatchObject({ ok: false, codigo: "requisicao_invalida" });
    const semApagar: any = await tratarMensagemMcp(deps, "k", chamar("apagar_categoria", {}));
    expect(texto(semApagar)).toMatchObject({ ok: false, codigo: "requisicao_invalida" });
    expect(calls).toHaveLength(0);

    const ren: any = await tratarMensagemMcp(deps, "k", chamar("renomear_categoria", { categoria: U1, nome: "Novo" }));
    expect(texto(ren)).toMatchObject({ ok: true, alterada: true });
    const apg: any = await tratarMensagemMcp(deps, "k", chamar("apagar_categoria", { categoria: U1, destino: U2 }));
    expect(texto(apg)).toMatchObject({ ok: true, apagada: true, lancamentos_movidos: 2 });
    expect(calls.find((c) => c.fn === "finan_agent_apagar_categoria")!.args.p_dados).toEqual({ destino_id: U2 });
  });

  test("apagar categoria com lançamentos e sem destino é recusado com mensagem clara", async () => {
    const { deps } = fake({
      finan_agent_apagar_categoria: () => ok({ ok: false, codigo: "categoria_com_lancamentos", mensagem: 'A categoria "Mercado" tem 3 lançamentos. Nada foi apagado. Para apagar, diga para qual categoria eles devem ir (destino); os lançamentos são movidos, não apagados.', lancamentos: 3 }),
    });
    const r: any = await tratarMensagemMcp(deps, "k", chamar("apagar_categoria", { categoria: U1 }));
    expect(r.result.isError).toBe(true);
    const t = texto(r);
    expect(t.codigo).toBe("categoria_com_lancamentos");
    expect(t.mensagem).toContain("3 lançamentos");
    expect(t.mensagem).toContain("Nada foi apagado");
  });

  test("chave 'só consultar' recebe o erro de permissão nas três operações de categoria", async () => {
    const { deps } = fake({
      finan_agent_criar_categoria: () => erroPg("42501", "escopo_insuficiente"),
      finan_agent_renomear_categoria: () => erroPg("42501", "escopo_insuficiente"),
      finan_agent_apagar_categoria: () => erroPg("42501", "escopo_insuficiente"),
    });
    for (const [nome, args] of [
      ["criar_categoria", { nome: "X", grupo: "essencial" }],
      ["renomear_categoria", { categoria: U1, nome: "Y" }],
      ["apagar_categoria", { categoria: U1 }],
    ] as const) {
      const r: any = await tratarMensagemMcp(deps, "k", chamar(nome, args));
      expect(r.result.isError).toBe(true);
      expect(texto(r).codigo).toBe("escopo_insuficiente");
    }
  });

  test("registrar_transferencia, consultar_transferencias e apagar_transferencia", async () => {
    const t = { id: U1, data: "2026-12-16", valor: 46.54, conta_origem: "Asaas", conta_destino: "Itaú", descricao: null, observacao: null, origem: "agente" };
    const { deps, calls } = fake({
      finan_agent_criar_transferencia: () => ok({ ok: true, criado: true, transferencia: t, avisos: [] }),
      finan_agent_transferencias: () => ok([t]),
      finan_agent_apagar_transferencia: () => ok({ ok: true, apagada: true, transferencia: t }),
    });
    const c: any = await tratarMensagemMcp(deps, "k", chamar("registrar_transferencia", { valor: 46.54, conta_origem: "Asaas", conta_destino: "Itaú", idempotency_key: "wa-1" }));
    expect(texto(c)).toMatchObject({ ok: true, criado: true, transferencia: { valor: 46.54 } });
    expect(calls[0].args.p_dados.idempotency_key).toBe("wa-1");
    const l: any = await tratarMensagemMcp(deps, "k", chamar("consultar_transferencias", { periodo: "2026-12" }));
    expect(texto(l).transferencias).toHaveLength(1);
    const a: any = await tratarMensagemMcp(deps, "k", chamar("apagar_transferencia", { id: U1 }));
    expect(texto(a)).toMatchObject({ ok: true, apagada: true });
    const semId: any = await tratarMensagemMcp(deps, "k", chamar("apagar_transferencia", {}));
    expect(texto(semId).codigo).toBe("requisicao_invalida");
  });
});

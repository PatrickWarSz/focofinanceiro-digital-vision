import { describe, expect, test } from "bun:test";
import { agentMes, type AgentDeps, type RpcResult } from "../src/lib/agent/core";
import {
  agentApagarTransferencia,
  agentCriarTransferencia,
  agentListarTransferencias,
} from "../src/lib/agent/transferencias";
import { rowsDezembro } from "./agent-fixtures";

const ok = (data: unknown): RpcResult => ({ data, error: null });
const erroPg = (code: string, message: string): RpcResult => ({ data: null, error: { code, message } });
const U1 = "11111111-1111-4111-8111-111111111111";

type Handler = (args: Record<string, any>) => RpcResult;
function fake(handlers: Record<string, Handler>) {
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

const linha = (o: Record<string, unknown> = {}) => ({
  id: U1, data: "2026-12-16", valor: 46.54, conta_origem: "Asaas", conta_destino: "Itaú",
  descricao: "Saque do Asaas", observacao: null, origem: "agente", criado_em: "2026-12-16T12:00:00Z", ...o,
});

describe("POST /transferencias", () => {
  const corpo = { valor: "46,54", conta_origem: "Asaas", conta_destino: "Itaú", data: "2026-12-16", descricao: "Saque do Asaas" };

  test("o caso real de 16/12: R$ 46,54 do Asaas para o Itaú vira transferência (201), não entrada", async () => {
    const { deps, calls } = fake({ finan_agent_criar_transferencia: () => ok({ ok: true, criado: true, transferencia: linha(), avisos: [] }) });
    const r = await agentCriarTransferencia(deps, "ffk_x", corpo, "wa-9");
    expect(r.status).toBe(201);
    expect(calls).toHaveLength(1);
    expect(calls[0].fn).toBe("finan_agent_criar_transferencia");
    expect(calls[0].args.p_dados).toMatchObject({ valor: 46.54, conta_origem: "Asaas", conta_destino: "Itaú", data: "2026-12-16", idempotency_key: "wa-9" });
    expect(r.body.transferencia).toMatchObject({ valor: 46.54, conta_origem: "Asaas", conta_destino: "Itaú" });
    expect(String(r.body.nota)).toContain("não entra em entradas, saídas");
    // nunca grava lançamento: só a função de transferência foi chamada
    expect(calls.some((c) => c.fn === "finan_agent_criar_lancamento")).toBe(false);
  });

  test("repetir com a mesma idempotency_key responde 200 e não duplica", async () => {
    const { deps } = fake({ finan_agent_criar_transferencia: () => ok({ ok: true, criado: false, transferencia: linha(), avisos: [] }) });
    const r = await agentCriarTransferencia(deps, "k", { ...corpo, idempotency_key: "abc" });
    expect(r.status).toBe(200);
    expect(r.body.criado).toBe(false);
  });

  test("a chave do cabeçalho vale quando o corpo não traz idempotency_key; a do corpo tem prioridade", async () => {
    const a = fake({ finan_agent_criar_transferencia: () => ok({ ok: true, criado: true, transferencia: linha() }) });
    await agentCriarTransferencia(a.deps, "k", corpo, "do-header");
    expect(a.calls[0].args.p_dados.idempotency_key).toBe("do-header");
    const b = fake({ finan_agent_criar_transferencia: () => ok({ ok: true, criado: true, transferencia: linha() }) });
    await agentCriarTransferencia(b.deps, "k", { ...corpo, idempotency_key: "do-corpo" }, "do-header");
    expect(b.calls[0].args.p_dados.idempotency_key).toBe("do-corpo");
  });

  test("corpo inválido é recusado antes do banco (400)", async () => {
    const { deps, calls } = fake({});
    for (const ruim of [
      {}, { ...corpo, valor: 0 }, { ...corpo, valor: -5 }, { ...corpo, valor: "abc" }, { ...corpo, valor: 10.555 },
      { ...corpo, conta_origem: "" }, { ...corpo, conta_destino: undefined }, { ...corpo, conta_origem: "A".repeat(61) },
      { ...corpo, data: "2026-02-31" }, { ...corpo, descricao: "d".repeat(161) },
    ]) {
      await expect(agentCriarTransferencia(deps, "k", ruim)).rejects.toMatchObject({ status: 400, codigo: "requisicao_invalida" });
    }
    expect(calls).toHaveLength(0);
  });

  test("recusas do banco: contas iguais (422) e chave reutilizada (409)", async () => {
    const a = fake({ finan_agent_criar_transferencia: () => ok({ ok: false, codigo: "contas_iguais", mensagem: "m" }) });
    await expect(agentCriarTransferencia(a.deps, "k", corpo)).rejects.toMatchObject({ status: 422, codigo: "contas_iguais" });
    const b = fake({ finan_agent_criar_transferencia: () => ok({ ok: false, codigo: "idempotency_key_reutilizada", mensagem: "m" }) });
    await expect(agentCriarTransferencia(b.deps, "k", corpo)).rejects.toMatchObject({ status: 409 });
  });

  test("'só consultar' não cria (403) e assinatura inativa bloqueia", async () => {
    const a = fake({ finan_agent_criar_transferencia: () => erroPg("42501", "escopo_insuficiente") });
    await expect(agentCriarTransferencia(a.deps, "k", corpo)).rejects.toMatchObject({ status: 403, codigo: "escopo_insuficiente" });
    const b = fake({ finan_agent_criar_transferencia: () => erroPg("42501", "assinatura_inativa") });
    await expect(agentCriarTransferencia(b.deps, "k", corpo)).rejects.toMatchObject({ codigo: "assinatura_inativa" });
  });
});

describe("DELETE e GET /transferencias", () => {
  test("apagar exige UUID e devolve a transferência apagada", async () => {
    const { deps } = fake({ finan_agent_apagar_transferencia: () => ok({ ok: true, apagada: true, transferencia: linha() }) });
    await expect(agentApagarTransferencia(deps, "k", "nao-e-uuid")).rejects.toMatchObject({ status: 400, codigo: "id_invalido" });
    const r = await agentApagarTransferencia(deps, "k", U1);
    expect(r.body.apagada).toBe(true);
  });
  test("apagar inexistente ou de outro workspace: 404", async () => {
    const { deps } = fake({ finan_agent_apagar_transferencia: () => ok({ ok: false, codigo: "transferencia_nao_encontrada", mensagem: "m" }) });
    await expect(agentApagarTransferencia(deps, "k", U1)).rejects.toMatchObject({ status: 404 });
  });
  test("listar filtra pelo mês e soma o movimentado", async () => {
    const { deps, calls } = fake({
      finan_agent_transferencias: () => ok([linha(), linha({ id: "x2", data: "2026-12-20", valor: 100 }), linha({ id: "x3", data: "2026-11-30", valor: 5 })]),
    });
    const r = await agentListarTransferencias(deps, "k", "2026-12");
    expect(calls[0].args).toEqual({ p_key: "k", p_ano: 2026 });
    expect((r.body.transferencias as any[]).map((t) => t.id)).toEqual([U1, "x2"]);
    expect(r.body.total_movimentado).toBe(146.54);
    const padrao = await agentListarTransferencias(deps, "k", null);
    expect(padrao.body.periodo).toBe("2026-12");
    await expect(agentListarTransferencias(deps, "k", "dezembro")).rejects.toMatchObject({ status: 400 });
  });
});

describe("transferência é neutra: o mês não muda", () => {
  const base = { finan_agent_snapshot: () => ok(rowsDezembro()) };

  test("entradas, saídas, saldo e donut ficam IDÊNTICOS com e sem transferências", async () => {
    const sem = await agentMes(fake({ ...base, finan_agent_transferencias: () => ok([]) }).deps, "k", "2026-12");
    const com = await agentMes(
      fake({ ...base, finan_agent_transferencias: () => ok([linha(), linha({ id: "x2", valor: 2500, conta_origem: "Nubank" })]) }).deps,
      "k",
      "2026-12",
    );
    const { transferencias: _t, transferencias_nota: _n, ...restoCom } = com.body as any;
    const { transferencias: _t2, transferencias_nota: _n2, ...restoSem } = sem.body as any;
    expect(restoCom).toEqual(restoSem);
    expect((com.body.transferencias as any[]).map((t) => t.valor)).toEqual([46.54, 2500]);
    expect(String(com.body.transferencias_nota)).toContain("neutra");
  });

  test("o mês só lista as transferências do próprio mês", async () => {
    const r = await agentMes(
      fake({ ...base, finan_agent_transferencias: () => ok([linha(), linha({ id: "n", data: "2026-11-30" })]) }).deps,
      "k",
      "2026-12",
    );
    expect((r.body.transferencias as any[]).map((t) => t.id)).toEqual([U1]);
  });

  test("banco ainda sem a migração das transferências: o mês continua funcionando", async () => {
    const r = await agentMes(
      fake({ ...base, finan_agent_transferencias: () => erroPg("42883", 'function finan_agent_transferencias does not exist') }).deps,
      "k",
      "2026-12",
    );
    expect(r.status).toBe(200);
    expect("transferencias" in r.body).toBe(false);
    expect((r.body as any).resumo).toBeDefined();
  });

  test("chave sem permissão de leitura ou assinatura inativa NÃO é engolida", async () => {
    await expect(
      agentMes(fake({ ...base, finan_agent_transferencias: () => erroPg("42501", "assinatura_inativa") }).deps, "k", "2026-12"),
    ).rejects.toMatchObject({ status: 403 });
  });
});

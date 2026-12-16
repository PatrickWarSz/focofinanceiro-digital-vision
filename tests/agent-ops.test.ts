import { describe, expect, test } from "bun:test";
import { buildFinanceStateFromRows } from "../src/lib/finance/rows";
import { statusDoCodigo, type AgentDeps, type RpcResult } from "../src/lib/agent/core";
import {
  agentApagarLancamento,
  agentCriarCompromisso,
  agentListarCompromissos,
  agentPagarDivida,
  agentContribuirMeta,
  dividasOut,
  exigirUuid,
} from "../src/lib/agent/ops";
import { IDS, rowsDezembro } from "./agent-fixtures";

const UUID = "11111111-1111-4111-8111-111111111111";
const ok = (data: unknown): RpcResult => ({ data, error: null });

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
const refs = (extra: any[] = [], semDivida = false) =>
  ok({
    categorias: [
      ...rowsDezembro().categorias.filter((c: any) => !(semDivida && c.id === IDS.parcelasDividas)),
      ...extra,
    ].map((c: any) => ({ id: c.id, nome: c.nome, grupo: c.grupo })),
    cartoes: rowsDezembro().cartoes,
  });

describe("pagamento de dívida", () => {
  const resposta = ok({ ok: true, criado: true, valor_atual: 800, transacao_id: "t", lancamento_divida: {}, avisos: [] });

  test("sem categoria usa a categoria de dívida e repassa a chave do cabeçalho", async () => {
    const { deps, calls } = fake({ finan_agent_referencias: () => refs(), finan_agent_pagar_divida: () => resposta });
    const r = await agentPagarDivida(deps, "k", UUID, { valor: 200 }, "hdr-1");
    const dados = calls.find((c) => c.fn === "finan_agent_pagar_divida")!.args.p_dados;
    expect(dados).toMatchObject({ categoria_id: IDS.parcelasDividas, valor: 200, quitar: false, idempotency_key: "hdr-1" });
    expect(r.status).toBe(201);
    expect(r.body.categoria_usada).toContain("Parcelas");
  });

  test("sem categoria de dívida cai na primeira de pagamento, como o diálogo da tela", async () => {
    const { deps, calls } = fake({ finan_agent_referencias: () => refs([], true), finan_agent_pagar_divida: () => resposta });
    await agentPagarDivida(deps, "k", UUID, { quitar: true });
    expect(calls.find((c) => c.fn === "finan_agent_pagar_divida")!.args.p_dados.categoria_id).toBe(IDS.pix);
  });

  test("nome de categoria de pagamento é aceito aqui (e só aqui)", async () => {
    const { deps, calls } = fake({ finan_agent_referencias: () => refs(), finan_agent_pagar_divida: () => resposta });
    await agentPagarDivida(deps, "k", UUID, { valor: 10, categoria: "Débito" });
    expect(calls.find((c) => c.fn === "finan_agent_pagar_divida")!.args.p_dados.categoria_id).toBe(IDS.debito);
  });

  test("valida o corpo e o id antes de qualquer chamada", async () => {
    const { deps, calls } = fake({});
    await expect(agentPagarDivida(deps, "k", UUID, {})).rejects.toMatchObject({ status: 400 });
    await expect(agentPagarDivida(deps, "k", UUID, { valor: -1 })).rejects.toMatchObject({ status: 400 });
    await expect(agentPagarDivida(deps, "k", "abc", { valor: 1 })).rejects.toMatchObject({ codigo: "id_invalido" });
    expect(calls.length).toBe(0);
  });

  test("cartão não vale como forma de pagamento de dívida", async () => {
    const { deps } = fake({ finan_agent_referencias: () => refs() });
    await expect(agentPagarDivida(deps, "k", UUID, { valor: 5, forma_pagamento: "Cartão Teste" })).rejects.toMatchObject({
      codigo: "forma_pagamento_invalida",
    });
  });

  test("erro do banco vira status certo e mantém o saldo no corpo", async () => {
    const { deps } = fake({
      finan_agent_referencias: () => refs(),
      finan_agent_pagar_divida: () => ok({ ok: false, codigo: "valor_maior_que_saldo", mensagem: "passa", saldo_atual: 80 }),
    });
    await expect(agentPagarDivida(deps, "k", UUID, { valor: 500 })).rejects.toMatchObject({
      status: 409,
      extra: { saldo_atual: 80 },
    });
  });
});

describe("aporte em meta", () => {
  test("sem categoria exige escolher quando há mais de uma de contribuição", async () => {
    const duas = [{ id: "c-aporte2", nome: "Viagem", grupo: "contribuicao" }];
    const { deps } = fake({ finan_agent_referencias: () => refs(duas) });
    await expect(agentContribuirMeta(deps, "k", UUID, { valor: 10 })).rejects.toMatchObject({ codigo: "categoria_obrigatoria" });
  });
  test("com uma única categoria de contribuição, usa ela", async () => {
    const { deps, calls } = fake({
      finan_agent_referencias: () => refs(),
      finan_agent_contribuir_meta: () => ok({ ok: true, criado: true, meta: { guardado: 10 }, lancamento: {}, avisos: [] }),
    });
    await agentContribuirMeta(deps, "k", UUID, { valor: 10 });
    expect(calls.find((c) => c.fn === "finan_agent_contribuir_meta")!.args.p_dados.categoria_id).toBe(IDS.aporte);
  });
});

describe("apagar lançamento", () => {
  test("sem confirmar o banco recusa e a API devolve 409 com os efeitos", async () => {
    const { deps, calls } = fake({
      finan_agent_apagar_lancamento: (a) =>
        a.p_confirmar
          ? ok({ ok: true, apagado: true, lancamento: {}, efeitos: [] })
          : ok({ ok: false, codigo: "confirmacao_necessaria", mensagem: "confirme", lancamento: { id: UUID }, efeitos: ["x"] }),
    });
    await expect(agentApagarLancamento(deps, "k", UUID, false)).rejects.toMatchObject({
      status: 409,
      codigo: "confirmacao_necessaria",
      extra: { efeitos: ["x"] },
    });
    const r = await agentApagarLancamento(deps, "k", UUID, true);
    expect(r.status).toBe(200);
    expect(calls.map((c) => c.args.p_confirmar)).toEqual([false, true]);
  });
});

describe("compromissos", () => {
  test("criar valida o formato e rejeita cartão como forma", async () => {
    const { deps } = fake({ finan_agent_referencias: () => refs() });
    await expect(agentCriarCompromisso(deps, "k", { nome: "Cheque", valor: 100 })).rejects.toMatchObject({ status: 400 }); // sem data
    await expect(
      agentCriarCompromisso(deps, "k", { nome: "Cheque", valor: 100, data: "2026-12-20", forma_pagamento: "Cartão Teste" }),
    ).rejects.toMatchObject({ codigo: "forma_pagamento_invalida" });
  });
  test("criar usa saída como padrão e repassa a chave", async () => {
    const { deps, calls } = fake({
      finan_agent_criar_compromisso: () => ok({ ok: true, criado: true, compromisso: { id: "c" }, avisos: [] }),
    });
    const r = await agentCriarCompromisso(deps, "k", { nome: "Cheque 1", valor: "R$ 3.000,00".replace(".", ""), data: "2026-12-20" }, "k-1");
    expect(r.status).toBe(201);
    expect(calls[0].args.p_dados).toMatchObject({ tipo: "saida", valor: 3000, idempotency_key: "k-1" });
  });
  test("listar soma o que há a pagar e a receber", async () => {
    const { deps } = fake({
      finan_agent_compromissos: () =>
        ok([
          { id: "1", tipo: "saida", valor: "3000.00" },
          { id: "2", tipo: "saida", valor: "500" },
          { id: "3", tipo: "entrada", valor: "550" },
        ]),
    });
    const r = await agentListarCompromissos(deps, "k", { status: "abertos" });
    expect(r.body).toMatchObject({ total: 3, total_a_pagar: 3500, total_a_receber: 550 });
    await expect(agentListarCompromissos(deps, "k", { status: "qualquer" })).rejects.toMatchObject({ status: 400 });
    await expect(agentListarCompromissos(deps, "k", { mes: "2026-13" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("dívidas (Bola de Neve)", () => {
  test("ordena menor saldo primeiro, quitadas por último, e marca o foco", () => {
    const rows = rowsDezembro();
    rows.snowball = [
      { id: "grande", nome: "Grande", valor_inicial: "1000", valor_atual: "900", min_mensal: "100" },
      { id: "quitada", nome: "Quitada", valor_inicial: "100", valor_atual: "0", min_mensal: "50" },
      { id: "pequena", nome: "Pequena", valor_inicial: "300", valor_atual: "250", min_mensal: "50", valor_negociado: "200", em_negociacao: true },
    ];
    rows.dividas_lancamentos = [];
    const out = dividasOut(buildFinanceStateFromRows(2026, rows), "2026-12");
    expect(out.dividas.map((d) => d.id)).toEqual(["pequena", "grande", "quitada"]);
    expect(out.foco_atual).toMatchObject({ id: "pequena", saldo_atual: 250 });
    expect(out.dividas[0].acordo).toMatchObject({ valor_negociado: 200, desconto: 50 });
    expect(out.dividas[2].situacao).toBe("quitada");
    expect(out.total_saldo_atual).toBe(1150);
  });
});

describe("auxiliares", () => {
  test("status por código de regra", () => {
    expect(statusDoCodigo("divida_nao_encontrada")).toBe(404);
    expect(statusDoCodigo("meta_nao_encontrada")).toBe(404);
    expect(statusDoCodigo("compromisso_nao_encontrado")).toBe(404);
    expect(statusDoCodigo("confirmacao_necessaria")).toBe(409);
    expect(statusDoCodigo("valor_invalido")).toBe(422);
  });
  test("exigirUuid", () => {
    expect(exigirUuid(UUID.toUpperCase())).toBe(UUID);
    expect(() => exigirUuid("x")).toThrow();
  });
});

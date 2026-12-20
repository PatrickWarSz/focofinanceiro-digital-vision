import { describe, expect, test } from "bun:test";
import { agentCriarLancamento, type AgentDeps, type RpcResult } from "../src/lib/agent/core";
import {
  agentApagarCategoria,
  agentCriarCategoria,
  agentRenomearCategoria,
  localizarCategoria,
} from "../src/lib/agent/categorias";
import { norm, type CategoriaRef } from "../src/lib/agent/resolve";
import { IDS, rowsDezembro } from "./agent-fixtures";

const ok = (data: unknown): RpcResult => ({ data, error: null });
const erroPg = (code: string, message: string): RpcResult => ({ data: null, error: { code, message } });
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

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

const CATS: CategoriaRef[] = [
  { id: U1, nome: "Mercado", grupo: "essencial" },
  { id: U2, nome: "Lazer (cinema, restaurante)", grupo: "nao_essencial" },
  { id: "33333333-3333-4333-8333-333333333333", nome: "Salário", grupo: "entrada" },
  { id: "44444444-4444-4444-8444-444444444444", nome: "Pix", grupo: "pagamento" },
  { id: "55555555-5555-4555-8555-555555555555", nome: "Manutenção", grupo: "essencial" },
  { id: "66666666-6666-4666-8666-666666666666", nome: "Manutenção", grupo: "nao_essencial" },
];
const referencias = ok({ categorias: CATS, cartoes: [] });

describe("localizar categoria (id ou nome)", () => {
  test("por id, por nome sem acento nem caixa e pelo nome-base (sem o texto entre parênteses)", () => {
    expect((localizarCategoria(U1, CATS) as any).categoria.nome).toBe("Mercado");
    expect((localizarCategoria("  MERCADO ", CATS) as any).categoria.id).toBe(U1);
    expect((localizarCategoria("salario", CATS) as any).categoria.nome).toBe("Salário");
    expect((localizarCategoria("lazer", CATS) as any).categoria.id).toBe(U2);
    expect((localizarCategoria("Lazer (cinema, restaurante)", CATS) as any).categoria.id).toBe(U2);
  });
  test("mesmo nome em dois grupos pede o id e lista as candidatas", () => {
    const r: any = localizarCategoria("manutencao", CATS);
    expect(r).toMatchObject({ ok: false, status: 422, codigo: "categoria_ambigua" });
    expect(r.extra.candidatas.map((c: any) => c.grupo).sort()).toEqual(["essencial", "nao_essencial"]);
    expect((localizarCategoria("manutencao", CATS, "destino") as any).codigo).toBe("destino_ambiguo");
  });
  test("não encontrada: 404, com sugestões parecidas, e código próprio para destino", () => {
    const r: any = localizarCategoria("merc", CATS);
    expect(r).toMatchObject({ ok: false, status: 404, codigo: "categoria_nao_encontrada" });
    expect(r.extra.parecidas[0].nome).toBe("Mercado");
    expect((localizarCategoria("xyz", CATS, "destino") as any).codigo).toBe("destino_nao_encontrado");
    expect((localizarCategoria("00000000-0000-4000-8000-000000000000", CATS) as any).status).toBe(404);
    expect((localizarCategoria("  ", CATS) as any).status).toBe(400);
  });
  test("a normalização é a mesma do banco (casos compartilhados com db/testes)", () => {
    for (const [entrada, esperado] of CASOS_NORM) expect(norm(entrada)).toBe(esperado);
  });
});

// Casos usados também em db/testes/categorias_transferencias.test.sql (paridade TS x SQL).
const CASOS_NORM: Array<[string, string]> = [
  ["  AÇÃO   Ç Ã ", "acao c a"],
  ["Manutenção pessoal", "manutencao pessoal"],
  ["CAFÉ  da   Manhã", "cafe da manha"],
  ["Öl ÜBER Ñandú", "ol uber nandu"],
];

describe("POST /categorias (criar)", () => {
  test("envia nome e grupo, devolve 201 com id, nome, grupo e como usar", async () => {
    const { deps, calls } = fake({
      finan_agent_criar_categoria: () =>
        ok({ ok: true, criada: true, categoria: { id: U1, nome: "Manutenção pessoal", grupo: "nao_essencial" } }),
    });
    const r = await agentCriarCategoria(deps, "ffk_x", { nome: "  Manutenção pessoal ", grupo: "nao_essencial" });
    expect(r.status).toBe(201);
    expect(calls[0].args).toEqual({ p_key: "ffk_x", p_dados: { nome: "Manutenção pessoal", grupo: "nao_essencial" } });
    expect((r.body.categoria as any)).toMatchObject({ id: U1, nome: "Manutenção pessoal", grupo: "nao_essencial" });
    expect(String((r.body.categoria as any).uso)).toContain("tipo=saida");
    expect(String(r.body.proximo_passo)).toContain("Manutenção pessoal");
  });

  test("corpo inválido é recusado ANTES de ir ao banco (400)", async () => {
    const { deps, calls } = fake({});
    for (const ruim of [{}, { nome: "", grupo: "essencial" }, { nome: "   ", grupo: "essencial" }, { nome: "X".repeat(61), grupo: "essencial" }, { nome: 12, grupo: "essencial" }, { nome: "A" }, { nome: "A", grupo: "" }]) {
      await expect(agentCriarCategoria(deps, "k", ruim)).rejects.toMatchObject({ status: 400, codigo: "requisicao_invalida" });
    }
    expect(calls).toHaveLength(0);
  });

  test("recusas do banco viram status e mensagem claros", async () => {
    const casos: Array<[string, number, Record<string, unknown>]> = [
      ["categoria_duplicada", 409, { categoria: { id: U1, nome: "Mercado", grupo: "essencial" } }],
      ["nome_e_forma_de_pagamento", 422, {}],
      ["grupo_nao_permitido", 422, {}],
      ["grupo_invalido", 422, {}],
      ["limite_de_categorias", 422, {}],
    ];
    for (const [codigo, status, extra] of casos) {
      const { deps } = fake({ finan_agent_criar_categoria: () => ok({ ok: false, codigo, mensagem: `msg ${codigo}`, ...extra }) });
      await expect(agentCriarCategoria(deps, "k", { nome: "Mercado", grupo: "essencial" })).rejects.toMatchObject({ status, codigo, message: `msg ${codigo}` });
    }
  });

  test("duplicada devolve a categoria que já existe para o assistente usar", async () => {
    const { deps } = fake({
      finan_agent_criar_categoria: () => ok({ ok: false, codigo: "categoria_duplicada", mensagem: "Já existe", categoria: { id: U1, nome: "Mercado", grupo: "essencial" } }),
    });
    const e: any = await agentCriarCategoria(deps, "k", { nome: "mercado", grupo: "essencial" }).catch((x) => x);
    expect(e.extra.categoria).toEqual({ id: U1, nome: "Mercado", grupo: "essencial" });
  });

  test("chave 'só consultar' e assinatura inativa são recusadas como nas outras rotas (403)", async () => {
    const a = fake({ finan_agent_criar_categoria: () => erroPg("42501", "escopo_insuficiente") });
    await expect(agentCriarCategoria(a.deps, "k", { nome: "X", grupo: "essencial" })).rejects.toMatchObject({ status: 403, codigo: "escopo_insuficiente" });
    const b = fake({ finan_agent_criar_categoria: () => erroPg("42501", "assinatura_inativa") });
    await expect(agentCriarCategoria(b.deps, "k", { nome: "X", grupo: "essencial" })).rejects.toMatchObject({ status: 403, codigo: "assinatura_inativa" });
  });
});

describe("PATCH /categorias/{id ou nome} (renomear)", () => {
  test("por UUID não consulta referências; manda só o nome novo", async () => {
    const { deps, calls } = fake({
      finan_agent_renomear_categoria: () => ok({ ok: true, alterada: true, lancamentos: 3, categoria: { id: U1, nome: "Supermercado", grupo: "essencial" } }),
    });
    const r = await agentRenomearCategoria(deps, "k", U1, { nome: "Supermercado" });
    expect(calls.map((c) => c.fn)).toEqual(["finan_agent_renomear_categoria"]);
    expect(calls[0].args).toMatchObject({ p_id: U1, p_dados: { nome: "Supermercado" } });
    expect(r.body.alterada).toBe(true);
    expect(String(r.body.mensagem)).toContain("3 lançamentos continuam como estavam");
  });
  test("por nome resolve o id (sem acento nem caixa)", async () => {
    const { deps, calls } = fake({
      finan_agent_referencias: () => referencias,
      finan_agent_renomear_categoria: () => ok({ ok: true, alterada: true, lancamentos: 1, categoria: { id: U2, nome: "Lazer e cultura", grupo: "nao_essencial" } }),
    });
    await agentRenomearCategoria(deps, "k", "lazer", { nome: "Lazer e cultura" });
    expect(calls.find((c) => c.fn === "finan_agent_renomear_categoria")!.args.p_id).toBe(U2);
  });
  test("nome inexistente ou ambíguo falha sem tocar no banco de escrita", async () => {
    const { deps, calls } = fake({ finan_agent_referencias: () => referencias });
    await expect(agentRenomearCategoria(deps, "k", "inexistente", { nome: "X" })).rejects.toMatchObject({ status: 404, codigo: "categoria_nao_encontrada" });
    await expect(agentRenomearCategoria(deps, "k", "manutencao", { nome: "X" })).rejects.toMatchObject({ status: 422, codigo: "categoria_ambigua" });
    expect(calls.some((c) => c.fn === "finan_agent_renomear_categoria")).toBe(false);
  });
  test("nome vazio é 400; duplicada é 409; forma de pagamento/protegida é 422", async () => {
    const { deps } = fake({});
    await expect(agentRenomearCategoria(deps, "k", U1, { nome: "" })).rejects.toMatchObject({ status: 400 });
    for (const [codigo, status] of [["categoria_duplicada", 409], ["categoria_protegida", 422], ["nome_e_forma_de_pagamento", 422]] as const) {
      const f = fake({ finan_agent_renomear_categoria: () => ok({ ok: false, codigo, mensagem: "m" }) });
      await expect(agentRenomearCategoria(f.deps, "k", U1, { nome: "Outro" })).rejects.toMatchObject({ status, codigo });
    }
  });
  test("renomear para o mesmo nome não muda nada e diz isso", async () => {
    const { deps } = fake({
      finan_agent_renomear_categoria: () => ok({ ok: true, alterada: false, lancamentos: 2, categoria: { id: U1, nome: "Mercado", grupo: "essencial" } }),
    });
    const r = await agentRenomearCategoria(deps, "k", U1, { nome: "Mercado" });
    expect(r.body.alterada).toBe(false);
    expect(String(r.body.mensagem)).toContain("Nada mudou");
  });
});

describe("DELETE /categorias/{id ou nome}?destino=", () => {
  const recusaLancamentos = () =>
    ok({
      ok: false,
      codigo: "categoria_com_lancamentos",
      mensagem: 'A categoria "Mercado" tem 3 lançamentos. Nada foi apagado. Para apagar, diga para qual categoria eles devem ir (destino); os lançamentos são movidos, não apagados.',
      lancamentos: 3, compromissos: 0, recorrencias: 0,
    });

  test("com lançamentos e sem destino: recusa (409) com mensagem que um leigo entende e a contagem", async () => {
    const { deps } = fake({ finan_agent_apagar_categoria: recusaLancamentos });
    const e: any = await agentApagarCategoria(deps, "k", U1, null).catch((x) => x);
    expect(e).toMatchObject({ status: 409, codigo: "categoria_com_lancamentos" });
    expect(e.message).toContain("3 lançamentos");
    expect(e.message).toContain("Nada foi apagado");
    expect(e.extra.lancamentos).toBe(3);
  });

  test("com destino por nome: resolve o id do destino e informa quantos foram movidos", async () => {
    const { deps, calls } = fake({
      finan_agent_referencias: () => referencias,
      finan_agent_apagar_categoria: () =>
        ok({ ok: true, apagada: true, categoria: { id: U1, nome: "Mercado", grupo: "essencial" }, destino: { id: "55555555-5555-4555-8555-555555555555", nome: "Manutenção", grupo: "essencial" }, lancamentos_movidos: 3, compromissos_movidos: 1, recorrencias_movidas: 0 }),
    });
    const r = await agentApagarCategoria(deps, "k", U1, "55555555-5555-4555-8555-555555555555");
    expect(calls.find((c) => c.fn === "finan_agent_apagar_categoria")!.args).toMatchObject({ p_id: U1, p_dados: { destino_id: "55555555-5555-4555-8555-555555555555" } });
    expect(r.body).toMatchObject({ apagada: true, lancamentos_movidos: 3, compromissos_movidos: 1 });
    expect(String(r.body.mensagem)).toContain("3 lançamentos foram movidos");
    expect(String(r.body.mensagem)).toContain("nenhum lançamento foi apagado");
  });

  test("destino por nome em dois grupos pede o id; destino inexistente não chega ao banco de escrita", async () => {
    const { deps, calls } = fake({ finan_agent_referencias: () => referencias });
    await expect(agentApagarCategoria(deps, "k", U1, "manutencao")).rejects.toMatchObject({ codigo: "destino_ambiguo" });
    await expect(agentApagarCategoria(deps, "k", U1, "nao existe")).rejects.toMatchObject({ status: 404, codigo: "destino_nao_encontrado" });
    expect(calls.some((c) => c.fn === "finan_agent_apagar_categoria")).toBe(false);
  });

  test("sem lançamentos: apaga e diz que não tinha lançamentos", async () => {
    const { deps, calls } = fake({
      finan_agent_apagar_categoria: () => ok({ ok: true, apagada: true, categoria: { id: U1, nome: "Temporária", grupo: "essencial" }, destino: null, lancamentos_movidos: 0 }),
    });
    const r = await agentApagarCategoria(deps, "k", U1, undefined);
    expect(calls[0].args.p_dados).toEqual({});
    expect(String(r.body.mensagem)).toContain("não tinha lançamentos");
  });

  test("destino incompatível, forma de pagamento como destino e categoria protegida: 422", async () => {
    for (const codigo of ["destino_incompativel", "categoria_protegida", "destino_invalido"]) {
      const { deps } = fake({ finan_agent_apagar_categoria: () => ok({ ok: false, codigo, mensagem: "m" }) });
      await expect(agentApagarCategoria(deps, "k", U1, U2)).rejects.toMatchObject({ status: 422, codigo });
    }
  });

  test("chave 'só consultar' não apaga (403) e assinatura inativa bloqueia", async () => {
    const a = fake({ finan_agent_apagar_categoria: () => erroPg("42501", "escopo_insuficiente") });
    await expect(agentApagarCategoria(a.deps, "k", U1, null)).rejects.toMatchObject({ status: 403 });
    const b = fake({ finan_agent_apagar_categoria: () => erroPg("42501", "assinatura_inativa") });
    await expect(agentApagarCategoria(b.deps, "k", U1, null)).rejects.toMatchObject({ codigo: "assinatura_inativa" });
  });
});

// ---------------------------------------------------------------------------
// Critério de aceite: o assistente cria "Manutenção pessoal", lança um gasto nela e depois
// renomeia, tudo pela integração, sem ninguém abrir o programa.
// ---------------------------------------------------------------------------
describe("critério de aceite: criar, lançar e renomear só pela integração", () => {
  function bancoComEstado() {
    const rows = rowsDezembro();
    const categorias: any[] = rows.categorias.map((c: any) => ({ ...c }));
    const transacoes: any[] = [];
    let seq = 0;
    const handlers: Record<string, Handler> = {
      finan_agent_referencias: () => ok({ categorias: categorias.map(({ id, nome, grupo }) => ({ id, nome, grupo })), cartoes: rows.cartoes }),
      finan_agent_criar_categoria: (a) => {
        const nova = { id: `00000000-0000-4000-8000-00000000000${++seq}`, nome: a.p_dados.nome, grupo: a.p_dados.grupo };
        categorias.push(nova);
        return ok({ ok: true, criada: true, categoria: nova });
      },
      finan_agent_renomear_categoria: (a) => {
        const c = categorias.find((x) => x.id === a.p_id)!;
        c.nome = a.p_dados.nome;
        return ok({ ok: true, alterada: true, lancamentos: transacoes.filter((t) => t.categoria_id === c.id).length, categoria: { id: c.id, nome: c.nome, grupo: c.grupo } });
      },
      finan_agent_criar_lancamento: (a) => {
        const d = a.p_dados;
        const t = { id: `t-${transacoes.length + 1}`, ano: 2026, mes: 12, data: d.data, tipo: d.tipo, categoria_id: d.categoria_id, descricao: d.descricao, valor: d.valor, forma_pagamento: d.forma_pagamento, prox_mes: false, observacao: null, origem: "agente" };
        transacoes.push(t);
        return ok({ ok: true, criado: true, lancamento: t, avisos: [] });
      },
      finan_agent_snapshot: () => ok({ ...rows, categorias: categorias.map((c) => ({ ...c })), transacoes: [...rows.transacoes, ...transacoes] }),
    };
    return { handlers, categorias, transacoes };
  }

  test("categoria nova aparece, recebe um gasto e o renomear não perde nada", async () => {
    const banco = bancoComEstado();
    const { deps, calls } = fake(banco.handlers);

    const criada = await agentCriarCategoria(deps, "ffk_x", { nome: "Manutenção pessoal", grupo: "nao_essencial" });
    expect(criada.status).toBe(201);
    const id = (criada.body.categoria as any).id;

    const gasto = await agentCriarLancamento(
      deps,
      "ffk_x",
      { tipo: "saida", valor: 80, categoria: "manutencao pessoal", descricao: "Corte de cabelo", forma_pagamento: "Pix", data: "2026-12-15" },
      "wa-1",
    );
    expect(gasto.status).toBe(201);
    expect(calls.find((c) => c.fn === "finan_agent_criar_lancamento")!.args.p_dados.categoria_id).toBe(id);
    expect((gasto.body.lancamento as any).categoria.nome).toBe("Manutenção pessoal");

    const ren = await agentRenomearCategoria(deps, "ffk_x", "Manutenção pessoal", { nome: "Cuidados pessoais" });
    expect((ren.body.categoria as any).nome).toBe("Cuidados pessoais");
    expect(ren.body.lancamentos).toBe(1);

    // O lançamento continua na mesma categoria, agora com o nome novo, e o nome antigo não resolve mais.
    const segundo = await agentCriarLancamento(
      deps,
      "ffk_x",
      { tipo: "saida", valor: 20, categoria: "cuidados pessoais", descricao: "Barba", forma_pagamento: "Pix", data: "2026-12-16" },
      "wa-2",
    );
    expect(calls.filter((c) => c.fn === "finan_agent_criar_lancamento")[1].args.p_dados.categoria_id).toBe(id);
    expect((segundo.body.lancamento as any).categoria.nome).toBe("Cuidados pessoais");
    await expect(
      agentCriarLancamento(deps, "ffk_x", { tipo: "saida", valor: 1, categoria: "manutencao pessoal", descricao: "x", forma_pagamento: "Pix" }),
    ).rejects.toMatchObject({ codigo: "categoria_nao_encontrada" });
    expect(banco.transacoes).toHaveLength(2);
  });
});

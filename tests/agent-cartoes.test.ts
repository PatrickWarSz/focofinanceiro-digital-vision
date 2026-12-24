import { describe, expect, test } from "bun:test";
import type { AgentDeps, RpcResult } from "../src/lib/agent/core";
import {
  agentAjustarFaturaInicial,
  agentApagarPagamentoFatura,
  agentCartoes,
  agentCriarCartao,
  agentEditarCartao,
  agentRegistrarPagamentoFatura,
  localizarCartao,
} from "../src/lib/agent/cartoes";
import { tratarMensagemMcp } from "../src/lib/agent/mcp";
import { limiteDoCartao } from "../src/lib/finance/cartoes";
import { aplicarPagamentosFatura, planejarNovoTotalPago, possiveisPagamentosJaLancados, somaPagamentos } from "../src/lib/finance/faturas";
import { buildFinanceStateFromRows } from "../src/lib/finance/rows";
import { monthSummary } from "../src/lib/finance/summary";
import { rowsDezembro } from "./agent-fixtures";

const ok = (data: unknown): RpcResult => ({ data, error: null });
const erroPg = (code: string, message: string): RpcResult => ({ data: null, error: { code, message } });
type Handler = (args: Record<string, any>) => RpcResult;
const CARD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CARD2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function linhas(extra: Record<string, unknown>[] = [], extras: Record<string, unknown> = {}) {
  const rows: any = rowsDezembro(extra);
  rows.cartoes = [
    { id: CARD, nome: "Cartão Teste", dia_fechamento: 10, dia_vencimento: 17, limite: "3000" },
    { id: CARD2, nome: "Cartão Azul", dia_fechamento: null, dia_vencimento: null, limite: null },
  ];
  rows.fatura_inicial = [{ card_id: CARD, ano: 2026, mes: 12, valor: "100" }];
  rows.transacoes = rows.transacoes.map((t: any) => (t.card_id ? { ...t, card_id: CARD } : t));
  Object.assign(rows, extras);
  return rows;
}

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
const escritas = (calls: { fn: string }[]) =>
  calls.filter((c) => /criar_cartao|editar_cartao|registrar_pagamento|apagar_pagamento|ajustar_fatura/.test(c.fn));

/** Banco falso com estado para pagamentos de fatura. */
function banco(extraTransacoes: Record<string, unknown>[] = [], pagamentosIniciais: any[] = [], faturasLegado: any[] = []) {
  const rows = linhas(extraTransacoes, { faturas: faturasLegado });
  const ledger: any[] = [...pagamentosIniciais];
  let seq = 0;
  const handlers: Record<string, Handler> = {
    finan_agent_snapshot: () => ok(JSON.parse(JSON.stringify(rows))),
    finan_agent_transferencias: () => ok([]),
    finan_agent_referencias: () => ok({ categorias: [], cartoes: rows.cartoes.map((c: any) => ({ id: c.id, nome: c.nome })) }),
    finan_agent_fatura_pagamentos: () => ok(JSON.parse(JSON.stringify(ledger))),
    finan_agent_registrar_pagamento_fatura: (a) => {
      const d = a.p_dados;
      const existente = d.idempotency_key ? ledger.find((p) => p.idem === d.idempotency_key) : null;
      if (existente) return ok({ ok: true, criado: false, pagamento: { ...existente }, avisos: [] });
      const novo = { id: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`, card_id: a.p_card, ano: d.ano, mes: d.mes, data: d.data ?? "2026-12-20", valor: d.valor, origem: "agente", idem: d.idempotency_key };
      ledger.push(novo);
      return ok({ ok: true, criado: true, pagamento: { ...novo }, avisos: [] });
    },
    finan_agent_apagar_pagamento_fatura: (a) => {
      const i = ledger.findIndex((p) => p.id === a.p_id && p.card_id === a.p_card);
      if (i < 0) return ok({ ok: false, codigo: "pagamento_nao_encontrado", mensagem: "Pagamento não encontrado para este cartão." });
      const [p] = ledger.splice(i, 1);
      return ok({ ok: true, apagado: true, pagamento: { ...p } });
    },
  };
  return { rows, ledger, ...fake(handlers) };
}

describe("rows: o cartão chega completo à API (igual à tela)", () => {
  test("fechamento, vencimento e limite são lidos; nulos continuam nulos", () => {
    const s = buildFinanceStateFromRows(2026, linhas());
    expect(s.cartoes[0]).toMatchObject({ id: CARD, diaFechamento: 10, diaVencimento: 17, limite: 3000 });
    expect(s.cartoes[1]).toMatchObject({ diaFechamento: null, diaVencimento: null, limite: null });
  });
});

describe("regras compartilhadas de fatura: o pagamento conta UMA vez", () => {
  const base = (valorPago: number) => ({ cardId: CARD, valorPago });
  test("pago = valor antigo + pagamentos registrados; o valor antigo fica guardado como base", () => {
    const rows = linhas([], { faturas: [{ card_id: CARD, ano: 2026, mes: 12, valor_pago: "100" }] });
    rows.pagamentos_fatura = [
      { id: "p1", card_id: CARD, ano: 2026, mes: 12, data: "2026-12-11", valor: "140", origem: "agente" },
      { id: "p2", card_id: CARD, ano: 2026, mes: 12, data: "2026-12-15", valor: 10.5 },
    ];
    const inv = buildFinanceStateFromRows(2026, rows).meses.DEZ.invoices.find((i) => i.cardId === CARD)!;
    expect(inv.valorPago).toBe(250.5);
    expect(inv.valorBase).toBe(100);
    expect(inv.pagamentos?.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(somaPagamentos(inv)).toBe(150.5);
  });
  test("mês só com pagamentos registrados cria a fatura paga (sem valor antigo)", () => {
    const rows = linhas();
    rows.pagamentos_fatura = [{ id: "p1", card_id: CARD, ano: 2026, mes: 11, data: "2026-11-20", valor: 80 }];
    const inv = buildFinanceStateFromRows(2026, rows).meses.NOV.invoices.find((i) => i.cardId === CARD)!;
    expect(inv).toMatchObject({ valorPago: 80, valorBase: 0 });
  });
  test("as DUAS formas de registrar o mesmo pagamento dão as MESMAS saídas do mês (nunca somam em dobro)", () => {
    const antigo = buildFinanceStateFromRows(2026, linhas([], { faturas: [{ card_id: CARD, ano: 2026, mes: 12, valor_pago: "240" }] }));
    const novo = linhas();
    novo.pagamentos_fatura = [{ id: "p1", card_id: CARD, ano: 2026, mes: 12, data: "2026-12-11", valor: 240 }];
    const registro = buildFinanceStateFromRows(2026, novo);
    const misto = linhas([], { faturas: [{ card_id: CARD, ano: 2026, mes: 12, valor_pago: "100" }] });
    misto.pagamentos_fatura = [{ id: "p1", card_id: CARD, ano: 2026, mes: 12, data: "2026-12-11", valor: 140 }];
    const a = monthSummary(antigo, "DEZ"), b = monthSummary(registro, "DEZ"), c = monthSummary(buildFinanceStateFromRows(2026, misto), "DEZ");
    expect(b.saidaRealTotal).toBeCloseTo(a.saidaRealTotal, 2);
    expect(c.saidaRealTotal).toBeCloseTo(a.saidaRealTotal, 2);
    const semPagamento = monthSummary(buildFinanceStateFromRows(2026, linhas()), "DEZ");
    expect(b.saidaRealTotal - semPagamento.saidaRealTotal).toBeCloseTo(240, 2);
  });
  test("novo total digitado na tabela: o antigo ajusta e os registros ficam; abaixo dos registros é recusado", () => {
    const inv = { pagamentos: [{ id: "a", data: "2026-12-01", valor: 140 }, { id: "b", data: "2026-12-02", valor: 10 }] };
    expect(planejarNovoTotalPago(inv, 300)).toEqual({ ok: true, valorBase: 150 });
    expect(planejarNovoTotalPago(inv, 150)).toEqual({ ok: true, valorBase: 0 });
    const r: any = planejarNovoTotalPago(inv, 100);
    expect(r.ok).toBe(false);
    expect(r.minimo).toBe(150);
    expect(r.mensagem).toContain("apague um dos pagamentos");
    expect(planejarNovoTotalPago(undefined, 99.9)).toEqual({ ok: true, valorBase: 99.9 });
  });
  test("aplicar pagamentos em mês sem cartão conhecido ou mês inválido não quebra", () => {
    const meses: any = buildFinanceStateFromRows(2026, linhas()).meses;
    expect(() => aplicarPagamentosFatura(meses, [{ id: "x", card_id: "nao-existe", ano: 2026, mes: 12, data: "2026-12-01", valor: 5 }])).not.toThrow();
    expect(() => aplicarPagamentosFatura(meses, undefined)).not.toThrow();
  });
});

describe("pagamento que já existe como lançamento (o caso de 19/12)", () => {
  const lanc = (o: Record<string, unknown> = {}) => ({ id: "x1", ano: 2026, mes: 12, data: "2026-12-11", tipo: "saida", categoria_id: "c-mercado", descricao: "Pagamento fatura Cartão Teste", valor: "240", forma_pagamento: "Pix", prox_mes: false, ...o });
  test("detecta lançamento à vista com o mesmo valor falando em fatura ou no nome do cartão", () => {
    const s = buildFinanceStateFromRows(2026, linhas([lanc()]));
    expect(possiveisPagamentosJaLancados(s, "DEZ", CARD, 240).map((l) => l.id)).toEqual(["x1"]);
    expect(possiveisPagamentosJaLancados(s, "DEZ", CARD, 241)).toEqual([]);
    const soNome = buildFinanceStateFromRows(2026, linhas([lanc({ descricao: "cartao teste dezembro" })]));
    expect(possiveisPagamentosJaLancados(soNome, "DEZ", CARD, 240)).toHaveLength(1);
    const outro = buildFinanceStateFromRows(2026, linhas([lanc({ descricao: "Supermercado" })]));
    expect(possiveisPagamentosJaLancados(outro, "DEZ", CARD, 240)).toEqual([]);
  });
  test("compra no cartão e entrada não contam; só o mesmo mês em que o pagamento conta", () => {
    const s = buildFinanceStateFromRows(2026, linhas([lanc({ id: "c1", card_id: CARD }), lanc({ id: "e1", tipo: "entrada" })]));
    expect(possiveisPagamentosJaLancados(s, "DEZ", CARD, 240)).toEqual([]);
    const nov = buildFinanceStateFromRows(2026, linhas([lanc({ id: "n1", mes: 11, data: "2026-11-20" })]));
    expect(possiveisPagamentosJaLancados(nov, "NOV", CARD, 240).map((l) => l.id)).toEqual(["n1"]);
    expect(possiveisPagamentosJaLancados(nov, "DEZ", CARD, 240)).toEqual([]);
  });
});

describe("localizar cartão", () => {
  const C = [{ id: CARD, nome: "Cartão Teste" }, { id: CARD2, nome: "Cartão Azul" }];
  test("por id, por nome sem acento/caixa, por pedaço único; ambíguo e inexistente", () => {
    expect((localizarCartao(CARD, C) as any).cartao.nome).toBe("Cartão Teste");
    expect((localizarCartao("CARTAO teste", C) as any).cartao.id).toBe(CARD);
    expect((localizarCartao("azul", C) as any).cartao.id).toBe(CARD2);
    expect(localizarCartao("cartao", C)).toMatchObject({ ok: false, status: 422, codigo: "cartao_ambiguo" });
    expect(localizarCartao("xyz", C)).toMatchObject({ ok: false, status: 404, codigo: "cartao_nao_encontrado" });
    expect(localizarCartao("cccccccc-cccc-4ccc-8ccc-cccccccccccc", C)).toMatchObject({ status: 404 });
    expect(localizarCartao("  ", C)).toMatchObject({ status: 400 });
  });
});

describe("GET /cartoes", () => {
  test("limite, fatura e fatura anterior com os números da tela", async () => {
    const b = banco();
    const r: any = (await agentCartoes(b.deps, "k", "2026-12")).body;
    const c = r.cartoes[0];
    expect(c).toMatchObject({ id: CARD, nome: "Cartão Teste", dia_fechamento: 10, dia_vencimento: 17, limite_total: 3000, limite_usado: 50, limite_disponivel: 2950, percentual_uso: 2 });
    expect(c.fatura).toMatchObject({ periodo: "2026-12", fatura_anterior: 100, compras_do_mes: 50, pago: 0, restante_anterior: 100, total_em_aberto: 150, pagamentos: [] });
    expect(c.mes_anterior).toMatchObject({ periodo: "2026-11", pago: 0, restante_anterior: 0 });
    expect(r.cartoes[1]).toMatchObject({ limite_total: null, limite_disponivel: null, dia_fechamento: null });
    // mesma conta da tela
    const estado = buildFinanceStateFromRows(2026, linhas());
    expect(limiteDoCartao(estado, "DEZ", CARD)).toMatchObject({ limite_usado: 50, limite_disponivel: 2950 });
    expect(r.nota_limite).toContain("mesma conta da tela");
  });
  test("janeiro não tem fatura anterior no estado; mês inválido é recusado", async () => {
    const r: any = (await agentCartoes(banco().deps, "k", "2026-01")).body;
    expect(r.cartoes[0].mes_anterior).toBeNull();
    await expect(agentCartoes(banco().deps, "k", "xx")).rejects.toMatchObject({ status: 400 });
  });
});

describe("POST/PATCH /cartoes", () => {
  test("criar: só o nome basta, texto de limite do jeito da tela, e 201", async () => {
    const { deps, calls } = fake({ finan_agent_criar_cartao: (a) => ok({ ok: true, criado: true, cartao: { id: CARD, ...a.p_dados } }) });
    const r = await agentCriarCartao(deps, "k", { nome: " Cartão Roxo ", dia_fechamento: 3, dia_vencimento: 10, limite: "2.500,50" });
    expect(r.status).toBe(201);
    expect(calls[0].args.p_dados).toEqual({ nome: "Cartão Roxo", dia_fechamento: 3, dia_vencimento: 10, limite: 2500.5 });
    const so = fake({ finan_agent_criar_cartao: () => ok({ ok: true, cartao: {} }) });
    await agentCriarCartao(so.deps, "k", { nome: "Só nome" });
    expect(so.calls[0].args.p_dados).toEqual({ nome: "Só nome" });
  });
  test("criar/editar: dia, limite e nome inválidos são recusados antes do banco (400)", async () => {
    const { deps, calls } = fake({});
    for (const ruim of [{}, { nome: "" }, { nome: "X".repeat(61) }, { nome: "A", dia_fechamento: 0 }, { nome: "A", dia_vencimento: 32 }, { nome: "A", dia_vencimento: 1.5 }, { nome: "A", dia_fechamento: "5" }, { nome: "A", limite: 0 }, { nome: "A", limite: -3 }, { nome: "A", limite: "abc" }, { nome: "A", limite: 10.555 }]) {
      await expect(agentCriarCartao(deps, "k", ruim)).rejects.toMatchObject({ status: 400, codigo: "requisicao_invalida" });
    }
    await expect(agentEditarCartao(deps, "k", CARD, {})).rejects.toMatchObject({ status: 400 });
    await expect(agentEditarCartao(deps, "k", CARD, { dia_fechamento: 99 })).rejects.toMatchObject({ status: 400 });
    expect(calls).toHaveLength(0);
  });
  test("criar duplicado: 409 com o cartão que já existe", async () => {
    const { deps } = fake({ finan_agent_criar_cartao: () => ok({ ok: false, codigo: "cartao_duplicado", mensagem: "Já existe", cartao: { id: CARD, nome: "Cartão Teste" } }) });
    const e: any = await agentCriarCartao(deps, "k", { nome: "cartao teste" }).catch((x) => x);
    expect(e).toMatchObject({ status: 409, codigo: "cartao_duplicado" });
    expect(e.extra.cartao.id).toBe(CARD);
  });
  test("editar por nome: resolve o id, manda só o que mudou e null limpa", async () => {
    const b = banco();
    b.deps.rpc = ((orig) => async (fn: string, a: any) => (fn === "finan_agent_editar_cartao" ? (b.calls.push({ fn, args: a }), ok({ ok: true, cartao: { id: a.p_id } })) : orig(fn, a)))(b.deps.rpc);
    const r: any = await agentEditarCartao(b.deps, "k", "cartao teste", { dia_fechamento: 12, limite: null });
    const w = b.calls.find((c) => c.fn === "finan_agent_editar_cartao")!;
    expect(w.args.p_id).toBe(CARD);
    expect(w.args.p_dados).toEqual({ dia_fechamento: 12, limite: null });
    expect(r.body.alterado).toBe(true);
  });
  test("'só consultar' e assinatura inativa: 403 nas operações de cartão", async () => {
    for (const msg of ["escopo_insuficiente", "assinatura_inativa"]) {
      const f = fake({ finan_agent_criar_cartao: () => erroPg("42501", msg), finan_agent_editar_cartao: () => erroPg("42501", msg) });
      await expect(agentCriarCartao(f.deps, "k", { nome: "X" })).rejects.toMatchObject({ status: 403, codigo: msg });
      await expect(agentEditarCartao(f.deps, "k", CARD, { limite: 5 })).rejects.toMatchObject({ status: 403 });
    }
  });
});

describe("POST/DELETE /cartoes/{}/pagamentos: um registro só, em todos os caminhos", () => {
  test("pagamento parcial: baixa o restante e as saídas do mês sobem UMA vez", async () => {
    const b = banco();
    const antes: any = (await agentCartoes(b.deps, "k", "2026-12")).body;
    const r = await agentRegistrarPagamentoFatura(b.deps, "k", "Cartão Teste", { valor: 60, mes: "2026-12", data: "2026-12-11", idempotency_key: "w1" });
    const corpo: any = r.body;
    expect(r.status).toBe(201);
    expect(escritas(b.calls)[0].args).toMatchObject({ p_card: CARD, p_dados: { ano: 2026, mes: 12, valor: 60, data: "2026-12-11", idempotency_key: "w1" } });
    expect(corpo.cartao.fatura).toMatchObject({ fatura_anterior: 100, pago: 60, restante_anterior: 40, total_em_aberto: 90 });
    expect(corpo.cartao.fatura.pagamentos).toHaveLength(1);
    const saidaAntes = antes.cartoes ? monthSummary(buildFinanceStateFromRows(2026, linhas()), "DEZ").saidaRealTotal : 0;
    expect(corpo.resumo_mes.saida_real_total).toBeCloseTo(saidaAntes + 60, 2);
    expect(corpo.nota).toContain("conta UMA vez");
  });
  test("repetir a mesma mensagem (mesma chave) não duplica: 200 e o mesmo total", async () => {
    const b = banco();
    await agentRegistrarPagamentoFatura(b.deps, "k", CARD, { valor: 60, mes: "2026-12", idempotency_key: "w1" });
    const r = await agentRegistrarPagamentoFatura(b.deps, "k", CARD, { valor: 60, mes: "2026-12", idempotency_key: "w1" });
    expect(r.status).toBe(200);
    expect((r.body as any).criado).toBe(false);
    expect((r.body as any).cartao.fatura.pago).toBe(60);
    expect(b.ledger).toHaveLength(1);
  });
  test("apagar e registrar de novo: volta e conta de novo UMA vez (nunca 120)", async () => {
    const b = banco();
    const p: any = (await agentRegistrarPagamentoFatura(b.deps, "k", CARD, { valor: 60, mes: "2026-12", idempotency_key: "w1" })).body;
    const apagado: any = (await agentApagarPagamentoFatura(b.deps, "k", CARD, p.pagamento.id)).body;
    expect(apagado.apagado).toBe(true);
    expect(apagado.cartao.fatura).toMatchObject({ pago: 0, restante_anterior: 100, total_em_aberto: 150, pagamentos: [] });
    const semPago = monthSummary(buildFinanceStateFromRows(2026, linhas()), "DEZ").saidaRealTotal;
    expect(apagado.resumo_mes.saida_real_total).toBeCloseTo(semPago, 2);
    const de_novo: any = (await agentRegistrarPagamentoFatura(b.deps, "k", CARD, { valor: 60, mes: "2026-12", idempotency_key: "w2" })).body;
    expect(de_novo.cartao.fatura.pago).toBe(60);
    expect(de_novo.resumo_mes.saida_real_total).toBeCloseTo(semPago + 60, 2);
  });
  test("o pago antigo (digitado na tabela) soma com o novo registro, sem duplicar", async () => {
    const b = banco([], [], [{ card_id: CARD, ano: 2026, mes: 12, valor_pago: "100" }]);
    const r: any = (await agentRegistrarPagamentoFatura(b.deps, "k", CARD, { valor: 50, mes: "2026-12", idempotency_key: "w1" })).body;
    expect(r.cartao.fatura.pago).toBe(150);
    expect(r.cartao.fatura.pago_sem_registro_individual).toBe(100);
    expect(r.cartao.fatura.restante_anterior).toBe(0);
    expect(r.cartao.fatura.pago_a_mais).toBe(50);
  });
  test("lançamento comum que já é este pagamento: recusa (409) e NÃO registra nada", async () => {
    const lanc = { id: "x1", ano: 2026, mes: 12, data: "2026-12-11", tipo: "saida", categoria_id: "c-mercado", descricao: "Pagamento fatura Cartão Teste", valor: "60", forma_pagamento: "Pix", prox_mes: false };
    const b = banco([lanc]);
    const e: any = await agentRegistrarPagamentoFatura(b.deps, "k", CARD, { valor: 60, mes: "2026-12", idempotency_key: "w1" }).catch((x) => x);
    expect(e).toMatchObject({ status: 409, codigo: "possivel_pagamento_ja_lancado" });
    expect(e.message).toContain("Nada foi registrado");
    expect(e.message).toContain("11/12");
    expect(e.extra.lancamentos[0].id).toBe("x1");
    expect(escritas(b.calls)).toHaveLength(0);
    const ok2: any = await agentRegistrarPagamentoFatura(b.deps, "k", CARD, { valor: 60, mes: "2026-12", idempotency_key: "w1", confirmar_duplicidade: true });
    expect(ok2.status).toBe(201);
    expect(escritas(b.calls)).toHaveLength(1);
  });
  test("valor maior que o restante avisa; mês omitido = mês da data (ou o atual); chave do cabeçalho vale", async () => {
    const b = banco();
    const r: any = (await agentRegistrarPagamentoFatura(b.deps, "k", CARD, { valor: 999 }, "do-header")).body;
    expect(r.avisos).toContain("pagamento_maior_que_o_restante");
    expect(escritas(b.calls)[0].args.p_dados).toMatchObject({ ano: 2026, mes: 12, idempotency_key: "do-header" });
    expect(r.cartao.fatura.pago_a_mais).toBe(899);
    const c = banco();
    await agentRegistrarPagamentoFatura(c.deps, "k", CARD, { valor: 10, data: "2026-11-30" });
    expect(escritas(c.calls)[0].args.p_dados).toMatchObject({ ano: 2026, mes: 11, data: "2026-11-30" });
    const d = banco();
    await agentRegistrarPagamentoFatura(d.deps, "k", CARD, { valor: 10, data: "2026-11-30", mes: "2026-12" });
    expect(escritas(d.calls)[0].args.p_dados).toMatchObject({ mes: 12, data: "2026-11-30" });
  });
  test("entradas inválidas: 400 antes do banco", async () => {
    const b = banco();
    for (const ruim of [{}, { valor: 0 }, { valor: -1 }, { valor: "abc" }, { valor: 10, mes: "dezembro" }, { valor: 10, mes: "2026-13" }, { valor: 10, data: "2026-02-31" }, { valor: 10, confirmar_duplicidade: "sim" }]) {
      await expect(agentRegistrarPagamentoFatura(b.deps, "k", CARD, ruim)).rejects.toMatchObject({ status: 400, codigo: "requisicao_invalida" });
    }
    expect(escritas(b.calls)).toHaveLength(0);
  });
  test("cartão inexistente: 404; permissão e assinatura: 403; apagar com id ruim: 400", async () => {
    const b = banco();
    await expect(agentRegistrarPagamentoFatura(b.deps, "k", "nenhum", { valor: 1 })).rejects.toMatchObject({ status: 404, codigo: "cartao_nao_encontrado" });
    await expect(agentApagarPagamentoFatura(b.deps, "k", CARD, "nao-uuid")).rejects.toMatchObject({ status: 400 });
    const f = banco();
    f.deps.rpc = ((o) => async (fn: string, a: any) => (fn === "finan_agent_registrar_pagamento_fatura" ? erroPg("42501", "escopo_insuficiente") : o(fn, a)))(f.deps.rpc);
    await expect(agentRegistrarPagamentoFatura(f.deps, "k", CARD, { valor: 1, mes: "2026-12" })).rejects.toMatchObject({ status: 403 });
    const inexistente = await agentApagarPagamentoFatura(b.deps, "k", CARD, "99999999-9999-4999-8999-999999999999").catch((x) => x);
    expect(inexistente).toMatchObject({ status: 404, codigo: "pagamento_nao_encontrado" });
  });
});

describe("PUT /cartoes/{}/fatura-inicial/{periodo}", () => {
  test("grava, recalcula e avisa quando o valor não será usado (mês parte do anterior)", async () => {
    const b = banco();
    b.deps.rpc = ((o) => async (fn: string, a: any) => (fn === "finan_agent_ajustar_fatura_inicial" ? (b.calls.push({ fn, args: a }), ok({ ok: true, ano: 2026, mes: 12, valor: a.p_dados.valor, anterior: 100 })) : o(fn, a)))(b.deps.rpc);
    const r: any = (await agentAjustarFaturaInicial(b.deps, "k", "Cartão Teste", "2026-12", { valor: "1.500,00" })).body;
    expect(b.calls.find((c) => c.fn === "finan_agent_ajustar_fatura_inicial")!.args).toMatchObject({ p_card: CARD, p_dados: { ano: 2026, mes: 12, valor: 1500 } });
    expect(r).toMatchObject({ ajustado: true, anterior: 100 });
    expect(Array.isArray(r.avisos)).toBe(true);
  });
  test("valor negativo, texto, ausente e mês inválido são recusados (400)", async () => {
    const b = banco();
    for (const ruim of [{}, { valor: -1 }, { valor: "abc" }, { valor: "" }, { valor: 10.555 }]) {
      await expect(agentAjustarFaturaInicial(b.deps, "k", CARD, "2026-12", ruim)).rejects.toMatchObject({ status: 400 });
    }
    await expect(agentAjustarFaturaInicial(b.deps, "k", CARD, "2026-13", { valor: 1 })).rejects.toMatchObject({ status: 400 });
    expect(escritas(b.calls)).toHaveLength(0);
  });
});

describe("MCP: cartões", () => {
  const msg = (name: string, args: Record<string, unknown>) => ({ jsonrpc: "2.0" as const, id: 1, method: "tools/call", params: { name, arguments: args } });
  const texto = (r: any) => JSON.parse(r.result.content[0].text);
  test("ferramentas, schema e dicas de ação destrutiva", async () => {
    const r: any = await tratarMensagemMcp(banco().deps, "k", { jsonrpc: "2.0", id: 1, method: "tools/list" });
    const por = (n: string) => r.result.tools.find((t: any) => t.name === n);
    expect(por("listar_cartoes").annotations.readOnlyHint).toBe(true);
    expect(por("criar_cartao").inputSchema.required).toEqual(["nome"]);
    expect(por("registrar_pagamento_fatura").inputSchema.required).toEqual(["cartao", "valor", "idempotency_key"]);
    expect(por("registrar_pagamento_fatura").description).toContain("NÃO lance o mesmo pagamento também como lançamento comum");
    for (const n of ["editar_cartao", "apagar_pagamento_fatura", "ajustar_fatura_inicial"]) expect(por(n).annotations.destructiveHint).toBe(true);
    expect(por("registrar_pagamento_fatura").annotations.destructiveHint).toBe(false);
  });
  test("registrar, listar e apagar pagamento pelo MCP, com a regra de duplicidade valendo também", async () => {
    const b = banco();
    const c = texto(await tratarMensagemMcp(b.deps, "k", msg("registrar_pagamento_fatura", { cartao: "Cartão Teste", valor: 60, mes: "2026-12", idempotency_key: "m1" })));
    expect(c).toMatchObject({ ok: true, criado: true });
    expect(c.cartao.fatura.pago).toBe(60);
    const l = texto(await tratarMensagemMcp(b.deps, "k", msg("listar_cartoes", { periodo: "2026-12" })));
    expect(l.cartoes[0].fatura.pagamentos).toHaveLength(1);
    const a = texto(await tratarMensagemMcp(b.deps, "k", msg("apagar_pagamento_fatura", { cartao: CARD, id: c.pagamento.id })));
    expect(a).toMatchObject({ ok: true, apagado: true });
    expect(a.cartao.fatura.pago).toBe(0);
    const semCartao = texto(await tratarMensagemMcp(b.deps, "k", msg("registrar_pagamento_fatura", { valor: 1, idempotency_key: "x" })));
    expect(semCartao.codigo).toBe("requisicao_invalida");
    const dup = banco([{ id: "x1", ano: 2026, mes: 12, data: "2026-12-11", tipo: "saida", categoria_id: "c-mercado", descricao: "Fatura do cartão", valor: "60", forma_pagamento: "Pix", prox_mes: false }]);
    const r = await tratarMensagemMcp(dup.deps, "k", msg("registrar_pagamento_fatura", { cartao: CARD, valor: 60, mes: "2026-12", idempotency_key: "m2" })) as any;
    expect(r.result.isError).toBe(true);
    expect(texto(r).codigo).toBe("possivel_pagamento_ja_lancado");
  });
  test("criar_cartao, editar_cartao e ajustar_fatura_inicial", async () => {
    const f = fake({
      finan_agent_criar_cartao: (a) => ok({ ok: true, criado: true, cartao: { id: CARD, ...a.p_dados } }),
      finan_agent_editar_cartao: () => ok({ ok: true, cartao: { id: CARD } }),
      finan_agent_snapshot: () => ok(linhas()),
      finan_agent_referencias: () => ok({ categorias: [], cartoes: [{ id: CARD, nome: "Cartão Teste" }] }),
      finan_agent_ajustar_fatura_inicial: () => ok({ ok: true, valor: 10, anterior: null }),
    });
    expect(texto(await tratarMensagemMcp(f.deps, "k", msg("criar_cartao", { nome: "Novo", limite: 500 })))).toMatchObject({ ok: true, criado: true });
    expect(texto(await tratarMensagemMcp(f.deps, "k", msg("editar_cartao", { cartao: "Cartão Teste", limite: null })))).toMatchObject({ ok: true, alterado: true });
    expect(texto(await tratarMensagemMcp(f.deps, "k", msg("editar_cartao", { limite: 1 }))).codigo).toBe("requisicao_invalida");
    expect(texto(await tratarMensagemMcp(f.deps, "k", msg("ajustar_fatura_inicial", { cartao: CARD, periodo: "2026-12", valor: 10 })))).toMatchObject({ ok: true, ajustado: true });
  });
});

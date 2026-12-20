import { describe, expect, test } from "bun:test";
import { agentMe, agentMes, type AgentDeps } from "../src/lib/agent/core";
import { dividasOut } from "../src/lib/agent/ops";
import { mesCompleto, resumoDoMes } from "../src/lib/agent/month";
import { projetar12Meses } from "../src/lib/finance/calculations";
import { parcelaDoMes } from "../src/lib/finance/debts";
import { buildFinanceStateFromRows } from "../src/lib/finance/rows";
import { monthSummary } from "../src/lib/finance/summary";
import { FORMAS, rowsSerasa } from "../scripts/repro-dividas-dezembro";
import { rowsDezembro } from "./agent-fixtures";

const HOJE = new Date(2026, 11, 16); // 16/12/2026

const divida = (extra: Record<string, unknown>) => ({
  id: "d1", nome: "Dívida", valor_inicial: "1200", valor_atual: "1200", prazo_meses: null, min_mensal: null, ...extra,
});

/** Dezembro/2026 sem estimativas nem lançamentos: só a fatura do cartão (344,06) e as dívidas dadas. */
function estadoCom(snowball: Record<string, unknown>[], lancamentos: Record<string, unknown>[] = []) {
  const base = rowsDezembro();
  return buildFinanceStateFromRows(2026, {
    ...base,
    estimativas: [],
    transacoes: [],
    fatura_inicial: [{ card_id: base.cartoes[0].id, ano: 2026, mes: 12, valor: "344.06" }],
    snowball,
    dividas_lancamentos: lancamentos,
  } as typeof base);
}

describe("5 dívidas do Serasa (saldo total R$ 3.963,15), nenhuma com parcela em dezembro", () => {
  for (const forma of FORMAS) {
    describe(forma.nome, () => {
      const state = buildFinanceStateFromRows(2026, rowsSerasa(forma) as ReturnType<typeof rowsDezembro>);

      test("tela: dívidas estimadas = 0 e saldo sem o peso das dívidas", () => {
        const s = monthSummary(state, "DEZ");
        expect(s.dividasEstimado).toBe(0);
        expect(s.saidaEstimadaTotal).toBeCloseTo(344.06, 2);
        expect(s.saldoEstimado).toBeCloseTo(-344.06, 2);
      });

      test("API /mes e /me dão exatamente a mesma conta da tela", async () => {
        const deps: AgentDeps = {
          hoje: () => "2026-12-16",
          rpc: async (fn) =>
            fn === "finan_agent_me"
              ? { data: { chave: { escopos: ["read"] }, workspace: {} }, error: null }
              : fn === "finan_agent_transferencias"
                ? { data: [], error: null }
                : { data: rowsSerasa(forma), error: null },
        };
        const mes: any = (await agentMes(deps, "k".repeat(30), "2026-12")).body;
        const me: any = (await agentMe(deps, "k".repeat(30))).body;
        expect(mes.resumo.dividas_estimada).toBe(0);
        expect(mes.resumo.saida_estimada_total).toBe(344.06);
        expect(mes.resumo.saldo_estimado).toBe(-344.06);
        expect(me.mes_atual.resumo).toEqual(mes.resumo);
        expect(mes.resumo).toEqual(resumoDoMes(state, "DEZ"));
      });

      test("cada dívida: parcela_estimada 0, saldo total continua visível (Bola de Neve)", () => {
        const m: any = mesCompleto(state, "DEZ");
        expect(m.dividas_a_pagar).toHaveLength(5);
        expect(m.dividas_a_pagar.every((d: any) => d.parcela_estimada === 0)).toBe(true);
        expect(m.dividas_a_pagar.reduce((a: number, d: any) => a + d.saldo_atual, 0)).toBeCloseTo(3963.15, 2);
        const lista: any = dividasOut(state, "2026-12");
        expect(lista.total_saldo_atual).toBe(3963.15);
        expect(lista.dividas.every((d: any) => d.parcela_estimada === 0)).toBe(true);
      });

      test("projeção anual: sem R$ 3.963,15/mês nas premissas nem nas saídas", () => {
        const p = projetar12Meses(state, HOJE);
        expect(p.premissas.dividasParcelas).toBe(0);
        expect(p.pontos.every((x) => x.saidas === 0)).toBe(true);
        expect(p.pontos.every((x) => (x.detalhes?.dividasParcelas ?? 0) === 0)).toBe(true);
      });
    });
  }
});

describe("parcelaDoMes", () => {
  const plano = (extra: Record<string, unknown>) =>
    buildFinanceStateFromRows(2026, { ...rowsDezembro(), snowball: [divida(extra)] } as ReturnType<typeof rowsDezembro>).snowball[0];

  test("com data de início: só nos meses do prazo", () => {
    const d = plano({ valor_inicial: "300", valor_atual: "300", prazo_meses: 3, data_inicio: "2026-11-10" });
    expect(parcelaDoMes(d, 2026, "OUT")).toBe(0);
    expect(parcelaDoMes(d, 2026, "NOV")).toBe(100);
    expect(parcelaDoMes(d, 2026, "DEZ")).toBe(100);
    expect(parcelaDoMes(d, 2027, "JAN")).toBe(100);
    expect(parcelaDoMes(d, 2027, "FEV")).toBe(0);
  });

  test("pagamento único com vencimento: conta só no mês dele (inclusive virada de ano)", () => {
    const d = plano({ valor_inicial: "500", valor_atual: "500", prazo_meses: 1, data_inicio: "2026-12-20" });
    expect(parcelaDoMes(d, 2026, "NOV")).toBe(0);
    expect(parcelaDoMes(d, 2026, "DEZ")).toBe(500);
    expect(parcelaDoMes(d, 2027, "JAN")).toBe(0);
  });

  test("sem prazo e com data: segue todo mês a partir do início", () => {
    const d = plano({ valor_inicial: "1000", valor_atual: "1000", min_mensal: "200", data_inicio: "2026-10-05" });
    expect(parcelaDoMes(d, 2026, "SET")).toBe(0);
    expect(parcelaDoMes(d, 2026, "OUT")).toBe(200);
    expect(parcelaDoMes(d, 2027, "MAR")).toBe(200);
  });

  test("sem data: parcela de verdade (12x) continua mensal; quitação única (prazo 1 ou mínimo = valor) vira 0", () => {
    expect(parcelaDoMes(plano({ prazo_meses: 12 }), 2026, "DEZ")).toBe(100);
    expect(parcelaDoMes(plano({ min_mensal: "200" }), 2026, "DEZ")).toBe(200);
    expect(parcelaDoMes(plano({ prazo_meses: 1 }), 2026, "DEZ")).toBe(0);
    expect(parcelaDoMes(plano({ min_mensal: "1200" }), 2026, "DEZ")).toBe(0);
  });

  test("a organizar e sem plano: 0", () => {
    expect(parcelaDoMes(plano({ a_organizar: true, prazo_meses: 12 }), 2026, "DEZ")).toBe(0);
    expect(parcelaDoMes(plano({}), 2026, "DEZ")).toBe(0);
  });
});

describe("estimado do mês com parcela definida", () => {
  test("parcela com vencimento em dezembro entra; a de outro mês não; o saldo nunca", () => {
    const state = estadoCom([
      divida({ id: "a", valor_inicial: "300", valor_atual: "300", prazo_meses: 3, data_inicio: "2026-12-10" }), // 100 em dez
      divida({ id: "b", valor_inicial: "900", valor_atual: "900", prazo_meses: 3, data_inicio: "2027-01-10" }), // começa em jan
      divida({ id: "c", valor_inicial: "2000", valor_atual: "2000", prazo_meses: 1 }), // à vista sem data
    ]);
    const s = monthSummary(state, "DEZ");
    expect(s.dividasEstimado).toBe(100);
    expect(s.saidaEstimadaTotal).toBeCloseTo(344.06 + 100, 2);
    expect(monthSummary(state, "JAN").dividasEstimado).toBe(0); // janeiro de 2026: antes do início de "b"
  });

  test("dívida quitada neste mesmo mês mantém a parcela do mês no estimado", () => {
    const state = estadoCom(
      [divida({ valor_inicial: "1200", valor_atual: "0", prazo_meses: 12 })],
      [{ id: "l1", divida_id: "d1", tipo: "pagamento", valor: "100", data_lancamento: "2026-12-05", criado_em: "2026-12-05T10:00:00Z" }],
    );
    expect(monthSummary(state, "DEZ").dividasEstimado).toBe(100);
    expect(monthSummary(state, "NOV").dividasEstimado).toBe(0); // quitada e sem pagamento em novembro
  });

  test("API e tela somam as mesmas parcelas por dívida", () => {
    const state = estadoCom([
      divida({ id: "a", valor_inicial: "300", valor_atual: "300", prazo_meses: 3, data_inicio: "2026-12-10" }),
      divida({ id: "e", valor_inicial: "2400", valor_atual: "2400", prazo_meses: 12 }),
      divida({ id: "c", valor_inicial: "2000", valor_atual: "2000", prazo_meses: 1 }),
    ]);
    const m: any = mesCompleto(state, "DEZ");
    const soma = m.dividas_a_pagar.reduce((a: number, d: any) => a + d.parcela_estimada, 0);
    expect(soma).toBe(300); // 100 + 200 + 0
    expect(m.resumo.dividas_estimada).toBe(soma);
    expect(monthSummary(state, "DEZ").dividasEstimado).toBe(soma);
  });
});

describe("projeção anual", () => {
  test("parcela de dívida só nos meses com vencimento e limitada ao saldo restante", () => {
    const state = estadoCom([
      divida({ valor_inicial: "300", valor_atual: "300", prazo_meses: 3, data_inicio: "2026-11-10" }), // jan/27 = última parcela
      divida({ id: "x", valor_inicial: "1000", valor_atual: "250", min_mensal: "200", data_inicio: "2027-02-10" }), // fev 200, mar 50
    ]);
    const p = projetar12Meses(state, HOJE);
    const porMes = Object.fromEntries(p.pontos.map((x) => [x.mes, x.detalhes!.dividasParcelas]));
    expect(porMes["Jan/27"]).toBe(100);
    expect(porMes["Fev/27"]).toBe(200);
    expect(porMes["Mar/27"]).toBe(50);
    expect(porMes["Abr/27"]).toBe(0);
    expect(p.premissas.dividasParcelas).toBe(350);
    expect(p.premissas.temBaseSuficiente).toBe(true);
  });
});

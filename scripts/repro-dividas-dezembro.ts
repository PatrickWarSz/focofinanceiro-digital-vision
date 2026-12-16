// Reproduz o cenário relatado: 5 dívidas do Serasa (saldo total R$ 3.963,15), nenhuma com parcela
// vencendo em dezembro/2026. Passa pelos mesmos handlers da API (/mes e /me) e pela projeção anual.
// Uso: bun run scripts/repro-dividas-dezembro.ts
import { agentMe, agentMes, type AgentDeps } from "../src/lib/agent/core";
import { projetar12Meses } from "../src/lib/finance/calculations";
import { buildFinanceStateFromRows } from "../src/lib/finance/rows";
import { monthSummary } from "../src/lib/finance/summary";
import { rowsDezembro } from "../tests/agent-fixtures";

const SALDOS = [1200.4, 980.75, 755.0, 612.3, 414.7]; // soma = 3963.15

type Forma = { nome: string; campos: (v: number) => Record<string, unknown> };
export const FORMAS: Forma[] = [
  { nome: "prazo_meses=1 (valor/1 = saldo)", campos: () => ({ prazo_meses: 1, min_mensal: null }) },
  { nome: "min_mensal = saldo, sem prazo", campos: (v) => ({ prazo_meses: null, min_mensal: String(v) }) },
  { nome: "prazo=1 e min_mensal = saldo", campos: (v) => ({ prazo_meses: 1, min_mensal: String(v) }) },
];

export function rowsSerasa(forma: Forma) {
  const base = rowsDezembro();
  return {
    ...base,
    estimativas: [],
    transacoes: [],
    fatura_inicial: [{ card_id: base.cartoes[0].id, ano: 2026, mes: 12, valor: "344.06" }],
    snowball: SALDOS.map((v, i) => ({
      id: `serasa-${i + 1}`, nome: `Serasa ${i + 1}`, valor_inicial: String(v), valor_atual: String(v),
      credor: "Serasa", negativada: true, ...forma.campos(v),
    })),
    dividas_lancamentos: [],
  };
}

const rowsDe = (f: Forma) => rowsSerasa(f);

async function api(f: Forma) {
  const deps: AgentDeps = {
    hoje: () => "2026-12-16",
    rpc: async (fn) => {
      if (fn === "finan_agent_me") return { data: { chave: { escopos: ["read"] }, workspace: {} }, error: null };
      if (fn === "finan_agent_snapshot") return { data: rowsDe(f), error: null };
      throw new Error(fn);
    },
  };
  const mes: any = (await agentMes(deps, "k".repeat(30), "2026-12")).body;
  const me: any = (await agentMe(deps, "k".repeat(30))).body;
  return { mes, me };
}

if (import.meta.main) {
  for (const f of FORMAS) {
    const { mes, me } = await api(f);
    const state = buildFinanceStateFromRows(2026, rowsDe(f));
    const proj = projetar12Meses(state);
    const r = mes.resumo;
    console.log(`\n=== Cenário: ${f.nome}`);
    console.log("/mes/2026-12  dividas_estimada      :", r.dividas_estimada);
    console.log("/mes/2026-12  saida_estimada_total  :", r.saida_estimada_total);
    console.log("/mes/2026-12  saldo_estimado        :", r.saldo_estimado);
    console.log("/me           dividas_estimada      :", me.mes_atual.resumo.dividas_estimada);
    console.log("/me           saldo_estimado        :", me.mes_atual.resumo.saldo_estimado);
    console.log("dividas_a_pagar parcelas            :", mes.dividas_a_pagar.map((d: any) => d.parcela_estimada).join(", "));
    console.log("tela (monthSummary) dividasEstimado :", monthSummary(state, "DEZ").dividasEstimado);
    console.log("projeção premissas dividasParcelas  :", proj.premissas.dividasParcelas, "| temBase:", proj.premissas.temBaseSuficiente);
    console.log("projeção saídas por ponto           :", proj.pontos.map((p) => `${p.mes}:${p.fonte[0]}:${p.saidas.toFixed(2)}`).join("  "));
  }
}

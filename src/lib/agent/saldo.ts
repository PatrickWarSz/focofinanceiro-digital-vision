import { z } from "zod";
import { monthKeyToNumber, periodoKey } from "../finance/monthMap";
import { parseDecimalBR } from "../finance/format";
import { parseInitialBalance } from "../finance/initial-balance";
import { AgentError, carregarEstado, chamar, falhaDoBanco, parsePeriodo, hojeBrasilia, type AgentDeps, type AgentResult } from "./core";
import { lerCorpo } from "./ops";
import { planejamentoDoMes, r2 } from "./month";
import { localizarCategoria } from "./categorias";
import type { CategoriaRef } from "./resolve";
import { monthSummary } from "../finance/summary";
import type { MonthKey } from "../finance/types";

// Saldo inicial do mês e planejamento (esperado por categoria) pela integração.
// Regras finais no banco: db/20261221_agent_saldo_inicial_planejamento.sql.
// O texto do saldo passa pelo MESMO parser da tela (parseInitialBalance).

const MAX = 999_999_999;
const duasCasas = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

/** Saldo inicial: número, texto ("-159,48") ou null (volta para "não informado"). Aceita negativo. */
export const saldoInicialSchema = z.object({
  valor: z
    .union([z.number(), z.string(), z.null()], {
      errorMap: () => ({ message: 'valor é obrigatório: um número em reais (pode ser negativo) ou null para voltar a "não informado"' }),
    })
    .transform((v, ctx): number | null => {
      if (v === null) return null;
      let n: number | null;
      if (typeof v === "number") {
        n = Number.isFinite(v) ? v : null;
      } else {
        if (!v.trim()) {
          ctx.addIssue({ code: "custom", message: 'valor vazio. Para limpar o saldo inicial envie null' });
          return z.NEVER;
        }
        n = parseInitialBalance(v);
      }
      if (n === null || Math.abs(n) > MAX) {
        ctx.addIssue({ code: "custom", message: "valor deve ser um número em reais, por exemplo -159.48" });
        return z.NEVER;
      }
      if (!duasCasas(n)) {
        ctx.addIssue({ code: "custom", message: "valor aceita no máximo 2 casas decimais" });
        return z.NEVER;
      }
      return Math.round(n * 100) / 100;
    }),
});

const esperadoSchema = z
  .union([z.number(), z.string()], { errorMap: () => ({ message: "estimado é obrigatório (zero limpa)" }) })
  .transform((v, ctx): number => {
    let n: number | null;
    if (typeof v === "number") n = Number.isFinite(v) ? v : null;
    else n = v.trim() ? parseDecimalBR(v) : null;
    if (n === null || n < 0 || n > MAX) {
      ctx.addIssue({ code: "custom", message: "estimado deve ser um valor em reais, zero ou maior (zero limpa)" });
      return z.NEVER;
    }
    if (!duasCasas(n)) {
      ctx.addIssue({ code: "custom", message: "estimado aceita no máximo 2 casas decimais" });
      return z.NEVER;
    }
    return Math.round(n * 100) / 100;
  });

export const planejamentoSchema = z.object({
  itens: z
    .array(
      z.object({
        categoria: z.string({ required_error: "categoria é obrigatória (nome ou id)" }).trim().min(1, "categoria é obrigatória (nome ou id)"),
        estimado: esperadoSchema,
      }),
      { required_error: "itens é obrigatório: lista de { categoria, estimado }", invalid_type_error: "itens deve ser uma lista" },
    )
    .min(1, "envie pelo menos uma categoria")
    .max(100, "no máximo 100 categorias por vez"),
});

const NOTA_NAO_INFORMADO =
  "O saldo inicial deste mês ainda não foi informado, então o saldo final mostrado considera zero. Pergunte ao usuário quanto havia na conta no dia 1; nunca invente esse valor.";
const NOTA_FORMULA = "Saldo final em caixa = saldo inicial + entradas reais - saídas reais do mês.";

function corpoDoSaldo(periodo: string, mes: MonthKey, state: Awaited<ReturnType<typeof carregarEstado>>) {
  const s = monthSummary(state, mes);
  const informado = s.saldoInicial !== null;
  return {
    periodo,
    informado,
    saldo_inicial: informado ? r2(s.saldoInicial as number) : null,
    saldo_real_mes: r2(s.saldoReal),
    saldo_final_real: r2(s.saldoFinalReal),
    nota: informado ? NOTA_FORMULA : NOTA_NAO_INFORMADO,
  };
}

export async function agentSaldoInicial(deps: AgentDeps, key: string, periodo?: string | null): Promise<AgentResult> {
  const p = periodo?.trim() || hojeBrasilia(deps).slice(0, 7);
  const { ano, mes } = parsePeriodo(p);
  const state = await carregarEstado(deps, key, ano);
  return { status: 200, body: corpoDoSaldo(p, mes, state) };
}

export async function agentAjustarSaldoInicial(deps: AgentDeps, key: string, periodo: string, corpo: unknown): Promise<AgentResult> {
  const { ano, mes } = parsePeriodo(periodo);
  const d = lerCorpo(saldoInicialSchema, corpo);
  const resp = await chamar<{ ok: boolean; saldo_inicial?: number | null; anterior?: number | null; informado?: boolean; alterado?: boolean }>(
    deps,
    "finan_agent_ajustar_saldo_inicial",
    { p_key: key, p_dados: { ano, mes: monthKeyToNumber(mes), valor: d.valor } },
  );
  if (!resp.ok) falhaDoBanco(resp);
  const base = {
    ajustado: true,
    alterado: !!resp.alterado,
    anterior: resp.anterior ?? null,
  };
  // Números novos do mês (melhor esforço: o ajuste já foi gravado).
  try {
    const state = await carregarEstado(deps, key, ano);
    return { status: 200, body: { ...base, ...corpoDoSaldo(periodo, mes, state) } };
  } catch {
    return { status: 200, body: { ...base, periodo, informado: resp.informado ?? d.valor !== null, saldo_inicial: resp.saldo_inicial ?? null } };
  }
}

export async function agentPlanejamento(deps: AgentDeps, key: string, periodo?: string | null): Promise<AgentResult> {
  const p = periodo?.trim() || hojeBrasilia(deps).slice(0, 7);
  const { ano, mes } = parsePeriodo(p);
  const state = await carregarEstado(deps, key, ano);
  return { status: 200, body: planejamentoDoMes(state, mes) };
}

export async function agentAjustarPlanejamento(deps: AgentDeps, key: string, periodo: string, corpo: unknown): Promise<AgentResult> {
  const { ano, mes } = parsePeriodo(periodo);
  const d = lerCorpo(planejamentoSchema, corpo);

  // Nome vira id pelo mesmo resolvedor das categorias; tudo ou nada: se um nome falhar, nada é gravado.
  let categorias: CategoriaRef[] | null = null;
  const itens: { categoria_id: string; estimado: number }[] = [];
  for (const [i, it] of d.itens.entries()) {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(it.categoria)) {
      itens.push({ categoria_id: it.categoria.toLowerCase(), estimado: it.estimado });
      continue;
    }
    categorias ??= (await chamar<{ categorias: CategoriaRef[] }>(deps, "finan_agent_referencias", { p_key: key })).categorias ?? [];
    const r = localizarCategoria(it.categoria, categorias);
    if (!r.ok) throw new AgentError(r.status, r.codigo, `Item ${i + 1}: ${r.mensagem}`, { ...(r.extra ?? {}), item: i + 1 });
    itens.push({ categoria_id: r.categoria.id, estimado: it.estimado });
  }

  const resp = await chamar<{ ok: boolean; itens?: Array<{ categoria_id: string; nome: string; grupo: string; anterior: number; estimado: number }> }>(
    deps,
    "finan_agent_ajustar_planejamento",
    { p_key: key, p_dados: { ano, mes: monthKeyToNumber(mes), itens } },
  );
  if (!resp.ok) falhaDoBanco(resp);

  const base = { ajustado: true, periodo: periodoKey(ano, mes), itens: resp.itens ?? [] };
  try {
    const state = await carregarEstado(deps, key, ano);
    return { status: 200, body: { ...base, resumo: planejamentoDoMes(state, mes).resumo } };
  } catch {
    return { status: 200, body: base };
  }
}

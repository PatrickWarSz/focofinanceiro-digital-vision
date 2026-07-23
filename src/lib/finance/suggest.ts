/**
 * Sugestões automáticas de estimativas mensais e detecção de recorrências.
 */

import type { FinanceState, MonthKey } from "./types";
import { MONTHS } from "./types";
import { monthSummary } from "./store";

export interface EstimativaSugerida {
  categoriaId: string;
  categoriaNome: string;
  grupo: "essenciais" | "naoEssenciais" | "entradas";
  estimadoAtual: number;
  mediaHistorica: number;
  mesesConsiderados: number;
}

/**
 * Baseado em até 3 meses anteriores, sugere estimados para categorias que
 * ainda estão em zero no mês alvo mas têm média > 0 no histórico.
 */
export function sugerirEstimados(state: FinanceState, mes: MonthKey): EstimativaSugerida[] {
  const idx = MONTHS.findIndex((m) => m.key === mes);
  if (idx < 0) return [];
  const anteriores = MONTHS.slice(Math.max(0, idx - 3), idx);
  if (anteriores.length === 0) return [];

  const md = state.meses[mes];
  const sugestoes: EstimativaSugerida[] = [];
  const grupos: {
    key: "essenciais" | "naoEssenciais" | "entradas";
    catGrupo: "essencial" | "nao_essencial" | "entrada";
  }[] = [
    { key: "essenciais", catGrupo: "essencial" },
    { key: "naoEssenciais", catGrupo: "nao_essencial" },
    { key: "entradas", catGrupo: "entrada" },
  ];

  for (const g of grupos) {
    const cats = state.categorias.filter((c) => c.grupo === g.catGrupo);
    for (const cat of cats) {
      const estimadoAtual = md[g.key].find((r) => r.categoriaId === cat.id)?.estimado ?? 0;
      if (estimadoAtual > 0) continue;

      const historico: number[] = [];
      for (const m of anteriores) {
        const s = monthSummary(state, m.key);
        const real = s.realPorCategoria(cat.id);
        if (real > 0) historico.push(real);
      }
      if (historico.length === 0) continue;
      const media = historico.reduce((a, b) => a + b, 0) / historico.length;
      // arredonda pra R$ 5 mais próximo
      const mediaArred = Math.round(media / 5) * 5;
      if (mediaArred > 0) {
        sugestoes.push({
          categoriaId: cat.id,
          categoriaNome: cat.nome,
          grupo: g.key,
          estimadoAtual,
          mediaHistorica: mediaArred,
          mesesConsiderados: historico.length,
        });
      }
    }
  }

  return sugestoes.sort((a, b) => b.mediaHistorica - a.mediaHistorica);
}

export interface RecurrenceCandidate {
  categoriaId: string;
  categoriaNome: string;
  descricao: string;
  valor: number;
  ocorrencias: number;
  tipo: "saida" | "entrada";
}

/**
 * Detecta descrições que aparecem em 2+ meses com valor parecido — candidatas
 * a virar recorrência.
 */
export function detectarRecorrencias(state: FinanceState): RecurrenceCandidate[] {
  const map = new Map<
    string,
    { valores: number[]; meses: Set<MonthKey>; categoriaId: string; tipo: "saida" | "entrada" }
  >();
  const catNome = new Map(state.categorias.map((c) => [c.id, c.nome]));

  for (const [mesKey, md] of Object.entries(state.meses) as [MonthKey, typeof state.meses[MonthKey]][]) {
    for (const t of md.transactions) {
      if (!t.descricao || t.recurrenceId) continue; // ignora as já geradas por recorrência
      const chave = `${t.tipo}::${t.categoriaId}::${t.descricao.trim().toLowerCase()}`;
      if (!map.has(chave)) {
        map.set(chave, {
          valores: [],
          meses: new Set(),
          categoriaId: t.categoriaId,
          tipo: t.tipo,
        });
      }
      const e = map.get(chave)!;
      e.valores.push(t.valor);
      e.meses.add(mesKey);
    }
  }

  const candidatas: RecurrenceCandidate[] = [];
  for (const [chave, e] of map.entries()) {
    if (e.meses.size < 2) continue;
    // valores próximos: desvio máximo 15% da média
    const media = e.valores.reduce((a, b) => a + b, 0) / e.valores.length;
    const maxDif = Math.max(...e.valores.map((v) => Math.abs(v - media)));
    if (media > 0 && maxDif / media <= 0.15) {
      const descricao = chave.split("::")[2];
      candidatas.push({
        categoriaId: e.categoriaId,
        categoriaNome: catNome.get(e.categoriaId) ?? "—",
        descricao,
        valor: Math.round(media * 100) / 100,
        ocorrencias: e.meses.size,
        tipo: e.tipo,
      });
    }
  }

  return candidatas.sort((a, b) => b.ocorrencias - a.ocorrencias).slice(0, 10);
}

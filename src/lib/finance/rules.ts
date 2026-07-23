/**
 * Regras de auto-categorização locais (por workspace).
 * Detecta padrões nas transações e sugere/aplica categoria automaticamente.
 * Persistidas em localStorage — leves, sem migração de DB.
 */

import type { FinanceState, Transaction } from "./types";

export interface CategoryRule {
  id: string;
  padrao: string; // substring case-insensitive na descrição
  categoriaId: string;
  criadoEm: string;
  hits: number;
}

const KEY = (workspaceId: string) => `finan_rules_${workspaceId}`;

export function loadRules(workspaceId: string): CategoryRule[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY(workspaceId));
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveRules(workspaceId: string, rules: CategoryRule[]) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(KEY(workspaceId), JSON.stringify(rules));
  } catch {
    /* noop */
  }
}

export function addRule(
  workspaceId: string,
  padrao: string,
  categoriaId: string,
): CategoryRule[] {
  const existing = loadRules(workspaceId);
  const norm = padrao.trim().toLowerCase();
  if (!norm) return existing;
  // evita duplicatas exatas
  if (existing.some((r) => r.padrao === norm && r.categoriaId === categoriaId)) return existing;
  const rule: CategoryRule = {
    id: crypto.randomUUID(),
    padrao: norm,
    categoriaId,
    criadoEm: new Date().toISOString(),
    hits: 0,
  };
  const next = [rule, ...existing];
  saveRules(workspaceId, next);
  return next;
}

export function removeRule(workspaceId: string, id: string): CategoryRule[] {
  const next = loadRules(workspaceId).filter((r) => r.id !== id);
  saveRules(workspaceId, next);
  return next;
}

/** Match: primeira regra cuja substring aparece na descrição. */
export function matchRule(rules: CategoryRule[], descricao: string): CategoryRule | null {
  const d = descricao.toLowerCase();
  for (const r of rules) if (r.padrao && d.includes(r.padrao)) return r;
  return null;
}

/**
 * Aprende com o histórico: encontra descrições parecidas (mesmas 2+ palavras
 * significativas) categorizadas sempre igual e sugere criar regra.
 */
export interface RuleSuggestion {
  padrao: string;
  categoriaId: string;
  ocorrencias: number;
}

const STOP = new Set([
  "de","da","do","para","pra","por","com","no","na","em","os","as","um","uma",
  "e","o","a","que","meu","minha","-","+","r$","reais",
]);

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP.has(t));
}

export function suggestRules(
  state: FinanceState,
  existingRules: CategoryRule[],
): RuleSuggestion[] {
  const map = new Map<string, Map<string, number>>(); // token → catId → count
  for (const md of Object.values(state.meses)) {
    for (const t of md.transactions as Transaction[]) {
      if (t.tipo !== "saida" || !t.descricao) continue;
      for (const tok of tokens(t.descricao)) {
        if (!map.has(tok)) map.set(tok, new Map());
        const inner = map.get(tok)!;
        inner.set(t.categoriaId, (inner.get(t.categoriaId) || 0) + 1);
      }
    }
  }

  const sugestoes: RuleSuggestion[] = [];
  const existingPatterns = new Set(existingRules.map((r) => r.padrao));

  for (const [tok, cats] of map.entries()) {
    if (existingPatterns.has(tok)) continue;
    const arr = Array.from(cats.entries()).sort((a, b) => b[1] - a[1]);
    const [topCat, topCount] = arr[0];
    const total = arr.reduce((a, b) => a + b[1], 0);
    // Precisa aparecer 3+ vezes e >=80% na mesma categoria
    if (topCount >= 3 && topCount / total >= 0.8) {
      sugestoes.push({ padrao: tok, categoriaId: topCat, ocorrencias: topCount });
    }
  }

  return sugestoes.sort((a, b) => b.ocorrencias - a.ocorrencias).slice(0, 8);
}

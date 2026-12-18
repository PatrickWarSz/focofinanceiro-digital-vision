// Snapshot local do estado financeiro (IndexedDB).
//
// Objetivo: o app abrir instantaneamente e COM DADOS mesmo sem internet.
// A nuvem continua sendo a fonte da verdade — o snapshot é só a cópia mais
// recente que este aparelho viu, usada enquanto a rede não responde.

import { get, set, del } from "idb-keyval";

import type { FinanceState } from "@/lib/finance/types";
import { PREFIXO_SNAPSHOT } from "@/lib/local-data";

const KEY_PREFIX = PREFIXO_SNAPSHOT;

function key(ano: number) {
  return `${KEY_PREFIX}${ano}`;
}

export async function loadSnapshot(ano: number): Promise<FinanceState | null> {
  if (typeof window === "undefined") return null;
  try {
    const raw = await get<FinanceState>(key(ano));
    return raw ?? null;
  } catch {
    return null;
  }
}

export async function saveSnapshot(state: FinanceState): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    await set(key(state.ano), state);
  } catch {
    // Cota cheia / modo privado: seguimos sem cache local, sem quebrar o app.
  }
}

export async function clearSnapshot(ano: number): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    await del(key(ano));
  } catch {
    /* noop */
  }
}

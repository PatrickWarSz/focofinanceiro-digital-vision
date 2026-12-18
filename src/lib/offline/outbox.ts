// Fila de saída (outbox) — o coração do modo offline.
//
// Toda gravação do app vira uma "operação" serializável guardada no aparelho
// antes de ir pra nuvem. Sem internet, a operação fica na fila e a tela já
// mostra o resultado. Quando a conexão volta, a fila é enviada em ordem.
//
// Só erro de rede mantém o item na fila. Erro de negócio (validação, RLS)
// remove o item e avisa o usuário — senão a fila travaria pra sempre.

import { get, set } from "idb-keyval";

import { CHAVE_FILA_OUTBOX } from "@/lib/local-data";

import {
  categoriasApi,
  cartoesApi,
  mesApi,
  transacoesApi,
  contribuicoesApi,
  recorrenciasApi,
  metasApi,
  snowballApi,
} from "@/lib/finance/api";

const QUEUE_KEY = CHAVE_FILA_OUTBOX;
const RETRY_MS = 15_000;

type ApiFn = (...args: never[]) => PromiseLike<unknown>;
type Namespace = Record<string, unknown>;

const REGISTRY: Record<string, Namespace> = {
  categorias: categoriasApi,
  cartoes: cartoesApi,
  mes: mesApi,
  transacoes: transacoesApi,
  contribuicoes: contribuicoesApi,
  recorrencias: recorrenciasApi,
  metas: metasApi,
  snowball: snowballApi,
};

export interface QueuedOp {
  __queued: true;
  ns: string;
  fn: string;
  args: unknown[];
}

interface QueueItem extends QueuedOp {
  id: string;
  label: string;
  criadoEm: number;
}

export function isQueuedOp(value: unknown): value is QueuedOp {
  return !!value && typeof value === "object" && (value as QueuedOp).__queued === true;
}

/**
 * Espelha um namespace da API: em vez de disparar a chamada, devolve uma
 * descrição serializável dela. Assim o call site do store não muda.
 */
function queued<T extends Namespace>(ns: string, api: T): T {
  const out: Record<string, unknown> = {};
  for (const fn of Object.keys(api)) {
    out[fn] = (...args: unknown[]): QueuedOp => ({ __queued: true, ns, fn, args });
  }
  return out as T;
}

export const qCategorias = queued("categorias", categoriasApi);
export const qCartoes = queued("cartoes", cartoesApi);
export const qMes = queued("mes", mesApi);
export const qTransacoes = queued("transacoes", transacoesApi);
export const qContribuicoes = queued("contribuicoes", contribuicoesApi);
export const qRecorrencias = queued("recorrencias", recorrenciasApi);
export const qMetas = queued("metas", metasApi);
export const qSnowball = queued("snowball", snowballApi);

// ---------------------------------------------------------------------------
// Estado observável da sincronização
// ---------------------------------------------------------------------------

export interface SyncStatus {
  online: boolean;
  pending: number;
  syncing: boolean;
  /** Última mensagem de erro de negócio (item descartado da fila). */
  lastError: string | null;
}

let queue: QueueItem[] = [];
let loaded = false;
let syncing = false;
let lastError: string | null = null;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

const listeners = new Set<(s: SyncStatus) => void>();

function online(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

export function getSyncStatus(): SyncStatus {
  return { online: online(), pending: queue.length, syncing, lastError };
}

function emit() {
  const snapshot = getSyncStatus();
  for (const l of listeners) l(snapshot);
}

export function subscribeSync(cb: (s: SyncStatus) => void): () => void {
  listeners.add(cb);
  cb(getSyncStatus());
  return () => listeners.delete(cb);
}

async function persist() {
  try {
    await set(QUEUE_KEY, queue);
  } catch {
    /* noop */
  }
}

async function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  try {
    queue = (await get<QueueItem[]>(QUEUE_KEY)) ?? [];
  } catch {
    queue = [];
  }
  emit();
}

function run(op: QueuedOp): PromiseLike<unknown> {
  const ns = REGISTRY[op.ns];
  const fn = ns?.[op.fn] as ApiFn | undefined;
  if (!fn) throw new Error(`Operação desconhecida: ${op.ns}.${op.fn}`);
  return fn(...(op.args as never[]));
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    void drainOutbox();
  }, RETRY_MS);
}

/** Envia a fila em ordem. Seguro chamar a qualquer momento. */
export async function drainOutbox(): Promise<void> {
  await ensureLoaded();
  if (syncing || !queue.length) return;
  if (!online()) {
    emit();
    return;
  }

  syncing = true;
  emit();

  try {
    while (queue.length) {
      const item = queue[0];
      try {
        const res = (await run(item)) as { error?: { message?: string } } | undefined;
        if (res?.error) {
          // Erro de negócio: descarta o item pra não travar a fila.
          lastError = res.error.message ?? "Um registro não pôde ser salvo na nuvem.";
          console.error(`[outbox] ${item.label} descartado`, res.error);
          queue.shift();
          await persist();
          continue;
        }
        queue.shift();
        await persist();
      } catch (err) {
        // Falha de rede: mantém na fila e tenta de novo depois.
        console.warn(`[outbox] ${item.label} adiado (sem conexão)`, err);
        scheduleRetry();
        break;
      }
    }
  } finally {
    syncing = false;
    emit();
  }
}

/** Coloca a operação na fila e tenta enviar imediatamente. */
export function enqueueOp(op: QueuedOp, label: string): void {
  void (async () => {
    await ensureLoaded();
    queue.push({ ...op, id: crypto.randomUUID(), label, criadoEm: Date.now() });
    emit();
    await persist();
    await drainOutbox();
  })();
}

let started = false;

/** Liga os gatilhos de sincronização (chamado uma vez, no client). */
export function startOutbox(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("online", () => {
    emit();
    void drainOutbox();
  });
  window.addEventListener("offline", emit);
  window.addEventListener("focus", () => void drainOutbox());
  void drainOutbox();
}

export function clearSyncError(): void {
  lastError = null;
  emit();
}

/** Logout: esquece a fila em memória e o retry, para nada ser regravado depois da limpeza. */
export function esquecerFilaEmMemoria(): void {
  queue = [];
  loaded = true;
  lastError = null;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = undefined;
  }
  emit();
}

/** Usado pelo store: só recarrega da nuvem quando não há nada pendente. */
export async function hasPendingOps(): Promise<boolean> {
  await ensureLoaded();
  return queue.length > 0;
}

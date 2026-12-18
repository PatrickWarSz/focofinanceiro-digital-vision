// Dados financeiros guardados NESTE aparelho e a limpeza deles ao sair.
//
// Fonte única dos nomes de chave: snapshot.ts, outbox.ts, AuthGuard e o store usam estas
// constantes (há teste que trava qualquer divergência).
//
// O que SAI no logout: cópia offline dos dados (IndexedDB), fila de envio pendente,
// cache de "acesso liberado", ano aberto (sessionStorage) e a conversa do antigo Consultor IA.
// O que FICA de propósito: flags de seed de categorias (se saíssem, categorias que o
// usuário apagou voltariam), regras de auto-categorização (só existem neste aparelho e
// são amarradas ao id do workspace), tema e dicas de instalação.

export const PREFIXO_SNAPSHOT = "focofin:snapshot:";
export const CHAVE_FILA_OUTBOX = "focofin:outbox:v1";
export const CHAVE_ACESSO_LIBERADO = "focofinanceiro:acesso-liberado:v1";
export const CHAVE_COACH_ANTIGO = "focofinanceiro:coach:messages:v1";
export const PREFIXO_ANO_ABERTO = "focofinanceiro:ano:";

export interface AdaptadorIdb {
  keys: () => Promise<unknown[]>;
  del: (key: string) => Promise<void>;
}
export interface AdaptadorStorage {
  readonly length: number;
  key: (i: number) => string | null;
  removeItem: (k: string) => void;
}

export interface OpcoesLimpeza {
  /** Mantém a fila de envio (usado quando a sessão cai sozinha: não perder lançamento offline). */
  manterFilaPendente?: boolean;
}

function chavesDoStorage(s: AdaptadorStorage): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k) out.push(k);
  }
  return out;
}

/** Remove os dados locais. Nunca lança erro: falha de armazenamento não pode travar o logout. */
export async function limparDadosLocais(
  adap: { idb?: AdaptadorIdb | null; local?: AdaptadorStorage | null; session?: AdaptadorStorage | null },
  opcoes: OpcoesLimpeza = {},
): Promise<string[]> {
  const removidos: string[] = [];

  if (adap.idb) {
    try {
      const todas = (await adap.idb.keys()).filter((k): k is string => typeof k === "string");
      for (const k of todas) {
        const ehSnapshot = k.startsWith(PREFIXO_SNAPSHOT);
        const ehFila = k === CHAVE_FILA_OUTBOX;
        if (ehSnapshot || (ehFila && !opcoes.manterFilaPendente)) {
          try {
            await adap.idb.del(k);
            removidos.push(`idb:${k}`);
          } catch {
            /* segue para a próxima */
          }
        }
      }
    } catch {
      /* IndexedDB indisponível */
    }
  }

  if (adap.local) {
    try {
      for (const k of [CHAVE_ACESSO_LIBERADO, CHAVE_COACH_ANTIGO]) {
        adap.local.removeItem(k);
        removidos.push(`local:${k}`);
      }
    } catch {
      /* noop */
    }
  }

  if (adap.session) {
    try {
      for (const k of chavesDoStorage(adap.session)) {
        if (k.startsWith(PREFIXO_ANO_ABERTO)) {
          adap.session.removeItem(k);
          removidos.push(`session:${k}`);
        }
      }
    } catch {
      /* noop */
    }
  }

  return removidos;
}

/** Versão do navegador: usa o IndexedDB, localStorage e sessionStorage reais. */
export async function limparDadosLocaisDoNavegador(opcoes: OpcoesLimpeza = {}): Promise<string[]> {
  if (typeof window === "undefined") return [];
  let idb: AdaptadorIdb | null = null;
  try {
    const m = await import("idb-keyval");
    idb = { keys: () => m.keys(), del: (k) => m.del(k) };
  } catch {
    idb = null;
  }
  let local: AdaptadorStorage | null = null;
  let session: AdaptadorStorage | null = null;
  try {
    local = window.localStorage;
  } catch {
    /* modo privado restrito */
  }
  try {
    session = window.sessionStorage;
  } catch {
    /* modo privado restrito */
  }
  return limparDadosLocais({ idb, local, session }, opcoes);
}

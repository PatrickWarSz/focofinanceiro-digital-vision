import { createClient } from "@supabase/supabase-js";

import {
  COMPARTILHADO_MAX_AGE_SEGUNDOS,
  SESSAO_MAX_AGE_SEGUNDOS,
  migrarCookieSessaoLegado,
  montarCookieEscrita,
  montarCookieRemocao,
  type EscopoCookie,
} from "./session-cookie";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const PROJECT_REF = SUPABASE_URL?.match(/^https:\/\/([^.]+)\./)?.[1] ?? "vexo";

const SHARED_AUTH_STORAGE_KEY = `sb-${PROJECT_REF}-auth-token`;
const FINANCE_AUTH_STORAGE_KEY = `sb-${PROJECT_REF}-financeiro-auth-token`;
const FINANCE_AUTH_PENDING_KEY = "vexo:foco-financeiro:auth-pending";
const SHARED_AUTH_BACKUP_KEY = "vexo:foco-financeiro:shared-auth-backup";

function ambiente() {
  return { hostname: window.location.hostname, protocol: window.location.protocol };
}

function readCookie(key: string) {
  if (typeof document === "undefined") return null;
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = document.cookie.match(new RegExp(`(?:^|; )${escapedKey}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

// Sessão do app: só deste site, 30 dias renovados a cada uso (ver session-cookie.ts).
function writeCookie(key: string, value: string, maxAge = SESSAO_MAX_AGE_SEGUNDOS, escopo: EscopoCookie = "app") {
  if (typeof document === "undefined") return;
  document.cookie = montarCookieEscrita(key, value, { maxAge, escopo }, ambiente());
}

function removeCookie(key: string, escopo: EscopoCookie = "app") {
  if (typeof document === "undefined") return;
  document.cookie = montarCookieRemocao(key, escopo, ambiente());
}

function getSessionStorageItem(key: string) {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function setSessionStorageItem(key: string, value: string) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    writeCookie(key, value, 600, "app");
  }
}

function removeSessionStorageItem(key: string) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // noop
  }
  removeCookie(key);
}

const cookieStorage = {
  getItem: (key: string) => {
    return readCookie(key);
  },
  setItem: (key: string, value: string) => {
    writeCookie(key, value);
  },
  removeItem: (key: string) => {
    removeCookie(key);
    removeCookie(key, "compartilhado"); // limpa também o cookie antigo de domínio inteiro
  },
};

export function prepareFinanceAuthRedirect() {
  const sharedSession = readCookie(SHARED_AUTH_STORAGE_KEY);
  setSessionStorageItem(FINANCE_AUTH_PENDING_KEY, "1");
  setSessionStorageItem(SHARED_AUTH_BACKUP_KEY, sharedSession ?? "");
}

export function completeFinanceAuthHandoff() {
  if (getSessionStorageItem(FINANCE_AUTH_PENDING_KEY) !== "1") return false;

  const sharedSession = readCookie(SHARED_AUTH_STORAGE_KEY);
  const previousSharedSession = getSessionStorageItem(SHARED_AUTH_BACKUP_KEY) ?? "";
  const hasNewFinanceSession = Boolean(sharedSession && sharedSession !== previousSharedSession);

  if (hasNewFinanceSession && sharedSession) {
    writeCookie(FINANCE_AUTH_STORAGE_KEY, sharedSession);
  }

  if (previousSharedSession) {
    writeCookie(SHARED_AUTH_STORAGE_KEY, previousSharedSession, COMPARTILHADO_MAX_AGE_SEGUNDOS, "compartilhado");
  } else if (hasNewFinanceSession) {
    removeCookie(SHARED_AUTH_STORAGE_KEY, "compartilhado");
  }

  removeSessionStorageItem(FINANCE_AUTH_PENDING_KEY);
  removeSessionStorageItem(SHARED_AUTH_BACKUP_KEY);
  return hasNewFinanceSession;
}

// Uma vez por aparelho: troca o cookie antigo (domínio inteiro, 1 ano) pelo novo (só este site).
if (typeof window !== "undefined") {
  migrarCookieSessaoLegado({
    chaves: [FINANCE_AUTH_STORAGE_KEY, `${FINANCE_AUTH_STORAGE_KEY}-code-verifier`],
    amb: ambiente(),
    cookies: { ler: readCookie, escrever: (c) => void (document.cookie = c) },
    flag: {
      getItem: (k) => window.localStorage.getItem(k),
      setItem: (k, v) => window.localStorage.setItem(k, v),
    },
  });
}

export const supabase =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          storageKey: FINANCE_AUTH_STORAGE_KEY,
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storage: cookieStorage,
          flowType: "pkce",
        },
      })
    : null;

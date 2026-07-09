import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const PROJECT_REF = SUPABASE_URL?.match(/^https:\/\/([^.]+)\./)?.[1] ?? "vexo";

const SHARED_AUTH_STORAGE_KEY = `sb-${PROJECT_REF}-auth-token`;
const FINANCE_AUTH_STORAGE_KEY = `sb-${PROJECT_REF}-financeiro-auth-token`;
const FINANCE_AUTH_PENDING_KEY = "vexo:foco-financeiro:auth-pending";
const SHARED_AUTH_BACKUP_KEY = "vexo:foco-financeiro:shared-auth-backup";

function getCookieDomainAttribute() {
  if (typeof window === "undefined") return "";
  const hostname = window.location.hostname;
  if (hostname === "localhost" || hostname === "127.0.0.1") return "";
  if (hostname.endsWith(".vexodev.com.br") || hostname === "vexodev.com.br") {
    return "domain=.vexodev.com.br; ";
  }
  return "";
}

function getSecureAttribute() {
  if (typeof window === "undefined") return "secure";
  return window.location.protocol === "https:" ? "secure" : "";
}

function readCookie(key: string) {
  if (typeof document === "undefined") return null;
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = document.cookie.match(new RegExp(`(?:^|; )${escapedKey}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function writeCookie(key: string, value: string, maxAge = 31_536_000) {
  if (typeof document === "undefined") return;
  const secure = getSecureAttribute();
  document.cookie = `${key}=${encodeURIComponent(value)}; ${getCookieDomainAttribute()}path=/; max-age=${maxAge}; SameSite=Lax${secure ? `; ${secure}` : ""}`;
}

function removeCookie(key: string) {
  if (typeof document === "undefined") return;
  const secure = getSecureAttribute();
  document.cookie = `${key}=; ${getCookieDomainAttribute()}path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${secure ? `; ${secure}` : ""}`;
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
    writeCookie(key, value, 600);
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
    writeCookie(SHARED_AUTH_STORAGE_KEY, previousSharedSession);
  } else if (hasNewFinanceSession) {
    removeCookie(SHARED_AUTH_STORAGE_KEY);
  }

  removeSessionStorageItem(FINANCE_AUTH_PENDING_KEY);
  removeSessionStorageItem(SHARED_AUTH_BACKUP_KEY);
  return hasNewFinanceSession;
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

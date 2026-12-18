// Montagem dos cookies de sessão (funções puras, sem acesso ao navegador).
//
// Regras de segurança:
// - A sessão do próprio FocoFinanceiro é "só deste site" (host-only): NÃO leva o
//   atributo Domain, então não vale para os outros apps de *.vexodev.com.br.
// - Validade curta e renovável: a cada renovação de token o cookie é reescrito,
//   então quem usa o app não é deslogado; quem some por 30 dias precisa entrar de novo.
// - O cookie "compartilhado" é o do login central (Auth Hub), que vive em
//   .vexodev.com.br por decisão do hub. O app só lê e devolve esse cookie; quem
//   decide a política dele é o hub (ver relatório do Pacote C).
//
// O que JavaScript NÃO consegue fazer: marcar cookie como HttpOnly. Isso exige que o
// servidor mande o Set-Cookie (pendência de infraestrutura, descrita no relatório).

export type EscopoCookie = "app" | "compartilhado";

export interface AmbienteCookie {
  hostname: string;
  protocol: string;
}

/** 30 dias, renovados a cada uso. Antes era 1 ano. */
export const SESSAO_MAX_AGE_SEGUNDOS = 60 * 60 * 24 * 30;
/** Cookie do login central: mantido como o hub define hoje. */
export const COMPARTILHADO_MAX_AGE_SEGUNDOS = 31_536_000;
export const DOMINIO_COMPARTILHADO = ".vexodev.com.br";

function dominioDoEscopo(amb: AmbienteCookie, escopo: EscopoCookie): string {
  if (escopo !== "compartilhado") return "";
  const h = amb.hostname;
  if (h === "localhost" || h === "127.0.0.1") return "";
  if (h.endsWith(".vexodev.com.br") || h === "vexodev.com.br") return `domain=${DOMINIO_COMPARTILHADO}; `;
  return "";
}

function atributoSecure(amb: AmbienteCookie): string {
  return amb.protocol === "https:" ? "; secure" : "";
}

export function montarCookieEscrita(
  key: string,
  value: string,
  opcoes: { maxAge?: number; escopo?: EscopoCookie },
  amb: AmbienteCookie,
): string {
  const escopo = opcoes.escopo ?? "app";
  const maxAge = opcoes.maxAge ?? (escopo === "app" ? SESSAO_MAX_AGE_SEGUNDOS : COMPARTILHADO_MAX_AGE_SEGUNDOS);
  return `${key}=${encodeURIComponent(value)}; ${dominioDoEscopo(amb, escopo)}path=/; max-age=${maxAge}; SameSite=Lax${atributoSecure(amb)}`;
}

export function montarCookieRemocao(key: string, escopo: EscopoCookie, amb: AmbienteCookie): string {
  return `${key}=; ${dominioDoEscopo(amb, escopo)}path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${atributoSecure(amb)}`;
}

// ---------------------------------------------------------------------------
// Migração do cookie antigo (Domain=.vexodev.com.br, 1 ano) para o novo (host-only, 30 dias)
// ---------------------------------------------------------------------------

export const FLAG_COOKIE_MIGRADO = "focofin:cookie-sessao-migrado:v1";

export interface JarraDeCookies {
  ler: (key: string) => string | null;
  escrever: (cookie: string) => void;
}
export interface ArmazenamentoSimples {
  getItem: (k: string) => string | null;
  setItem: (k: string, v: string) => void;
}

/**
 * Roda uma vez por aparelho: pega a sessão que estava no cookie de domínio inteiro,
 * grava a versão "só deste site" e expira a antiga. Não derruba a sessão de ninguém.
 * Devolve true se migrou algo.
 */
export function migrarCookieSessaoLegado(args: {
  chaves: string[];
  amb: AmbienteCookie;
  cookies: JarraDeCookies;
  flag: ArmazenamentoSimples;
}): boolean {
  const { chaves, amb, cookies, flag } = args;
  try {
    if (flag.getItem(FLAG_COOKIE_MIGRADO)) return false;
  } catch {
    return false;
  }
  let migrou = false;
  for (const key of chaves) {
    const valor = cookies.ler(key);
    if (valor == null || valor === "") continue;
    cookies.escrever(montarCookieEscrita(key, valor, { escopo: "app" }, amb));
    cookies.escrever(montarCookieRemocao(key, "compartilhado", amb));
    migrou = true;
  }
  try {
    flag.setItem(FLAG_COOKIE_MIGRADO, "1");
  } catch {
    /* sem localStorage: tenta de novo na próxima visita, sem problema */
  }
  return migrou;
}

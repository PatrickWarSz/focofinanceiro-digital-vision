// Lógica pura do webhook do Asaas (sem Deno, sem rede): testável com `bun test`.
// Mantém as MESMAS regras de negócio da função que está no ar (32 dias mensal,
// 370 anual, atrasado, estorno) e acrescenta validação e idempotência.

export interface CorpoAsaas {
  id?: unknown;
  event?: unknown;
  payment?: { id?: unknown; customer?: unknown; description?: unknown } | null;
}

/** Comparação em tempo constante. Falha se o token esperado não estiver configurado. */
export function tokenConfere(recebido: string | null | undefined, esperado: string | null | undefined): boolean {
  if (!esperado || !recebido) return false;
  const a = new TextEncoder().encode(recebido);
  const b = new TextEncoder().encode(esperado);
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export type CorpoValido =
  | { ok: true; event: string; customer: string; paymentId: string | null; description: string }
  | { ok: false; motivo: string };

export function validarCorpo(body: CorpoAsaas | null | undefined): CorpoValido {
  if (!body || typeof body !== "object") return { ok: false, motivo: "corpo_invalido" };
  if (typeof body.event !== "string" || !body.event) return { ok: false, motivo: "sem_evento" };
  const p = body.payment;
  // Eventos sem pagamento (ex.: de assinatura) não são problema nosso: respondemos 200 e ignoramos.
  if (!p || typeof p.customer !== "string" || !p.customer) return { ok: false, motivo: "sem_pagamento" };
  return {
    ok: true,
    event: body.event,
    customer: p.customer,
    paymentId: typeof p.id === "string" ? p.id : null,
    description: typeof p.description === "string" ? p.description : "",
  };
}

/** Identificador estável do evento, para não processar o mesmo aviso duas vezes. */
export function chaveIdempotencia(body: CorpoAsaas, v: { event: string; paymentId: string | null }): string | null {
  if (typeof body.id === "string" && body.id) return `evt:${body.id}`;
  if (v.paymentId) return `${v.event}:${v.paymentId}`;
  return null;
}

export type Acao =
  | { tipo: "ativar"; dias: number }
  | { tipo: "atrasar" }
  | { tipo: "cancelar" }
  | { tipo: "ignorar" };

export const DIAS_MENSAL = 32;
export const DIAS_ANUAL = 370;

export function decidirAcao(event: string, planoAtual: string | null | undefined, description: string): Acao {
  if (event === "PAYMENT_RECEIVED" || event === "PAYMENT_CONFIRMED") {
    const anual = planoAtual === "anual" || description.toLowerCase().includes("anual");
    return { tipo: "ativar", dias: anual ? DIAS_ANUAL : DIAS_MENSAL };
  }
  if (event === "PAYMENT_OVERDUE") return { tipo: "atrasar" };
  if (event === "PAYMENT_REFUNDED" || event === "PAYMENT_CHARGEBACK_REQUESTED") return { tipo: "cancelar" };
  return { tipo: "ignorar" };
}

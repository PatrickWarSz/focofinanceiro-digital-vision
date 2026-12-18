import { describe, expect, test } from "bun:test";
import {
  DIAS_ANUAL,
  DIAS_MENSAL,
  chaveIdempotencia,
  decidirAcao,
  tokenConfere,
  validarCorpo,
} from "../supabase/propostas/asaas-webhook/logic";

describe("webhook Asaas (proposta): token", () => {
  test("aceita só o token igual", () => {
    expect(tokenConfere("segredo-123", "segredo-123")).toBe(true);
    expect(tokenConfere("segredo-124", "segredo-123")).toBe(false);
    expect(tokenConfere("segredo", "segredo-123")).toBe(false);
  });
  test("sem token enviado ou sem token configurado recusa tudo (nunca 'undefined === undefined')", () => {
    expect(tokenConfere(null, "x")).toBe(false);
    expect(tokenConfere("", "x")).toBe(false);
    expect(tokenConfere("x", undefined)).toBe(false);
    expect(tokenConfere("x", "")).toBe(false);
    expect(tokenConfere(undefined, undefined)).toBe(false);
  });
});

describe("webhook Asaas (proposta): corpo e idempotência", () => {
  const corpo = { id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1", customer: "cus_1", description: "FocoFinanceiro - Plano Mensal" } };

  test("corpo válido", () => {
    const v = validarCorpo(corpo);
    expect(v).toEqual({ ok: true, event: "PAYMENT_RECEIVED", customer: "cus_1", paymentId: "pay_1", description: "FocoFinanceiro - Plano Mensal" });
  });
  test("evento sem pagamento é ignorado com motivo, em vez de estourar erro", () => {
    expect(validarCorpo({ event: "SUBSCRIPTION_CREATED" })).toEqual({ ok: false, motivo: "sem_pagamento" });
    expect(validarCorpo({ event: "X", payment: null })).toEqual({ ok: false, motivo: "sem_pagamento" });
    expect(validarCorpo({ payment: { customer: "c" } })).toEqual({ ok: false, motivo: "sem_evento" });
    expect(validarCorpo(null)).toEqual({ ok: false, motivo: "corpo_invalido" });
  });
  test("mesma notificação gera sempre a mesma chave (deduplicação)", () => {
    const v = validarCorpo(corpo);
    if (!v.ok) throw new Error("esperado válido");
    expect(chaveIdempotencia(corpo, v)).toBe("evt:evt_1");
    expect(chaveIdempotencia(corpo, v)).toBe(chaveIdempotencia({ ...corpo }, v));
  });
  test("sem id do evento usa evento + pagamento; sem nenhum dos dois, não deduplica", () => {
    expect(chaveIdempotencia({}, { event: "PAYMENT_OVERDUE", paymentId: "pay_9" })).toBe("PAYMENT_OVERDUE:pay_9");
    expect(chaveIdempotencia({}, { event: "PAYMENT_OVERDUE", paymentId: null })).toBeNull();
  });
});

describe("webhook Asaas (proposta): regras de negócio iguais às que estão no ar", () => {
  test("pagamento confirmado ativa por 32 dias; anual por 370", () => {
    expect(decidirAcao("PAYMENT_RECEIVED", "foco_financeiro", "FocoFinanceiro - Plano Mensal")).toEqual({ tipo: "ativar", dias: DIAS_MENSAL });
    expect(decidirAcao("PAYMENT_CONFIRMED", "foco_financeiro", "x")).toEqual({ tipo: "ativar", dias: 32 });
    expect(decidirAcao("PAYMENT_RECEIVED", "anual", "x")).toEqual({ tipo: "ativar", dias: DIAS_ANUAL });
    expect(decidirAcao("PAYMENT_RECEIVED", "foco_financeiro", "Estoque PRO - Plano ANUAL")).toEqual({ tipo: "ativar", dias: 370 });
  });
  test("atraso, estorno e chargeback", () => {
    expect(decidirAcao("PAYMENT_OVERDUE", null, "")).toEqual({ tipo: "atrasar" });
    expect(decidirAcao("PAYMENT_REFUNDED", null, "")).toEqual({ tipo: "cancelar" });
    expect(decidirAcao("PAYMENT_CHARGEBACK_REQUESTED", null, "")).toEqual({ tipo: "cancelar" });
  });
  test("qualquer outro evento é ignorado", () => {
    expect(decidirAcao("PAYMENT_CREATED", null, "")).toEqual({ tipo: "ignorar" });
  });
});

import { describe, expect, test } from "bun:test";
import { createMemoryHistory, createRouter } from "@tanstack/react-router";
import { routeTree } from "../src/routeTree.gen";

// O roteador resolve cada endereço da API de agentes para a rota certa (inclusive as com id
// e sub-rotas no mesmo recurso, que são a parte mais fácil de errar).
const U = "11111111-1111-4111-8111-111111111111";
const P = "22222222-2222-4222-8222-222222222222";
const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/"] }) });
const rota = (url: string) => {
  const m = router.matchRoutes(url);
  const folha = m[m.length - 1];
  return { id: folha?.routeId, params: folha?.params };
};

describe("roteamento da API de agentes", () => {
  test("cartões: listar/criar, editar, pagamentos, apagar pagamento e fatura inicial", () => {
    expect(rota("/api/agent/cartoes").id).toBe("/api/agent/cartoes");
    expect(rota(`/api/agent/cartoes/${U}`).id).toBe("/api/agent/cartoes/$id/");
    expect(rota(`/api/agent/cartoes/${U}`).params).toMatchObject({ id: U });
    expect(rota(`/api/agent/cartoes/${U}/pagamentos`).id).toBe("/api/agent/cartoes/$id/pagamentos");
    expect(rota(`/api/agent/cartoes/${U}/pagamentos/${P}`).id).toBe("/api/agent/cartoes/$id/pagamentos/$pagamentoId");
    expect(rota(`/api/agent/cartoes/${U}/pagamentos/${P}`).params).toMatchObject({ id: U, pagamentoId: P });
    expect(rota(`/api/agent/cartoes/${U}/fatura-inicial/2026-12`).id).toBe("/api/agent/cartoes/$id/fatura-inicial/$periodo");
    expect(rota(`/api/agent/cartoes/${U}/fatura-inicial/2026-12`).params).toMatchObject({ periodo: "2026-12" });
  });
  test("cartão por NOME (com espaço e acento codificados) também chega na rota de editar", () => {
    const r = rota("/api/agent/cartoes/Ita%C3%BA%20Visa");
    expect(r.id).toBe("/api/agent/cartoes/$id/");
    expect(r.params).toMatchObject({ id: "Itaú Visa" });
  });
  test("categorias, transferências, saldo inicial e planejamento", () => {
    expect(rota(`/api/agent/categorias/${U}`).id).toBe("/api/agent/categorias/$id");
    expect(rota("/api/agent/categorias/Manuten%C3%A7%C3%A3o%20pessoal").params).toMatchObject({ id: "Manutenção pessoal" });
    expect(rota(`/api/agent/transferencias/${U}`).id).toBe("/api/agent/transferencias/$id");
    expect(rota("/api/agent/saldo-inicial/2026-12").id).toBe("/api/agent/saldo-inicial/$periodo");
    expect(rota("/api/agent/planejamento/2026-12").id).toBe("/api/agent/planejamento/$periodo");
  });
  test("rotas antigas continuam no lugar", () => {
    expect(rota("/api/agent/mes/2026-12").id).toBe("/api/agent/mes/$periodo");
    expect(rota(`/api/agent/lancamentos/${U}`).id).toBe("/api/agent/lancamentos/$id");
    expect(rota(`/api/agent/dividas/${U}/pagamento`).id).toBe("/api/agent/dividas/$id/pagamento");
  });
});

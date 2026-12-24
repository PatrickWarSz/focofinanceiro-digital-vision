import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const ler = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("service worker: a recarga do servidor no app instalado nunca vem de cache", () => {
  const sw = ler("public/sw.js");
  test("só intercepta GET; mutações e chamadas ao banco (POST/RPC) passam direto pela rede", () => {
    expect(sw).toContain('if (request.method !== "GET") return;');
  });
  test("outras origens (Supabase, login central, pagamento) não são interceptadas, exceto fontes", () => {
    const trecho = sw.slice(sw.indexOf("if (url.origin !== self.location.origin)"));
    const bloco = trecho.slice(0, trecho.indexOf("return;") + 7);
    expect(bloco).toContain("FONT_HOSTS.has(url.hostname)");
    expect(bloco).not.toMatch(/supabase|rpc|respondWith\(networkFirst|cacheFirst/);
  });
  test("o que é cacheado é só navegação (rede primeiro) e arquivos estáticos; nunca dados financeiros", () => {
    expect(sw).toContain("networkFirstNavigation(request)");
    expect(sw).toMatch(/isStaticAsset\(url\)/);
    expect(sw).not.toMatch(/rest\/v1|\/rpc\/|finan_/);
  });
  test("o app recarrega o ano do servidor (não do cache local) depois de mover lançamentos entre categorias", () => {
    const store = ler("src/lib/finance/store.tsx");
    expect(store).toContain("const novo = await loadFinanceState(state.ano);");
    const api = ler("src/lib/finance/api.ts");
    expect(api).toContain('supabase.rpc(fn, args)'); // rpc = POST: o service worker não o intercepta
  });
});

describe("cartões na tela: o mesmo número e o pagamento contado uma vez", () => {
  const manager = ler("src/components/finance/CartoesManager.tsx");
  const store = ler("src/lib/finance/store.tsx");
  const mes = ler("src/routes/mes.$mes.tsx");
  test("limite usado e disponível vêm da MESMA função que a API usa", () => {
    expect(manager).toContain('import { limiteDoCartao } from "@/lib/finance/cartoes"');
    expect(manager).toContain("limiteDoCartao(state, mesAtualKey, card.id)");
    expect(ler("src/lib/agent/cartoes.ts")).toContain("limiteDoCartao(state, mes, cardId)");
  });
  test("digitar o 'Pago' na tabela é o TOTAL: ajusta só a parte sem registro individual", () => {
    expect(store).toContain("planejarNovoTotalPago(atual, valor)");
    expect(store).toContain("mesApi.setInvoicePago(state.ano, mes, cardId, plano.valorBase)");
    expect(store).not.toContain("mesApi.setInvoicePago(state.ano, mes, cardId, valor)");
  });
  test("pagar por cima de um lançamento que já é esse pagamento pede confirmação antes", () => {
    expect(store).toContain("possiveisPagamentosJaLancados(state, mes, cardId, aumento)");
    expect(store).toContain("será contado duas vezes nas saídas");
  });
  test("importar um backup não reintroduz contagem dupla (grava a base e devolve os pagamentos um a um)", () => {
    expect(store).toContain("inv.valorBase ?? inv.valorPago");
    expect(store).toContain("pagamentosFaturaApi.insert");
  });
  test("a tela lista os pagamentos registrados e deixa apagar; o reset da nuvem inclui a tabela nova", () => {
    expect(mes).toContain("Pagamentos registrados");
    expect(mes).toContain("removePagamentoFatura(mes, card.id, id)");
    expect(ler("src/lib/finance/api.ts")).toContain('"finan_fatura_pagamentos"');
  });
});

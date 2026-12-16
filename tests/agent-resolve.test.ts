import { describe, expect, test } from "bun:test";
import { formasDePagamento, norm, resolveCartao, resolveCategoria, resolveFormaPagamento } from "../src/lib/agent/resolve";
import { rowsDezembro, IDS } from "./agent-fixtures";

const rows = rowsDezembro();
const categorias = rows.categorias as any[];
const cartoes = rows.cartoes as any[];

describe("categoria", () => {
  test("nome exato sem acento nem caixa", () => {
    const r = resolveCategoria("mercado", "saida", categorias, cartoes);
    expect(r.ok && r.categoria.id).toBe(IDS.mercado);
  });
  test("ignora o texto entre parênteses", () => {
    const r = resolveCategoria("Lazer", "saida", categorias, cartoes);
    expect(r.ok && r.categoria.id).toBe(IDS.lazer);
  });
  test("aceita o id (UUID) e recusa id de forma de pagamento", () => {
    const uuid = "11111111-1111-4111-8111-111111111111";
    const pag = "22222222-2222-4222-8222-222222222222";
    const lista = [
      { id: uuid, nome: "Mercado", grupo: "essencial" },
      { id: pag, nome: "Pix", grupo: "pagamento" },
    ] as any[];
    const ok = resolveCategoria(uuid, "saida", lista, []);
    expect(ok.ok && ok.categoria.nome).toBe("Mercado");
    const no = resolveCategoria(pag, "saida", lista, []);
    expect(!no.ok && no.codigo).toBe("categoria_e_forma_de_pagamento");
    const inexistente = resolveCategoria("33333333-3333-4333-8333-333333333333", "saida", lista, []);
    expect(!inexistente.ok && inexistente.codigo).toBe("categoria_nao_encontrada");
  });
  test("pedaço do nome resolve se for único", () => {
    const lista = [{ id: "i1", nome: "iFood / Delivery", grupo: "nao_essencial" }] as any[];
    const r = resolveCategoria("delivery", "saida", lista, []);
    expect(r.ok && r.categoria.id).toBe("i1");
  });
  test("forma de pagamento nunca vira categoria", () => {
    for (const nome of ["Débito", "pix", "cartão de crédito", "Cartão Teste", "dinheiro"]) {
      const r = resolveCategoria(nome, "saida", categorias, cartoes);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.codigo).toBe("categoria_e_forma_de_pagamento");
    }
  });
  test("categoria de entrada não serve para saída (e vice-versa)", () => {
    const a = resolveCategoria("Salário", "saida", categorias, cartoes);
    expect(!a.ok && a.codigo).toBe("categoria_incompativel");
    const b = resolveCategoria("Mercado", "entrada", categorias, cartoes);
    expect(!b.ok && b.codigo).toBe("categoria_incompativel");
  });
  test("contribuição não aceita lançamento por enquanto", () => {
    const r = resolveCategoria("Aporte reserva", "saida", categorias, cartoes);
    expect(!r.ok && r.codigo).toBe("categoria_incompativel");
  });
  test("frase que apenas contém o nome de uma categoria não resolve sozinha", () => {
    const r = resolveCategoria("Mercado livre compras", "saida", categorias, cartoes);
    expect(!r.ok && r.codigo).toBe("categoria_nao_encontrada");
  });
  test("nome inexistente devolve sugestões", () => {
    const z = resolveCategoria("Xablau mercado", "saida", categorias, cartoes);
    expect(!z.ok && z.codigo).toBe("categoria_nao_encontrada");
    expect(!z.ok && (z.extra?.sugestoes as string[]).length).toBeGreaterThan(0);
  });
  test("nome ambíguo pede mais precisão", () => {
    const duplicadas = [
      ...categorias,
      { id: "x1", nome: "Transporte público", grupo: "essencial" },
      { id: "x2", nome: "Transporte por app", grupo: "nao_essencial" },
    ];
    const r = resolveCategoria("transporte", "saida", duplicadas, cartoes);
    expect(!r.ok && r.codigo).toBe("categoria_ambigua");
  });
});

describe("forma de pagamento e cartão", () => {
  test("usa o nome canônico da categoria de pagamento", () => {
    const r = resolveFormaPagamento("débito", undefined, categorias, cartoes);
    expect(r.ok && r.forma).toBe("Débito");
  });
  test("cartão grava o nome do cartão e o card_id", () => {
    const r = resolveFormaPagamento(undefined, "cartao teste", categorias, cartoes);
    expect(r.ok && r.forma).toBe("Cartão Teste");
    expect(r.ok && r.cardId).toBe(IDS.cartao);
  });
  test("forma que é nome de cartão vira compra no cartão", () => {
    const r = resolveFormaPagamento("Cartão Teste", undefined, categorias, cartoes);
    expect(r.ok && r.cardId).toBe(IDS.cartao);
  });
  test("desconhecida lista as opções", () => {
    const r = resolveFormaPagamento("cheque", undefined, categorias, cartoes);
    expect(!r.ok && r.codigo).toBe("forma_pagamento_desconhecida");
  });
  test("obrigatória quando não há cartão", () => {
    const r = resolveFormaPagamento(undefined, undefined, categorias, cartoes);
    expect(!r.ok && r.codigo).toBe("forma_pagamento_obrigatoria");
  });
  test("sem categorias de pagamento usa a lista padrão da tela", () => {
    expect(formasDePagamento([])).toEqual(["Pix", "Dinheiro", "Boleto", "Débito"]);
  });
  test("cartão inexistente", () => {
    const r = resolveCartao("Nubank", cartoes);
    expect(!r.ok && r.codigo).toBe("cartao_nao_encontrado");
  });
  test("norm tira acento, caixa e espaços", () => {
    expect(norm("  CRÉDITO   Total ")).toBe("credito total");
  });
});

// Resolve nomes (categoria, forma de pagamento, cartão) escritos por um agente
// para os ids reais do workspace. Sem I/O: tudo opera sobre listas já carregadas.

export interface CategoriaRef {
  id: string;
  nome: string;
  grupo: "entrada" | "essencial" | "nao_essencial" | "pagamento" | "contribuicao";
}
export interface CartaoRef {
  id: string;
  nome: string;
}

export type Falha = {
  ok: false;
  status: number;
  codigo: string;
  mensagem: string;
  extra?: Record<string, unknown>;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Minúsculas, sem acentos e com espaços colapsados. */
export function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** "Lazer (cinema, restaurante)" → "lazer": o texto entre parênteses é só exemplo. */
export function baseNome(nome: string): string {
  return norm(nome.replace(/\(.*?\)/g, " "));
}

// Nomes que são forma de pagamento mesmo se o usuário não tiver essa categoria.
const FORMAS_CONHECIDAS = new Set([
  "pix",
  "dinheiro",
  "especie",
  "debito",
  "credito",
  "boleto",
  "cartao",
  "cartao de credito",
  "cartao de debito",
  "transferencia",
  "ted",
  "doc",
]);

const FORMAS_PADRAO = ["Pix", "Dinheiro", "Boleto", "Débito"]; // mesmo fallback da tela

export function gruposAceitos(tipo: "entrada" | "saida"): CategoriaRef["grupo"][] {
  return tipo === "entrada" ? ["entrada"] : ["essencial", "nao_essencial"];
}

function ehFormaDePagamento(n: string, categorias: CategoriaRef[], cartoes: CartaoRef[]): boolean {
  if (FORMAS_CONHECIDAS.has(n)) return true;
  if (categorias.some((c) => c.grupo === "pagamento" && (norm(c.nome) === n || baseNome(c.nome) === n))) {
    return true;
  }
  return cartoes.some((c) => norm(c.nome) === n);
}

const MSG_FORMA =
  "Forma de pagamento não é categoria. Use a categoria do que foi comprado (ex.: Mercado) e informe Pix, Débito etc. em forma_pagamento.";

function sugestoes(n: string, lista: CategoriaRef[]): string[] {
  const tokens = n.split(" ").filter((t) => t.length > 2);
  return lista
    .map((c) => {
      const alvo = norm(c.nome);
      const pontos = tokens.reduce((a, t) => a + (alvo.includes(t) ? 1 : 0), 0);
      return { nome: c.nome, pontos };
    })
    .sort((a, b) => b.pontos - a.pontos || a.nome.localeCompare(b.nome))
    .slice(0, 5)
    .map((x) => x.nome);
}

export interface ResolveOpts {
  /** Restringe os grupos aceitos (ex.: dívida usa essencial/não essencial/pagamento). */
  grupos?: CategoriaRef["grupo"][];
}

export function resolveCategoria(
  entrada: string,
  tipo: "entrada" | "saida",
  categorias: CategoriaRef[],
  cartoes: CartaoRef[],
  opts: ResolveOpts = {},
): { ok: true; categoria: CategoriaRef } | Falha {
  const aceitos = opts.grupos ?? gruposAceitos(tipo);
  const permitePagamento = aceitos.includes("pagamento");
  const elegiveis = categorias.filter((c) => aceitos.includes(c.grupo));
  const texto = entrada.trim();

  const incompativel = (c: CategoriaRef): Falha => ({
    ok: false,
    status: 422,
    codigo: "categoria_incompativel",
    mensagem:
      c.grupo === "contribuicao"
        ? `"${c.nome}" é uma contribuição/meta: ainda não pode receber lançamentos pela API.`
        : `A categoria "${c.nome}" não combina com ${tipo === "entrada" ? "uma entrada" : "uma saída"}.`,
    extra: { categorias_aceitas: elegiveis.map((x) => x.nome) },
  });

  // 1) id exato
  if (UUID_RE.test(texto)) {
    const c = categorias.find((x) => x.id.toLowerCase() === texto.toLowerCase());
    if (!c) {
      return { ok: false, status: 422, codigo: "categoria_nao_encontrada", mensagem: "categoria não existe neste workspace." };
    }
    if (c.grupo === "pagamento" && !permitePagamento) {
      return { ok: false, status: 422, codigo: "categoria_e_forma_de_pagamento", mensagem: MSG_FORMA };
    }
    return aceitos.includes(c.grupo) ? { ok: true, categoria: c } : incompativel(c);
  }

  const n = norm(texto);
  if (!n) {
    return { ok: false, status: 400, codigo: "requisicao_invalida", mensagem: "categoria vazia." };
  }

  // 2) forma de pagamento disfarçada de categoria
  if (!permitePagamento && ehFormaDePagamento(n, categorias, cartoes)) {
    return {
      ok: false,
      status: 422,
      codigo: "categoria_e_forma_de_pagamento",
      mensagem: MSG_FORMA,
      extra: { sugestoes: sugestoes(n, elegiveis) },
    };
  }

  // 3) nome exato (com ou sem o texto entre parênteses)
  const exatas = elegiveis.filter((c) => norm(c.nome) === n || baseNome(c.nome) === n);
  if (exatas.length === 1) return { ok: true, categoria: exatas[0] };
  if (exatas.length > 1) return ambigua(exatas);

  // 4) nome parcial único
  // Só aceita o texto como pedaço do nome ("delivery" → "iFood / Delivery").
  // Frase maior que contém um nome ("mercado livre compras") NÃO vira "Mercado":
  // o agente deve escolher a categoria de verdade.
  const parciais = elegiveis.filter((c) => baseNome(c.nome).includes(n));
  if (parciais.length === 1) return { ok: true, categoria: parciais[0] };
  if (parciais.length > 1) return ambigua(parciais);

  // 5) existe, mas em grupo que não combina com o tipo
  const fora = categorias.find(
    (c) => (permitePagamento || c.grupo !== "pagamento") && (norm(c.nome) === n || baseNome(c.nome) === n),
  );
  if (fora) return incompativel(fora);

  return {
    ok: false,
    status: 422,
    codigo: "categoria_nao_encontrada",
    mensagem: `Não encontrei a categoria "${texto}". Escolha uma da lista ou crie a categoria com criar_categoria (POST /api/agent/categorias).`,
    extra: { sugestoes: sugestoes(n, elegiveis), pode_sugerir_criacao: true },
  };
}

function ambigua(lista: CategoriaRef[]): Falha {
  return {
    ok: false,
    status: 422,
    codigo: "categoria_ambigua",
    mensagem: "Mais de uma categoria combina com esse nome. Informe o id ou um nome mais específico.",
    extra: { candidatas: lista.map((c) => ({ id: c.id, nome: c.nome })) },
  };
}

export function resolveCartao(entrada: string, cartoes: CartaoRef[]): { ok: true; cartao: CartaoRef } | Falha {
  const texto = entrada.trim();
  if (UUID_RE.test(texto)) {
    const c = cartoes.find((x) => x.id.toLowerCase() === texto.toLowerCase());
    if (c) return { ok: true, cartao: c };
  } else {
    const n = norm(texto);
    const exatos = cartoes.filter((c) => norm(c.nome) === n);
    if (exatos.length === 1) return { ok: true, cartao: exatos[0] };
    const parciais = cartoes.filter((c) => norm(c.nome).includes(n));
    if (parciais.length === 1) return { ok: true, cartao: parciais[0] };
    if (parciais.length > 1) {
      return {
        ok: false,
        status: 422,
        codigo: "cartao_ambiguo",
        mensagem: "Mais de um cartão combina com esse nome.",
        extra: { candidatos: parciais.map((c) => c.nome) },
      };
    }
  }
  return {
    ok: false,
    status: 422,
    codigo: "cartao_nao_encontrado",
    mensagem: `Não encontrei o cartão "${texto}".`,
    extra: { cartoes: cartoes.map((c) => c.nome) },
  };
}

export function formasDePagamento(categorias: CategoriaRef[]): string[] {
  const nomes = categorias.filter((c) => c.grupo === "pagamento").map((c) => c.nome);
  return nomes.length ? nomes : FORMAS_PADRAO;
}

export function resolveFormaPagamento(
  forma: string | undefined,
  cartao: string | undefined,
  categorias: CategoriaRef[],
  cartoes: CartaoRef[],
): { ok: true; forma: string; cardId?: string } | Falha {
  // Compra no cartão: a tela grava o nome do cartão como forma de pagamento.
  if (cartao) {
    const r = resolveCartao(cartao, cartoes);
    return r.ok ? { ok: true, forma: r.cartao.nome, cardId: r.cartao.id } : r;
  }
  if (!forma || !forma.trim()) {
    return {
      ok: false,
      status: 422,
      codigo: "forma_pagamento_obrigatoria",
      mensagem: "Informe forma_pagamento (ex.: Pix, Débito) ou cartao.",
      extra: { formas_de_pagamento: formasDePagamento(categorias), cartoes: cartoes.map((c) => c.nome) },
    };
  }
  const n = norm(forma);
  const formas = formasDePagamento(categorias);
  const achada = formas.find((f) => norm(f) === n || baseNome(f) === n);
  if (achada) return { ok: true, forma: achada };

  const c = cartoes.find((x) => norm(x.nome) === n);
  if (c) return { ok: true, forma: c.nome, cardId: c.id };

  return {
    ok: false,
    status: 422,
    codigo: "forma_pagamento_desconhecida",
    mensagem: `Não conheço a forma de pagamento "${forma}".`,
    extra: { formas_de_pagamento: formas, cartoes: cartoes.map((x) => x.nome) },
  };
}

/**
 * Categoria padrão para pagamento de dívida. A tela deixa escolher entre as
 * categorias de pagamento; aqui preferimos uma categoria de dívida/empréstimo
 * (essencial) e, se não houver, a primeira de pagamento — como o diálogo da tela.
 */
export function categoriaPadraoDivida(categorias: CategoriaRef[]): CategoriaRef | null {
  const dividas = categorias.find(
    (c) => c.grupo === "essencial" && /divida|emprestimo|parcela|financiamento/.test(norm(c.nome)),
  );
  return dividas ?? categorias.find((c) => c.grupo === "pagamento") ?? null;
}

/** Categoria padrão de aporte: só se houver exatamente uma de contribuição. */
export function categoriaPadraoAporte(categorias: CategoriaRef[]): CategoriaRef | null {
  const lista = categorias.filter((c) => c.grupo === "contribuicao");
  return lista.length === 1 ? lista[0] : null;
}

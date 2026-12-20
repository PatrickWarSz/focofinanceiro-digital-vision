import { describe, expect, test } from "bun:test";
import {
  MENSAGEM_FALHA_CONECTAR,
  MENSAGEM_LIMITE_CHAVES,
  NOME_CHAVE_ASSISTENTE,
  chavesDoAssistente,
  conectarAssistente,
  copiarParaAreaDeTransferencia,
  textoProntoAssistente,
  descricaoCodigo,
  descricaoOperacao,
  enderecos,
  escoposTexto,
  mapAtividade,
  mapChave,
  mensagemErroChave,
  statusChave,
  tempoRelativo,
} from "../src/lib/finance/integracoes";

const agora = new Date("2026-12-16T15:00:00Z");

describe("tempo relativo do último uso", () => {
  test("nunca usada e janelas de tempo", () => {
    expect(tempoRelativo(null, agora)).toBe("nunca usada");
    expect(tempoRelativo("2026-12-16T14:59:40Z", agora)).toBe("agora há pouco");
    expect(tempoRelativo("2026-12-16T14:55:00Z", agora)).toBe("há 5 min");
    expect(tempoRelativo("2026-12-16T12:00:00Z", agora)).toBe("há 3 h");
    expect(tempoRelativo("2026-12-15T12:00:00Z", agora)).toBe("ontem");
    expect(tempoRelativo("2026-12-12T15:00:00Z", agora)).toBe("há 4 dias");
    expect(tempoRelativo("lixo", agora)).toBe("—");
  });
  test("data no futuro (relógio adiantado) não quebra", () => {
    expect(tempoRelativo("2026-12-16T15:05:00Z", agora)).toBe("agora há pouco");
  });
});

describe("textos", () => {
  test("operações conhecidas e desconhecidas", () => {
    expect(descricaoOperacao("criar_lancamento")).toBe("Criou um lançamento");
    expect(descricaoOperacao("chave_revogada")).toBe("Chave revogada");
    expect(descricaoOperacao("operacao_nova_qualquer")).toBe("operacao nova qualquer");
  });
  test("códigos", () => {
    expect(descricaoCodigo(null)).toBeNull();
    expect(descricaoCodigo("repetido")).toContain("não duplicou");
    expect(descricaoCodigo("algo_novo")).toBe("algo novo");
  });
  test("permissões", () => {
    expect(escoposTexto(["read", "write"])).toBe("Consultar e lançar");
    expect(escoposTexto(["read"])).toBe("Só consultar");
    expect(escoposTexto(["write"])).toBe("Lançar");
    expect(escoposTexto([])).toBe("Sem permissões");
  });
  test("endereços sem barra sobrando", () => {
    expect(enderecos("https://financeiro.vexodev.com.br/")).toEqual({
      api: "https://financeiro.vexodev.com.br/api/agent",
      mcp: "https://financeiro.vexodev.com.br/api/mcp",
      manual: "https://financeiro.vexodev.com.br/agentes",
      llms: "https://financeiro.vexodev.com.br/llms.txt",
    });
  });
  test("mensagens de erro amigáveis, sem vazar o erro do banco", () => {
    expect(mensagemErroChave({ message: "limite_de_chaves" })).toContain("10 chaves");
    expect(mensagemErroChave({ message: "nome_invalido" })).toContain("60 caracteres");
    expect(mensagemErroChave({ message: 'relation "x" does not exist' })).not.toContain("relation");
    expect(mensagemErroChave(null)).toContain("Tenta de novo");
  });
});

describe("mapeamento do banco", () => {
  test("chave", () => {
    const c = mapChave({ id: "1", nome: "Muse", prefixo: "ffk_abc", escopos: ["read"], criado_em: "2026-12-01", ultimo_uso_em: null, revogada_em: null });
    expect(c).toMatchObject({ nome: "Muse", ultimoUsoEm: null, escopos: ["read"] });
    expect(statusChave(c)).toBe("ativa");
    expect(statusChave({ ...c, revogadaEm: "2026-12-02" })).toBe("revogada");
  });
  test("atividade", () => {
    expect(mapAtividade({ id: "7", criado_em: "x", operacao: "me", status: "erro", codigo: "c", chave_nome: null })).toEqual({
      id: 7, criadoEm: "x", operacao: "me", status: "erro", codigo: "c", chaveNome: null,
    });
    expect(mapAtividade({ id: 1, criado_em: "x", operacao: "me", status: "outra" }).status).toBe("ok");
  });
});

// ---------------------------------------------------------------------------
// Pacote B: botão "Conectar meu assistente"
// ---------------------------------------------------------------------------
const ck = (o: Record<string, unknown> = {}) =>
  mapChave({ id: "k1", nome: NOME_CHAVE_ASSISTENTE, prefixo: "ffk_abc", escopos: ["read", "write"], criado_em: "2026-12-17", ultimo_uso_em: null, revogada_em: null, ...o });

describe("texto pronto para o assistente", () => {
  const texto = textoProntoAssistente("https://financeiro.vexodev.com.br/");

  test("pede para operar o FocoFinanceiro e ler o manual antes de lançar", () => {
    expect(texto).toContain("FocoFinanceiro");
    expect(texto).toContain("https://financeiro.vexodev.com.br/llms.txt");
    expect(texto).toContain("Antes de lançar qualquer coisa, leia o manual");
  });
  test("manda pegar a chave pelo cofre e nunca colar na conversa", () => {
    expect(texto).toContain("cofre seguro");
    expect(texto).toContain("Nunca me peça para colar a chave aqui");
  });
  test("sugere um primeiro teste pequeno", () => {
    expect(texto).toContain("R$ 1,00");
    expect(texto).toContain("teste");
  });
  test("não contém chave nenhuma nem jargão técnico", () => {
    expect(texto).not.toMatch(/ffk_/);
    expect(texto).not.toMatch(/Bearer|API|MCP|token|endpoint/i);
  });
  test("usa o endereço do próprio site, sem barra sobrando", () => {
    expect(textoProntoAssistente("http://localhost:3000///")).toContain("http://localhost:3000/llms.txt");
  });
});

describe("conectar pelo botão", () => {
  test("gera chave com nome padrão e permissão Consultar e lançar", async () => {
    const chamadas: Array<[string, boolean]> = [];
    const r = await conectarAssistente([], {
      gerar: async (nome, lancar) => (chamadas.push([nome, lancar]), { id: "n1", chave: "ffk_" + "a".repeat(64) }),
      revogar: async () => {},
    });
    expect(chamadas).toEqual([["Meu assistente", true]]);
    expect(r.nova.id).toBe("n1");
    expect(r.revogadas).toEqual([]);
  });

  test("primeira conexão não revoga nada, mesmo com outras chaves na conta", async () => {
    const revogadas: string[] = [];
    await conectarAssistente([ck({ id: "x", nome: "Muse" })], {
      gerar: async () => ({ id: "n1", chave: "c" }),
      revogar: async (id) => void revogadas.push(id),
    });
    expect(revogadas).toEqual([]);
  });

  test("troca: cria a nova primeiro e revoga só as chaves 'Meu assistente'", async () => {
    const ordem: string[] = [];
    const r = await conectarAssistente(
      [ck({ id: "velha" }), ck({ id: "muse", nome: "Muse" }), ck({ id: "ja-revogada", revogada_em: "2026-12-01" })],
      {
        gerar: async () => (ordem.push("gerar"), { id: "nova", chave: "c" }),
        revogar: async (id) => void ordem.push("revogar:" + id),
      },
      { trocar: true },
    );
    expect(ordem).toEqual(["gerar", "revogar:velha"]);
    expect(r.revogadas).toEqual(["velha"]);
  });

  test("troca: se não conseguir gerar a nova, não revoga a antiga", async () => {
    const revogadas: string[] = [];
    await expect(
      conectarAssistente([ck({ id: "velha" })], {
        gerar: async () => { throw new Error('relation "x" does not exist'); },
        revogar: async (id) => void revogadas.push(id),
      }, { trocar: true }),
    ).rejects.toThrow(MENSAGEM_FALHA_CONECTAR);
    expect(revogadas).toEqual([]);
  });

  test("troca: falha ao revogar a antiga não derruba; a nova já vale", async () => {
    const r = await conectarAssistente([ck({ id: "velha" })], {
      gerar: async () => ({ id: "nova", chave: "c" }),
      revogar: async () => { throw new Error("rede"); },
    }, { trocar: true });
    expect(r.nova.id).toBe("nova");
    expect(r.falhasRevogacao).toEqual(["velha"]);
  });

  test("limite de 10 chaves: mensagem clara em português, sem erro técnico", async () => {
    const erro = new Error(mensagemErroChave({ message: "limite_de_chaves" }));
    let capturado = "";
    try {
      await conectarAssistente([], { gerar: async () => { throw erro; }, revogar: async () => {} });
    } catch (e) {
      capturado = (e as Error).message;
    }
    expect(capturado).toBe(MENSAGEM_LIMITE_CHAVES);
    expect(capturado).toContain("10 chaves");
    expect(capturado).toContain("Revogue uma chave antiga");
    expect(capturado).not.toMatch(/limite_de_chaves|54000|exception/);
  });

  test("falha qualquer vira mensagem simples", async () => {
    await expect(
      conectarAssistente([], { gerar: async () => { throw new Error("TypeError: fetch failed"); }, revogar: async () => {} }),
    ).rejects.toThrow("Não consegui conectar agora");
  });

  test("identifica só chaves ativas com o nome padrão", () => {
    const lista = [ck({ id: "a" }), ck({ id: "b", nome: "Outra" }), ck({ id: "c", revogada_em: "2026-12-01" })];
    expect(chavesDoAssistente(lista).map((c) => c.id)).toEqual(["a"]);
    expect(chavesDoAssistente(null)).toEqual([]);
  });
});

describe("copiar", () => {
  test("copia e devolve true", async () => {
    let copiado = "";
    const ok = await copiarParaAreaDeTransferencia("olá", { writeText: async (t) => void (copiado = t) });
    expect(ok).toBe(true);
    expect(copiado).toBe("olá");
  });
  test("falha de permissão devolve false sem lançar erro", async () => {
    expect(await copiarParaAreaDeTransferencia("x", { writeText: async () => { throw new Error("negado"); } })).toBe(false);
  });
  test("navegador sem área de transferência devolve false", async () => {
    expect(await copiarParaAreaDeTransferencia("x", null)).toBe(false);
    expect(await copiarParaAreaDeTransferencia("x", undefined)).toBe(false);
    expect(await copiarParaAreaDeTransferencia("x", {})).toBe(false);
  });
});

describe("atividade recente traduz categorias e transferências (Pacote D)", () => {
  test("nenhuma operação nova aparece como texto técnico", () => {
    for (const op of ["criar_categoria", "renomear_categoria", "apagar_categoria", "criar_transferencia", "apagar_transferencia", "transferencias"]) {
      const d = descricaoOperacao(op);
      expect(d).not.toContain("_");
      expect(d[0]).toBe(d[0].toUpperCase());
    }
    expect(descricaoOperacao("criar_categoria")).toBe("Criou uma categoria");
    expect(descricaoOperacao("apagar_categoria")).toBe("Apagou uma categoria");
    expect(descricaoOperacao("criar_transferencia")).toBe("Registrou uma transferência entre contas");
  });
  test("recusas novas viram frase em português", () => {
    for (const c of ["categoria_duplicada", "categoria_com_lancamentos", "destino_incompativel", "destino_nao_encontrado", "nome_e_forma_de_pagamento", "categoria_protegida", "contas_iguais", "transferencia_nao_encontrada", "limite_de_categorias"]) {
      expect(descricaoCodigo(c)).not.toContain("_");
    }
    expect(descricaoCodigo("categoria_com_lancamentos")).toContain("nada foi apagado");
  });
});

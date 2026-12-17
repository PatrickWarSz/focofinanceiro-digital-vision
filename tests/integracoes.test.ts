import { describe, expect, test } from "bun:test";
import {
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

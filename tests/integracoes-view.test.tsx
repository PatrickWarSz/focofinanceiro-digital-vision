import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { IntegracoesView, type IntegracoesViewProps } from "../src/components/finance/IntegracoesPanel";
import type { AtividadeAgente, ChaveAgente } from "../src/lib/finance/integracoes";

const noop = async () => {};
const base: IntegracoesViewProps = {
  origin: "https://financeiro.vexodev.com.br",
  chaves: [],
  atividade: [],
  agora: new Date("2026-12-16T15:00:00Z"),
  onGerar: noop,
  onRevogar: noop,
  onFecharChaveNova: () => {},
  onCopiar: () => {},
};
const chave = (o: Partial<ChaveAgente> = {}): ChaveAgente => ({
  id: "k1", nome: "Muse", prefixo: "ffk_1f11ef5c", escopos: ["read", "write"],
  criadoEm: "2026-12-15T10:00:00Z", ultimoUsoEm: "2026-12-16T14:55:00Z", revogadaEm: null, ...o,
});
const html = (p: Partial<IntegracoesViewProps>) => renderToStaticMarkup(<IntegracoesView {...base} {...p} />);

describe("tela de Integrações", () => {
  test("mostra o passo a passo e os endereços para copiar", () => {
    const h = html({});
    expect(h).toContain("Conecte seu agente de IA");
    expect(h).toContain("https://financeiro.vexodev.com.br/api/agent");
    expect(h).toContain("https://financeiro.vexodev.com.br/api/mcp");
    expect(h).toContain("https://financeiro.vexodev.com.br/agentes");
    expect(h).toContain("https://financeiro.vexodev.com.br/llms.txt");
    expect(h).toContain("Nunca</strong> cole a chave");
    expect(h).toContain('href="/agentes"');
  });

  test("estado vazio convida a gerar a primeira chave", () => {
    const h = html({ chaves: [] });
    expect(h).toContain("Nenhuma chave ativa");
    expect(h).toContain("Gerar nova chave");
  });

  test("carregando", () => {
    expect(html({ chaves: null, atividade: null })).toContain("Carregando chaves");
  });

  test("lista chaves ativas com prefixo, permissão e último uso — nunca a chave inteira", () => {
    const h = html({ chaves: [chave()] });
    expect(h).toContain("Muse");
    expect(h).toContain("ffk_1f11ef5c…");
    expect(h).toContain("Consultar e lançar");
    expect(h).toContain("há 5 min");
    expect(h).toContain("Revogar");
    expect(h).not.toMatch(/ffk_[0-9a-f]{20}/);
  });

  test("chave nunca usada e chave revogada separada", () => {
    const h = html({ chaves: [chave({ ultimoUsoEm: null }), chave({ id: "k2", nome: "Antiga", revogadaEm: "2026-12-10T00:00:00Z" })] });
    expect(h).toContain("nunca usada");
    expect(h).toContain("Chaves revogadas (1)");
    expect(h).toContain("Antiga");
  });

  test("chave recém-criada aparece inteira uma vez, com aviso", () => {
    const completa = "ffk_" + "a".repeat(64);
    const h = html({ chaves: [chave()], chaveNova: { id: "k1", nome: "Muse", chave: completa, prefixo: "ffk_aaaaaaaa", escopos: ["read"] } });
    expect(h).toContain(completa);
    expect(h).toContain("guarde agora");
    expect(h).toContain("Já guardei");
  });

  test("atividade traduz operações e destaca erros", () => {
    const atividade: AtividadeAgente[] = [
      { id: 2, criadoEm: "2026-12-16T14:55:00Z", operacao: "criar_lancamento", status: "ok", codigo: null, chaveNome: "Muse" },
      { id: 1, criadoEm: "2026-12-16T14:50:00Z", operacao: "criar_lancamento", status: "erro", codigo: "categoria_e_forma_de_pagamento", chaveNome: "Muse" },
    ];
    const h = html({ chaves: [chave()], atividade });
    expect(h).toContain("Criou um lançamento");
    expect(h).toContain("usou forma de pagamento como categoria");
    expect(h).toContain("text-destructive");
  });

  test("atividade vazia e erro de carregamento", () => {
    expect(html({ atividade: [] })).toContain("Nenhuma atividade ainda");
    expect(html({ chaves: null, atividade: null, erro: "Sessão expirada. Entre de novo." })).toContain("Sessão expirada");
  });
});

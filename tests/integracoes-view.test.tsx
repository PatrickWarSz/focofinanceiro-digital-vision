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
  onConectar: noop,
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

  test("sem chave ainda: mostra o bloco simples com o botão grande e não mostra o texto", () => {
    const h = html({ chaves: [] });
    expect(h).toContain("Conectar meu assistente");
    expect(h).toContain("Seu assistente lança seus gastos por você");
    expect(h).toContain("h-14");
    expect(h).not.toContain("Copiar texto");
    expect(h).not.toContain("<textarea");
  });

  test("ordem para leigo: botão, depois chave, depois o passo a passo técnico recolhido", () => {
    const completa = "ffk_" + "b".repeat(64);
    const h = html({ chaves: [chave({ nome: "Meu assistente" })], chaveNova: { id: "k1", nome: "Meu assistente", chave: completa, prefixo: "ffk_bbbbbbbb", escopos: ["read", "write"] } });
    const iBotao = h.indexOf("Conectar meu assistente");
    const iTexto = h.indexOf("Copiar texto");
    const iChave = h.indexOf("guarde agora");
    const iTecnico = h.indexOf("Para quem entende de tecnologia");
    const iLista = h.indexOf("Suas chaves");
    expect(iBotao).toBeGreaterThan(-1);
    expect(iBotao).toBeLessThan(iTexto);
    expect(iTexto).toBeLessThan(iChave);
    expect(iChave).toBeLessThan(iTecnico);
    expect(iTecnico).toBeLessThan(iLista);
    // recolhido por padrão: <details> sem o atributo open
    expect(h).toMatch(/<details class="group[^"]*">/);
    expect(h).not.toMatch(/<details[^>]* open/);
  });

  test("com a chave recém-criada: texto pronto aparece SEM a chave; a chave aparece só no aviso amarelo", () => {
    const completa = "ffk_" + "c".repeat(64);
    const h = html({ chaves: [chave({ nome: "Meu assistente" })], chaveNova: { id: "k1", nome: "Meu assistente", chave: completa, prefixo: "ffk_cccccccc", escopos: ["read", "write"] } });
    const area = h.match(/<textarea[^>]*>([\s\S]*?)<\/textarea>/);
    expect(area).not.toBeNull();
    expect(area![1]).toContain("https://financeiro.vexodev.com.br/llms.txt");
    expect(area![1]).not.toContain("ffk_");
    expect(h).toContain("readOnly=\"\"");
    expect(h.split(completa).length - 1).toBe(1); // a chave inteira aparece uma única vez na tela
    expect(h).toContain("Esta é sua chave. Guarde no cofre do seu assistente quando ele pedir. Não cole em conversa nem mande foto dela.");
    expect(h).toContain("Copiar texto");
    expect(h).toContain("Copiar chave");
  });

  test("assistente já conectado numa visita nova: mostra o texto e a opção de trocar, sem mostrar chave", () => {
    const h = html({ chaves: [chave({ nome: "Meu assistente" })] });
    expect(h).toContain("Seu assistente já tem uma chave de acesso");
    expect(h).toContain("Copiar texto");
    expect(h).toContain("Trocar a chave do meu assistente");
    expect(h).not.toContain("guarde agora");
    expect(h).not.toMatch(/ffk_[0-9a-f]{20}/);
  });

  test("chave do botão é uma chave normal: aparece na lista com permissão Consultar e lançar e Revogar", () => {
    const h = html({ chaves: [chave({ nome: "Meu assistente" })] });
    expect(h).toContain("Consultar e lançar");
    expect(h).toContain("Revogar");
  });

  test("passo a passo técnico continua inteiro, só recolhido", () => {
    const h = html({});
    expect(h).toContain("Para quem entende de tecnologia");
    expect(h).toContain("Endereço MCP");
    expect(h).toContain("Manual em texto (llms.txt)");
  });

  test("caixa de texto selecionável e rótulo acessível", () => {
    const h = html({ chaves: [chave({ nome: "Meu assistente" })] });
    expect(h).toContain('for="texto-assistente"');
    expect(h).toContain('id="texto-assistente"');
  });
});

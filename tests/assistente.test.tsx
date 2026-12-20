import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistenteView, type AssistenteViewProps } from "../src/components/finance/AssistentePanel";
import {
  conexaoDoAssistente,
  ehConsulta,
  historicoDoAssistente,
  textoDaAcao,
} from "../src/lib/finance/assistente";
import type { AtividadeAgente, ChaveAgente } from "../src/lib/finance/integracoes";

const AGORA = new Date("2026-12-18T15:00:00Z");
const chave = (o: Partial<ChaveAgente> = {}): ChaveAgente => ({
  id: "k1", nome: "Meu assistente", prefixo: "ffk_ab12cd34", escopos: ["read", "write"],
  criadoEm: "2026-12-17T12:00:00Z", ultimoUsoEm: null, revogadaEm: null, ...o,
});
const ativ = (o: Partial<AtividadeAgente> = {}): AtividadeAgente => ({
  id: 1, criadoEm: "2026-12-18T14:50:00Z", operacao: "criar_lancamento", status: "ok", codigo: null, chaveNome: "Meu assistente", ...o,
});

describe("estado da conexão", () => {
  test("sem chave: não conectado, com convite em linguagem simples", () => {
    const c = conexaoDoAssistente([], AGORA);
    expect(c).toMatchObject({ estado: "nao_conectado", chave: null, desde: null, outrasChaves: 0 });
    expect(c.titulo).toBe("Assistente não conectado");
    expect(conexaoDoAssistente(null, AGORA).estado).toBe("nao_conectado");
  });
  test("chave criada e nunca usada: aguardando o assistente", () => {
    const c = conexaoDoAssistente([chave()], AGORA);
    expect(c.estado).toBe("aguardando_uso");
    expect(c.desde).toBe("2026-12-17T12:00:00Z");
    expect(c.detalhe).toContain("Cole o texto");
  });
  test("chave usada: conectado, com o último uso em tempo relativo", () => {
    const c = conexaoDoAssistente([chave({ ultimoUsoEm: "2026-12-18T14:55:00Z" })], AGORA);
    expect(c.estado).toBe("conectado");
    expect(c.detalhe).toBe("Último uso: há 5 min.");
    expect(c.ultimoUso).toBe("2026-12-18T14:55:00Z");
  });
  test("chave revogada não conta como conexão", () => {
    expect(conexaoDoAssistente([chave({ revogadaEm: "2026-12-18T10:00:00Z", ultimoUsoEm: "2026-12-18T09:00:00Z" })], AGORA).estado).toBe("nao_conectado");
  });
  test("escolhe a chave do botão 'Meu assistente'; senão a mais usada; e conta as outras", () => {
    const outra = chave({ id: "k2", nome: "Muse", ultimoUsoEm: "2026-12-18T14:59:00Z" });
    const meu = chave({ id: "k1", ultimoUsoEm: "2026-12-10T10:00:00Z" });
    const c = conexaoDoAssistente([outra, meu], AGORA);
    expect(c.chave?.id).toBe("k1");
    expect(c.outrasChaves).toBe(1);
    const semBotao = conexaoDoAssistente([chave({ id: "a", nome: "A", ultimoUsoEm: "2026-12-01T00:00:00Z" }), chave({ id: "b", nome: "B", ultimoUsoEm: "2026-12-17T00:00:00Z" })], AGORA);
    expect(semBotao.chave?.id).toBe("b");
  });
});

describe("histórico de ações", () => {
  const lista = [ativ({ id: 5, operacao: "me" }), ativ({ id: 4, operacao: "criar_categoria" }), ativ({ id: 3, operacao: "snapshot" }), ativ({ id: 2, operacao: "criar_transferencia" }), ativ({ id: 1, operacao: "apagar_categoria", status: "erro", codigo: "categoria_com_lancamentos" })];
  test("por padrão esconde as consultas e mostra o que mudou", () => {
    expect(historicoDoAssistente(lista).map((a) => a.id)).toEqual([4, 2, 1]);
    expect(historicoDoAssistente(lista, { mostrarConsultas: true })).toHaveLength(5);
    expect(historicoDoAssistente(lista, { limite: 2 })).toHaveLength(2);
    expect(historicoDoAssistente(null)).toEqual([]);
    expect(ehConsulta("me")).toBe(true);
    expect(ehConsulta("criar_lancamento")).toBe(false);
  });
  test("textos em português, com o motivo quando não deu certo", () => {
    expect(textoDaAcao(ativ({ operacao: "criar_categoria" }))).toEqual({ titulo: "Criou uma categoria", detalhe: null });
    const erro = textoDaAcao(ativ({ operacao: "apagar_categoria", status: "erro", codigo: "categoria_com_lancamentos" }));
    expect(erro.titulo).toBe("Apagou uma categoria");
    expect(erro.detalhe).toContain("nada foi apagado");
  });
});

describe("tela da aba Assistente", () => {
  const noop = async () => {};
  const base: AssistenteViewProps = {
    origin: "https://financeiro.vexodev.com.br", chaves: [], atividade: [], erro: null, chaveNova: null, agora: AGORA,
    onConectar: noop, onRevogar: noop, onFecharChaveNova: () => {}, onCopiar: () => true,
  };
  const html = (o: Partial<AssistenteViewProps> = {}) => renderToStaticMarkup(<AssistenteView {...base} {...o} />);

  test("sem assistente: convida a conectar pelo MESMO botão e diz que o programa funciona sem ele", () => {
    const h = html();
    expect(h).toContain("Assistente não conectado");
    expect(h).toContain("Conectar meu assistente");
    expect(h).toContain("Você não precisa de assistente para usar o FocoFinanceiro");
    expect(h).not.toContain("Desconectar meu assistente");
    expect(h).not.toContain("<textarea");
  });
  test("conectado: estado, desde quando, último uso e botão de desconectar", () => {
    const h = html({ chaves: [chave({ ultimoUsoEm: "2026-12-18T14:55:00Z" })] });
    expect(h).toContain("Assistente conectado");
    expect(h).toContain("Último uso: há 5 min.");
    expect(h).toContain("Conectado desde");
    expect(h).toContain("Desconectar meu assistente");
    expect(h).not.toContain("Você não precisa de assistente");
  });
  test("histórico em português, sem as consultas por padrão, com a opção de mostrar", () => {
    const h = html({ chaves: [chave({ ultimoUsoEm: "2026-12-18T14:55:00Z" })], atividade: [ativ({ id: 2, operacao: "me" }), ativ({ id: 1, operacao: "criar_lancamento" })] });
    expect(h).toContain("O que seu assistente fez");
    expect(h).toContain("Criou um lançamento");
    expect(h).not.toContain("Consultou a conta");
    expect(h).toContain("Mostrar também consultas");
    expect(h).toContain("via assistente");
  });
  test("histórico vazio e carregando", () => {
    expect(html({ atividade: [] })).toContain("Nada ainda");
    expect(html({ atividade: null })).toContain("Carregando");
  });
  test("chave nova: aparece UMA vez, no aviso; o texto copiável não a contém", () => {
    const completa = "ffk_" + "e".repeat(64);
    const h = html({
      chaves: [chave()],
      chaveNova: { id: "k1", nome: "Meu assistente", chave: completa, prefixo: "ffk_eeeeeeee", escopos: ["read", "write"] },
    });
    expect(h.split(completa).length - 1).toBe(1);
    expect(h).toContain("Esta é sua chave. Guarde no cofre do seu assistente quando ele pedir.");
    const area = h.match(/<textarea[^>]*>([\s\S]*?)<\/textarea>/);
    expect(area![1]).not.toContain("ffk_");
  });
  test("erro de carregamento aparece em português", () => {
    expect(html({ erro: "Não consegui carregar as integrações." })).toContain("Não consegui carregar as integrações.");
  });
});

describe("a aba está ligada ao resto do programa", () => {
  const ler = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  test("rota, menu lateral e página Mais apontam para /assistente", () => {
    expect(ler("src/routeTree.gen.ts")).toContain("/assistente");
    expect(ler("src/components/layout/AppShell.tsx")).toContain('to="/assistente"');
    expect(ler("src/routes/mais.tsx")).toContain('"/assistente"');
  });
  test("a aba reaproveita o hook e os componentes do botão (nenhuma lógica de gerar chave duplicada)", () => {
    const painel = ler("src/components/finance/AssistentePanel.tsx");
    expect(painel).toContain("useIntegracoes");
    expect(painel).toContain("ConectarAssistente");
    expect(painel).not.toMatch(/gerarChave|revogarChave|supabase/);
    expect(ler("src/components/finance/IntegracoesPanel.tsx")).toContain("useIntegracoes");
  });
  test("selo 'via assistente' chega ao lançamento: a carga da tela lê origem e a lista mostra o selo", () => {
    expect(ler("src/lib/finance/api.ts")).toContain("origem: row.origem ?? undefined");
    const mes = ler("src/routes/mes.$mes.tsx");
    expect(mes).toContain("viaAssistente(t.origem)");
    expect(mes).toContain("via assistente");
  });
});

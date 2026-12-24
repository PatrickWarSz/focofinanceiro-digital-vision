import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { markdownParaHtml, paginaHtml } from "../src/lib/agent/markdown";

describe("markdown da página pública", () => {
  test("títulos, listas, código e links", () => {
    const html = markdownParaHtml("# Título\n\nTexto com `código` e **negrito** e [site](https://x.com).\n\n- um\n- dois\n\n1. a\n2. b");
    expect(html).toContain('<h1 id="titulo">Título</h1>');
    expect(html).toContain("<code>código</code>");
    expect(html).toContain("<strong>negrito</strong>");
    expect(html).toContain('<a href="https://x.com">site</a>');
    expect(html).toContain("<ul><li>um</li><li>dois</li></ul>");
    expect(html).toContain("<ol><li>a</li><li>b</li></ol>");
  });

  test("tabela e bloco de código", () => {
    const html = markdownParaHtml("| A | B |\n|---|---|\n| `x` | y |\n\n```json\n{\"a\": \"<b>\"}\n```");
    expect(html).toContain("<th>A</th>");
    expect(html).toContain("<td><code>x</code></td>");
    expect(html).toContain("<pre><code>{&quot;a&quot;: &quot;&lt;b&gt;&quot;}</code></pre>");
  });

  test("escapa HTML e recusa links perigosos", () => {
    const html = markdownParaHtml("<script>alert(1)</script> [x](javascript:alert(1))");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain('href="javascript');
  });

  test("o manual real renderiza sem sobras de markdown", () => {
    const md = readFileSync(new URL("../src/content/manual-agentes.md", import.meta.url), "utf8");
    const pagina = paginaHtml("Manual", md);
    expect(pagina).toContain("<h2");
    expect(pagina).toContain("Conexão por MCP");
    expect(pagina).not.toContain("**");
    expect(pagina).not.toMatch(/^\|.*\|$/m); // nenhuma tabela ficou como texto cru
    expect((pagina.match(/<table>/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  test("o manual não carrega dados pessoais nem chaves", () => {
    const md = readFileSync(new URL("../src/content/manual-agentes.md", import.meta.url), "utf8");
    expect(md).not.toMatch(/ffk_[0-9a-f]{16}/);
    expect(md).not.toMatch(/serasa|patrick|itaú/i);
    expect(md).toContain("/llms.txt");
  });

  test("o manual documenta toda ferramenta MCP e as operações de categoria e transferência", async () => {
    const md = readFileSync(new URL("../src/content/manual-agentes.md", import.meta.url), "utf8");
    const { FERRAMENTAS } = await import("../src/lib/agent/mcp");
    for (const f of FERRAMENTAS) expect(md).toContain(`\`${f.name}\``);
    for (const trecho of [
      "POST /categorias",
      "PATCH /categorias/{id ou nome}",
      "DELETE /categorias/{id ou nome}?destino=",
      "POST /transferencias",
      "GET /transferencias?mes=",
      "DELETE /transferencias/{id}",
      "categoria_com_lancamentos",
      "categoria_duplicada",
      "destino_incompativel",
      "nome_e_forma_de_pagamento",
      "categoria_protegida",
      "contas_iguais",
      "Dinheiro que só mudou de conta",
      "Apagar categoria nunca apaga lançamento",
      "PUT /saldo-inicial/2026-12",
      "PUT /planejamento/2026-12",
      "POST /cartoes/{id ou nome}/pagamentos",
      "PATCH /cartoes/{id ou nome}",
      "DELETE /cartoes/{id ou nome}/pagamentos/{id do pagamento}",
      "PUT /cartoes/{id ou nome}/fatura-inicial/2026-12",
      "possivel_pagamento_ja_lancado",
      "pagamento_maior_que_o_restante",
      "restante_anterior",
      "o mesmo mês da coluna \"Pago\" da tela",
      "Nunca invente o saldo inicial",
      "Pagamento de fatura de cartão é um registro só",
    ]) expect(md).toContain(trecho);
  });
});

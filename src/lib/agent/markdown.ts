// Renderizador mínimo de Markdown → HTML para a página pública /agentes.
// Cobre só o que o manual usa: títulos, parágrafos, listas, tabelas, blocos de
// código, `código`, **negrito** e [links](url). Todo texto é escapado antes.

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function inline(raw: string): string {
  const codigos: string[] = [];
  let t = esc(raw).replace(/`([^`]+)`/g, (_m, c: string) => {
    codigos.push(`<code>${c}</code>`);
    return `\u0000${codigos.length - 1}\u0000`;
  });
  t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)/g, '<a href="$2">$1</a>');
  // eslint-disable-next-line no-control-regex
  return t.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => codigos[Number(i)]);
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function celulas(linha: string): string[] {
  return linha
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

export function markdownParaHtml(md: string): string {
  const linhas = md.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i];

    if (/^```/.test(l)) {
      const bloco: string[] = [];
      i++;
      while (i < linhas.length && !/^```/.test(linhas[i])) bloco.push(linhas[i++]);
      i++;
      out.push(`<pre><code>${esc(bloco.join("\n"))}</code></pre>`);
      continue;
    }

    const h = /^(#{1,3})\s+(.*)$/.exec(l);
    if (h) {
      const n = h[1].length;
      out.push(`<h${n} id="${slug(h[2])}">${inline(h[2])}</h${n}>`);
      i++;
      continue;
    }

    if (/^\|.*\|\s*$/.test(l) && i + 1 < linhas.length && /^\|[\s:|-]+\|\s*$/.test(linhas[i + 1])) {
      const cab = celulas(l);
      i += 2;
      const corpo: string[][] = [];
      while (i < linhas.length && /^\|.*\|\s*$/.test(linhas[i])) corpo.push(celulas(linhas[i++]));
      out.push(
        `<div class="tabela"><table><thead><tr>${cab.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${corpo
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table></div>`,
      );
      continue;
    }

    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const ordenada = /^\s*\d+\./.test(l);
      const itens: string[] = [];
      while (i < linhas.length && /^\s*([-*]|\d+\.)\s+/.test(linhas[i])) {
        let item = linhas[i].replace(/^\s*([-*]|\d+\.)\s+/, "");
        i++;
        // continuação indentada do mesmo item
        while (i < linhas.length && /^\s{2,}\S/.test(linhas[i]) && !/^\s*([-*]|\d+\.)\s+/.test(linhas[i])) {
          item += " " + linhas[i++].trim();
        }
        itens.push(`<li>${inline(item)}</li>`);
      }
      out.push(ordenada ? `<ol>${itens.join("")}</ol>` : `<ul>${itens.join("")}</ul>`);
      continue;
    }

    if (!l.trim()) {
      i++;
      continue;
    }

    const par: string[] = [];
    while (
      i < linhas.length &&
      linhas[i].trim() &&
      !/^(#{1,3}\s|```|\|.*\|\s*$|\s*([-*]|\d+\.)\s+)/.test(linhas[i])
    ) {
      par.push(linhas[i++].trim());
    }
    out.push(`<p>${inline(par.join(" "))}</p>`);
  }
  return out.join("\n");
}

export function paginaHtml(titulo: string, corpoMd: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<meta name="description" content="Manual público para agentes de IA operarem o FocoFinanceiro por API ou MCP.">
<link rel="alternate" type="text/plain" href="/llms.txt">
<style>
  :root { color-scheme: light dark; --fg:#1b1f24; --bg:#ffffff; --mut:#5b6572; --bd:#d8dee6; --cod:#f1f4f8; --lk:#0a58ca; }
  @media (prefers-color-scheme: dark) { :root { --fg:#e6e9ee; --bg:#14171b; --mut:#9aa5b1; --bd:#2c333b; --cod:#1e2329; --lk:#7db4ff; } }
  body { margin:0; background:var(--bg); color:var(--fg); font:16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 860px; margin: 0 auto; padding: 24px 18px 64px; }
  h1 { font-size: 1.8rem; } h2 { font-size: 1.35rem; margin-top: 2.2rem; border-bottom:1px solid var(--bd); padding-bottom:.3rem; } h3 { font-size: 1.1rem; margin-top: 1.6rem; }
  a { color: var(--lk); }
  code { background: var(--cod); padding: .1em .35em; border-radius: 4px; font: .9em ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  pre { background: var(--cod); padding: 12px 14px; border-radius: 8px; overflow-x: auto; } pre code { background:none; padding:0; }
  .tabela { overflow-x: auto; } table { border-collapse: collapse; width: 100%; font-size: .93rem; }
  th, td { border: 1px solid var(--bd); padding: 6px 9px; text-align: left; vertical-align: top; } th { background: var(--cod); }
  li { margin: .25rem 0; }
</style>
</head>
<body>
<main>
${markdownParaHtml(corpoMd)}
</main>
</body>
</html>
`;
}

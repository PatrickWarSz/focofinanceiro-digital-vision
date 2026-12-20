import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";

const RAIZ = join(import.meta.dir, "..");
const ler = (p: string) => readFileSync(join(RAIZ, p), "utf8");

function arquivos(dir: string, ext = /\.(ts|tsx|js|md|sql|json|txt)$/): string[] {
  const abs = join(RAIZ, dir);
  if (!existsSync(abs)) return [];
  const out: string[] = [];
  for (const nome of readdirSync(abs)) {
    const p = join(abs, nome);
    if (statSync(p).isDirectory()) out.push(...arquivos(relative(RAIZ, p), ext));
    // Sempre com "/": no Windows relative() devolve "\\", e os padrões abaixo esperam "/".
    else if (ext.test(nome)) out.push(relative(RAIZ, p).split("\\").join("/"));
  }
  return out;
}
const CODIGO = [...arquivos("src"), ...arquivos("public"), ...arquivos("db"), ...arquivos("supabase")];

describe("IA interna removida", () => {
  test("arquivos da IA interna não existem mais", () => {
    for (const p of [
      "src/lib/ai-parse.functions.ts",
      "src/lib/ai.functions.ts",
      "src/lib/ai-gateway.server.ts",
      "src/lib/coach.functions.ts",
      "src/routes/coach.tsx",
      "src/components/finance/VoiceCapture.tsx",
      "src/lib/api/example.functions.ts",
    ]) expect(existsSync(join(RAIZ, p))).toBe(false);
  });

  test("nenhuma referência a Gemini ou ao gateway de IA no código", () => {
    const proibido = /gemini|generativelanguage|GEMINI_API_KEY|lovableAiChat|ai-gateway/i;
    const achados = CODIGO.filter((p) => proibido.test(ler(p)));
    expect(achados).toEqual([]);
  });

  test("nenhuma tela ou rota tem o botão \"Falar / Digitar\" nem o VoiceCapture (resíduo do Pacote C)", () => {
    const residuo = /Falar\s*\/\s*Digitar|VoiceCapture|voiceOpen|setVoiceOpen/;
    const achados = [...arquivos("src/routes"), ...arquivos("src/components")].filter((p) => residuo.test(ler(p)));
    expect(achados).toEqual([]);
  });

  test("menu, tela do Ano e árvore de rotas não apontam mais para /coach", () => {
    for (const p of ["src/components/layout/AppShell.tsx", "src/routes/ano.tsx", "src/routeTree.gen.ts", "src/routes/mes.$mes.tsx"]) {
      expect(ler(p)).not.toMatch(/\/coach|Consultor IA|VoiceCapture/);
    }
  });
});

describe("funções do servidor fechadas", () => {
  test("não existe nenhuma server function aberta (createServerFn) no app", () => {
    const achados = arquivos("src").filter((p) => ler(p).includes("createServerFn("));
    expect(achados).toEqual([]);
  });

  test("só rotas de API de agentes, MCP e páginas públicas de manual têm handlers de servidor", () => {
    const comServidor = arquivos("src/routes").filter((p) => /\bserver:\s*\{/.test(ler(p)));
    const permitido = /api\.agent\..+\.ts$|api\.mcp\.ts$|llms\[\.\]txt\.ts$|\/agentes\.ts$/;
    expect(comServidor.filter((p) => !permitido.test(p))).toEqual([]);
    expect(comServidor.length).toBeGreaterThan(10);
  });

  test("cada rota /api/agent só delega para handlers.server (sem lógica própria)", () => {
    for (const p of arquivos("src/routes").filter((x) => /api\.agent\./.test(x))) {
      const t = ler(p);
      expect(t).toContain("@/lib/agent/handlers.server");
      expect(t).not.toMatch(/createClient|fetch\(|supabase/);
    }
  });

  test("todo handler de agente passa por runAgent (chave obrigatória + limite de chamadas); o MCP exige chave", () => {
    const t = ler("src/lib/agent/handlers.server.ts");
    const blocos = t.split(/\nexport (?:const|async function) /).slice(1);
    const handlers = blocos.filter((b) => b.startsWith("handle"));
    expect(handlers.length).toBeGreaterThanOrEqual(15);
    for (const b of handlers) {
      if (b.startsWith("handleMcp")) {
        expect(b).toContain("extractKey(request)");
        expect(b).toContain("chave_ausente");
        expect(b).toContain("checkRate(");
      } else {
        expect(b).toContain("runAgent(");
      }
    }
    const http = ler("src/lib/agent/http.ts");
    expect(http).toContain("chave_ausente");
    expect(http).toContain("checkRate(");
  });

  test("código do app nunca usa a chave service_role", () => {
    const achados = arquivos("src").filter((p) => /SERVICE_ROLE/.test(ler(p)));
    expect(achados).toEqual([]);
  });
});

describe("segredos fora do repositório", () => {
  test(".env não está versionado e o .gitignore protege .env e .env.*", () => {
    const g = ler(".gitignore");
    expect(g).toMatch(/^\.env$/m);
    expect(g).toMatch(/^\.env\.\*$/m);
    expect(g).toMatch(/^!\.env\.example$/m);
    const r = spawnSync("git", ["ls-files", "--", ".env"], { cwd: RAIZ, encoding: "utf8" });
    if (r.status === 0) expect(r.stdout.trim()).toBe("");
  });

  test(".env.example documenta as variáveis e não tem valor real", () => {
    const t = ler(".env.example");
    const vars = t.split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split("=")[0]);
    expect(vars).toEqual(expect.arrayContaining(["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY", "VITE_AUTH_HUB_URL"]));
    expect(t).not.toMatch(/eyJ[A-Za-z0-9_-]{10}|AIza|sk-[A-Za-z0-9]{10}|\$aact_|[a-z0-9]{20}\.supabase\.co/);
    expect(t).not.toMatch(/GEMINI/);
  });

  test("nenhum token, JWT ou chave de API em arquivo versionado", () => {
    const padroes = [
      /eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/, // JWT
      /AIza[0-9A-Za-z_-]{20,}/,
      /\$aact_[0-9A-Za-z_-]{20,}/,
      /sk-[A-Za-z0-9]{24,}/,
      /ffk_[0-9a-f]{64}/, // chave de agente completa
    ];
    const achados: string[] = [];
    for (const p of [...CODIGO, ".env.example", "README.md"]) {
      if (!existsSync(join(RAIZ, p))) continue;
      const t = ler(p);
      for (const re of padroes) if (re.test(t)) achados.push(`${p} (${re.source.slice(0, 12)})`);
    }
    expect(achados).toEqual([]);
  });
});

describe("Edge Functions versionadas", () => {
  const F = (n: string) => ler(`supabase/functions/${n}/index.ts`);

  test("as quatro funções do Asaas estão no Git", () => {
    for (const n of ["asaas-checkout", "asaas-cancel-sub", "asaas-customer", "asaas-webhook"]) {
      expect(existsSync(join(RAIZ, `supabase/functions/${n}/index.ts`))).toBe(true);
      expect(existsSync(join(RAIZ, `supabase/functions/${n}/deno.json`))).toBe(true);
    }
  });
  test("funções chamadas pelo usuário exigem token e admin do workspace", () => {
    for (const n of ["asaas-checkout", "asaas-cancel-sub", "asaas-customer"]) {
      const t = F(n);
      expect(t).toContain("verifySupabaseToken(req)");
      expect(t).toContain("verifyWorkspaceAdmin(");
      expect(t).toMatch(/status: 401/);
      expect(t).toMatch(/status: 403/);
    }
  });
  test("checkout: preço vem do servidor, nunca do cliente", () => {
    const t = F("asaas-checkout");
    expect(t).toContain("PRICING[workspace.plano_atual]");
    expect(t).not.toMatch(/const \{[^}]*\bvalue\b[^}]*\} = JSON\.parse/);
  });
  test("webhook versionado valida o token; a proposta acrescenta idempotência", () => {
    expect(F("asaas-webhook")).toContain("asaas-access-token");
    const p = ler("supabase/propostas/asaas-webhook/index.ts");
    expect(p).toContain("tokenConfere(");
    expect(p).toContain("asaas_webhook_eventos");
    expect(p).toContain("23505");
    expect(p).not.toMatch(/error\.message\s*,\s*\{\s*status/);
    expect(ler("db/20261218_asaas_webhook_eventos.sql")).toMatch(/create table if not exists/i);
    expect(ler("db/20261218_asaas_webhook_eventos.sql")).toMatch(/enable row level security/i);
  });
});

describe("saída segura e dados locais", () => {
  test("Sair e a tela de assinatura usam a saída que limpa dados do aparelho", () => {
    expect(ler("src/components/layout/UserMenu.tsx")).toContain("sairDoFinanceiro()");
    const menu = ler("src/components/layout/UserMenu.tsx");
    const botaoSair = menu.slice(menu.indexOf("const handleLogout"), menu.indexOf("return (\n    <DropdownMenu>"));
    expect(botaoSair).toContain("sairDoFinanceiro()");
    expect(botaoSair).not.toContain("signOut"); // o logout manual nunca sai "pela metade"
    expect(ler("src/components/auth/AuthGuard.tsx")).toContain("sairDoFinanceiro()");
    expect(ler("src/components/auth/AuthGuard.tsx")).toContain("limparDadosLocaisDoNavegador");
  });
  test("nomes de chave locais não divergem entre a limpeza e quem grava", () => {
    expect(ler("src/lib/offline/snapshot.ts")).toContain("PREFIXO_SNAPSHOT");
    expect(ler("src/lib/offline/outbox.ts")).toContain("CHAVE_FILA_OUTBOX");
    expect(ler("src/components/auth/AuthGuard.tsx")).toContain("CHAVE_ACESSO_LIBERADO");
    expect(ler("src/lib/finance/store.tsx")).toContain("focofinanceiro:ano:");
  });
});

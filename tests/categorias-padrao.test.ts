import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { destinosPossiveis } from "../src/components/finance/CategoriasManager";
import { agentCategorias } from "../src/lib/agent/core";
import {
  CATALOGO_OPCIONAL,
  SEMENTE,
  TAMANHO_SEMENTE_ANTIGA_DO_BANCO,
  catalogoDisponivel,
  nomeBase,
  sementeFaltante,
} from "../src/lib/finance/categorias-padrao";
import type { Category } from "../src/lib/finance/types";

const ler = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const cat = (nome: string, grupo: Category["grupo"], id = nome): Category => ({ id, nome, grupo });

describe("semente enxuta", () => {
  test("conta nova nasce com 28 categorias (eram 64): 3 + 10 + 9 + 4 + 2", () => {
    expect(Object.fromEntries(Object.entries(SEMENTE).map(([g, l]) => [g, l.length]))).toEqual({
      entrada: 3, essencial: 10, nao_essencial: 9, pagamento: 4, contribuicao: 2,
    });
    expect(Object.values(SEMENTE).flat()).toHaveLength(28);
  });
  test("nenhuma duplicidade de nome-base dentro de um grupo, nem entre semente e catálogo", () => {
    for (const [g, lista] of Object.entries(SEMENTE)) {
      const bases = lista.map(nomeBase);
      expect(new Set(bases).size).toBe(bases.length);
      if (g === "essencial" || g === "nao_essencial") {
        for (const n of CATALOGO_OPCIONAL[g]) expect(bases).not.toContain(nomeBase(n));
      }
    }
    for (const lista of Object.values(CATALOGO_OPCIONAL)) {
      const bases = lista.map(nomeBase);
      expect(new Set(bases).size).toBe(bases.length);
    }
    // uma ideia, um nome: nada do que a semente tem em essenciais repete algo dos não essenciais
    const todos = [...SEMENTE.essencial, ...SEMENTE.nao_essencial, ...CATALOGO_OPCIONAL.essencial, ...CATALOGO_OPCIONAL.nao_essencial].map(nomeBase);
    expect(new Set(todos).size).toBe(todos.length);
  });
  test("as duplicidades conceituais da lista antiga sumiram: Mercado fica, Alimentação sai; Combustível fica, Gasolina sai", () => {
    const tudo = [...Object.values(SEMENTE).flat(), ...Object.values(CATALOGO_OPCIONAL).flat()].map(nomeBase);
    for (const fica of ["mercado", "combustivel", "saude", "streaming", "lazer", "delivery", "compras"]) expect(tudo).toContain(fica);
    for (const sai of ["alimentacao", "gasolina", "ifood / delivery", "compras em aplicativos", "compras por impulso", "plano de saude (duplicado)"]) expect(tudo).not.toContain(sai);
    // as versões com exemplos entre parênteses viraram o nome simples
    expect(tudo.filter((n) => n === "saude")).toHaveLength(1);
    expect(tudo.filter((n) => n === "lazer")).toHaveLength(1);
  });
  test("nicho vai para o catálogo opcional, não para a semente", () => {
    for (const nicho of ["Condomínio", "Creche / Babá", "Pensão / Ajuda familiar", "Seguro de vida"]) {
      expect(SEMENTE.essencial.map(nomeBase)).not.toContain(nomeBase(nicho));
      expect(CATALOGO_OPCIONAL.essencial.map(nomeBase)).toContain(nomeBase(nicho));
    }
  });
  test("a lista em TypeScript é IDÊNTICA à que o banco cria (db/20261223_categorias_tela_semente.sql)", () => {
    const sql = ler("db/20261223_categorias_tela_semente.sql");
    const bloco = sql.slice(sql.indexOf("insert into public.finan_categorias (workspace_id, nome, grupo) values"));
    const linhas = [...bloco.matchAll(/\(p_workspace_id, '([^']+)', '([^']+)'\)/g)].map((m) => [m[2], m[1]] as const);
    const doBanco: Record<string, string[]> = {};
    for (const [g, n] of linhas) (doBanco[g] ??= []).push(n);
    expect(doBanco).toEqual(SEMENTE);
  });
  test("a semente do banco tinha 18; o cliente só completa conta que não passou disso", () => {
    expect(TAMANHO_SEMENTE_ANTIGA_DO_BANCO).toBe(18);
    const store = ler("src/lib/finance/store.tsx");
    expect(store).toContain("loaded.categorias.length > TAMANHO_SEMENTE_ANTIGA_DO_BANCO");
    expect(ler("src/lib/finance/types.ts")).not.toMatch(/DEFAULT_ESSENCIAIS|DEFAULT_NAO_ESSENCIAIS/);
  });
});

describe("completar e sugerir pelo nome-base", () => {
  test("o que já existe (mesmo com exemplo entre parênteses) não é recriado", () => {
    const existentes = [cat("Saúde (exames, medicamentos, consultas)", "essencial"), cat("Lazer (cinema, restaurante)", "nao_essencial"), cat("Mercado", "essencial")];
    expect(sementeFaltante("essencial", existentes)).not.toContain("Saúde");
    expect(sementeFaltante("essencial", existentes)).not.toContain("Mercado");
    expect(sementeFaltante("nao_essencial", existentes)).not.toContain("Lazer");
    expect(sementeFaltante("essencial", existentes)).toContain("Aluguel");
    expect(sementeFaltante("essencial", [])).toEqual(SEMENTE.essencial);
  });
  test("catálogo disponível: só o que ainda não existe na conta, no mesmo grupo", () => {
    const sem = catalogoDisponivel([]);
    expect(sem.some((i) => i.nome === "Condomínio" && i.grupo === "essencial")).toBe(true);
    const com = catalogoDisponivel([cat("condominio (taxa mensal)", "essencial"), cat("Pets", "nao_essencial")]);
    expect(com.some((i) => i.nome === "Condomínio")).toBe(false);
    expect(com.some((i) => i.nome === "Pets (petiscos, banho e tosa)")).toBe(false);
    expect(com.some((i) => i.nome === "IPTU")).toBe(true);
  });
  test("a API traz o catálogo opcional (sem o que já existe) em GET /categorias", async () => {
    const deps = {
      hoje: () => "2026-12-20",
      rpc: async () => ({
        data: { categorias: [{ id: "1", nome: "Condomínio", grupo: "essencial" }, { id: "2", nome: "Pix", grupo: "pagamento" }], cartoes: [] },
        error: null,
      }),
    };
    const r: any = (await agentCategorias(deps as never, "k")).body;
    const nomes = r.catalogo_opcional.map((c: any) => c.nome);
    expect(nomes).not.toContain("Condomínio");
    expect(nomes).toContain("IPTU");
    expect(r.catalogo_opcional[0]).toHaveProperty("grupo");
  });
});

describe("tela de categorias com as regras da integração", () => {
  test("apagar: destino do mesmo tipo (entrada→entrada, gasto→gasto) e nunca a própria categoria", () => {
    const todas = [cat("Salário", "entrada"), cat("Extra", "entrada"), cat("Mercado", "essencial"), cat("Lazer", "nao_essencial"), cat("Pix", "pagamento"), cat("Reserva", "contribuicao")];
    expect(destinosPossiveis(todas[0], todas).map((c) => c.nome)).toEqual(["Extra"]);
    expect(destinosPossiveis(todas[2], todas).map((c) => c.nome)).toEqual(["Lazer"]);
    expect(destinosPossiveis(todas[3], todas).map((c) => c.nome)).toEqual(["Mercado"]);
  });
  test("o nome não grava mais a cada tecla; criar, renomear e apagar passam pelas regras compartilhadas", () => {
    const m = ler("src/components/finance/CategoriasManager.tsx");
    expect(m).not.toMatch(/updateCategoria\(|addCategoria\(|removeCategoria\(/);
    for (const a of ["criarCategoria", "renomearCategoria", "apagarCategoria", "usoDaCategoria"]) expect(m).toContain(a);
    expect(m).toContain("onBlur={salvar}");
    expect(m).toContain('e.key === "Enter"');
    expect(m).toContain("Eles <strong>não são apagados</strong>");
    const store = ler("src/lib/finance/store.tsx");
    expect(store).toContain('kind === "indisponivel"'); // antes da migração, a tela continua funcionando
    const api = ler("src/lib/finance/api.ts");
    for (const fn of ["finan_criar_categoria", "finan_renomear_categoria", "finan_apagar_categoria", "finan_categoria_uso"]) expect(api).toContain(fn);
  });
  test("recusas viram a frase da integração na tela (a mesma implementação no banco)", () => {
    const sql = ler("db/20261223_categorias_tela_semente.sql");
    expect(sql).toContain("finan_categoria__criar(public.finan_categoria__ws_da_tela(), p_dados, 'tela')");
    expect(sql).toContain("finan_categoria__criar(k.workspace_id, p_dados, 'agente')");
    expect(sql.match(/Já existe a categoria/g)?.length).toBe(2); // criar e renomear: só na implementação interna
  });
});

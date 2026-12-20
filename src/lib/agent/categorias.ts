import { z } from "zod";
import { AgentError, USO, chamar, falhaDoBanco, type AgentDeps, type AgentResult } from "./core";
import { lerCorpo } from "./ops";
import { baseNome, norm, type CategoriaRef, type Falha } from "./resolve";

// Categorias pela integração: criar, renomear e apagar.
// As regras valem para REST e MCP porque os dois chamam as funções abaixo, e a regra final
// (duplicidade, destino, escopo, assinatura) está no banco: db/20261219_agent_categorias.sql.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const nomeSchema = z
  .string({ required_error: "nome é obrigatório", invalid_type_error: "nome deve ser texto" })
  .trim()
  .min(1, "nome é obrigatório")
  .max(60, "nome deve ter até 60 caracteres");

export const criarCategoriaSchema = z.object({
  nome: nomeSchema,
  // O banco responde com mensagem própria para pagamento/contribuição e para grupo inexistente.
  grupo: z.string({ required_error: "grupo é obrigatório (entrada, essencial ou nao_essencial)" }).trim().min(1, "grupo é obrigatório"),
});
export const renomearCategoriaSchema = z.object({ nome: nomeSchema });

interface CatOut {
  id: string;
  nome: string;
  grupo: CategoriaRef["grupo"];
}
interface RespCategoria {
  ok: boolean;
  codigo?: string;
  mensagem?: string;
  categoria?: CatOut;
  destino?: CatOut | null;
  lancamentos?: number;
  lancamentos_movidos?: number;
  compromissos_movidos?: number;
  recorrencias_movidas?: number;
  alterada?: boolean;
  [k: string]: unknown;
}

const comUso = (c: CatOut) => ({ ...c, uso: USO[c.grupo] ?? "" });
const aspas = (s: string) => `"${s}"`;
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function falhou(f: Falha): never {
  throw new AgentError(f.status, f.codigo, f.mensagem, f.extra);
}

/**
 * Acha uma categoria por id ou por nome (sem acento nem caixa, ignorando o texto entre
 * parênteses, como o resolvedor de lançamentos). Nome em dois grupos pede o id.
 */
export function localizarCategoria(
  entrada: string,
  categorias: CategoriaRef[],
  papel: "categoria" | "destino" = "categoria",
): { ok: true; categoria: CategoriaRef } | Falha {
  const texto = entrada.trim();
  const nao = papel === "destino" ? "destino_nao_encontrado" : "categoria_nao_encontrada";
  const amb = papel === "destino" ? "destino_ambiguo" : "categoria_ambigua";
  if (!texto) {
    return { ok: false, status: 400, codigo: "requisicao_invalida", mensagem: `Informe a ${papel === "destino" ? "categoria de destino" : "categoria"} (nome ou id).` };
  }
  if (UUID_RE.test(texto)) {
    const porId = categorias.find((c) => c.id.toLowerCase() === texto.toLowerCase());
    if (porId) return { ok: true, categoria: porId };
    return { ok: false, status: 404, codigo: nao, mensagem: "Categoria não encontrada neste workspace." };
  }
  const n = norm(texto);
  const exatas = categorias.filter((c) => norm(c.nome) === n);
  const achadas = exatas.length ? exatas : categorias.filter((c) => baseNome(c.nome) === n);
  if (achadas.length === 1) return { ok: true, categoria: achadas[0] };
  if (achadas.length > 1) {
    return {
      ok: false,
      status: 422,
      codigo: amb,
      mensagem: `Mais de uma categoria se chama ${aspas(texto)}. Use o id da que você quer.`,
      extra: { candidatas: achadas.map((c) => ({ id: c.id, nome: c.nome, grupo: c.grupo })) },
    };
  }
  const parecidas = categorias
    .filter((c) => norm(c.nome).includes(n) || (n.length >= 3 && n.includes(baseNome(c.nome)) && baseNome(c.nome).length >= 3))
    .slice(0, 5)
    .map((c) => ({ id: c.id, nome: c.nome, grupo: c.grupo }));
  return {
    ok: false,
    status: 404,
    codigo: nao,
    mensagem: `Não encontrei a categoria ${aspas(texto)}. Chame listar_categorias (GET /api/agent/categorias) para ver as que existem.`,
    ...(parecidas.length ? { extra: { parecidas } } : {}),
  };
}

async function referenciasDeCategorias(deps: AgentDeps, key: string): Promise<CategoriaRef[]> {
  const ref = await chamar<{ categorias: CategoriaRef[] }>(deps, "finan_agent_referencias", { p_key: key });
  return ref.categorias ?? [];
}

/** Devolve o id: UUID direto (o banco confere o workspace) ou resolve o nome. */
async function idDaCategoria(
  deps: AgentDeps,
  key: string,
  entrada: string,
  papel: "categoria" | "destino",
  cache: { categorias?: CategoriaRef[] },
): Promise<string> {
  const texto = entrada.trim();
  if (UUID_RE.test(texto)) return texto.toLowerCase();
  cache.categorias ??= await referenciasDeCategorias(deps, key);
  const r = localizarCategoria(texto, cache.categorias, papel);
  if (!r.ok) falhou(r);
  return r.categoria.id;
}

// ---------------------------------------------------------------------------
// POST /api/agent/categorias
// ---------------------------------------------------------------------------
export async function agentCriarCategoria(deps: AgentDeps, key: string, corpo: unknown): Promise<AgentResult> {
  const d = lerCorpo(criarCategoriaSchema, corpo);
  const resp = await chamar<RespCategoria>(deps, "finan_agent_criar_categoria", {
    p_key: key,
    p_dados: { nome: d.nome, grupo: d.grupo },
  });
  if (!resp.ok) falhaDoBanco(resp);
  const cat = resp.categoria!;
  return {
    status: 201,
    body: {
      criada: true,
      categoria: comUso(cat),
      proximo_passo: `Use ${aspas(cat.nome)} no campo categoria dos lançamentos${cat.grupo === "entrada" ? " tipo=entrada" : " tipo=saida"}.`,
    },
  };
}

// ---------------------------------------------------------------------------
// PATCH /api/agent/categorias/{id ou nome}
// ---------------------------------------------------------------------------
export async function agentRenomearCategoria(
  deps: AgentDeps,
  key: string,
  ref: string,
  corpo: unknown,
): Promise<AgentResult> {
  const d = lerCorpo(renomearCategoriaSchema, corpo);
  const id = await idDaCategoria(deps, key, ref, "categoria", {});
  const resp = await chamar<RespCategoria>(deps, "finan_agent_renomear_categoria", {
    p_key: key,
    p_id: id,
    p_dados: { nome: d.nome },
  });
  if (!resp.ok) falhaDoBanco(resp);
  const cat = resp.categoria!;
  const n = resp.lancamentos ?? 0;
  return {
    status: 200,
    body: {
      alterada: !!resp.alterada,
      categoria: comUso(cat),
      lancamentos: n,
      mensagem: resp.alterada
        ? `Categoria renomeada para ${aspas(cat.nome)}. O grupo e os ${plural(n, "lançamento", "lançamentos")} continuam como estavam.`
        : `A categoria já se chama ${aspas(cat.nome)}. Nada mudou.`,
    },
  };
}

// ---------------------------------------------------------------------------
// DELETE /api/agent/categorias/{id ou nome}?destino=
// ---------------------------------------------------------------------------
export async function agentApagarCategoria(
  deps: AgentDeps,
  key: string,
  ref: string,
  destino?: string | null,
): Promise<AgentResult> {
  const cache: { categorias?: CategoriaRef[] } = {};
  const id = await idDaCategoria(deps, key, ref, "categoria", cache);
  const destinoTexto = destino?.trim() || "";
  const destinoId = destinoTexto ? await idDaCategoria(deps, key, destinoTexto, "destino", cache) : null;

  const resp = await chamar<RespCategoria>(deps, "finan_agent_apagar_categoria", {
    p_key: key,
    p_id: id,
    p_dados: destinoId ? { destino_id: destinoId } : {},
  });
  if (!resp.ok) falhaDoBanco(resp);

  const cat = resp.categoria!;
  const mov = resp.lancamentos_movidos ?? 0;
  const dest = resp.destino ?? null;
  return {
    status: 200,
    body: {
      apagada: true,
      categoria: cat,
      destino: dest,
      lancamentos_movidos: mov,
      compromissos_movidos: resp.compromissos_movidos ?? 0,
      recorrencias_movidas: resp.recorrencias_movidas ?? 0,
      mensagem: dest
        ? `Categoria ${aspas(cat.nome)} apagada. ${plural(mov, "lançamento foi movido", "lançamentos foram movidos")} para ${aspas(dest.nome)}; nenhum lançamento foi apagado.`
        : `Categoria ${aspas(cat.nome)} apagada. Ela não tinha lançamentos.`,
    },
  };
}

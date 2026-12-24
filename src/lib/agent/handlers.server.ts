import { AgentError, agentCategorias, agentCriarLancamento, agentMe, agentMes } from "./core";
import { agentApagarCategoria, agentCriarCategoria, agentRenomearCategoria } from "./categorias";
import { agentAjustarFaturaInicial, agentApagarPagamentoFatura, agentCartoes, agentCriarCartao, agentEditarCartao, agentRegistrarPagamentoFatura } from "./cartoes";
import { agentAjustarPlanejamento, agentAjustarSaldoInicial, agentPlanejamento, agentSaldoInicial } from "./saldo";
import { agentApagarTransferencia, agentCriarTransferencia, agentListarTransferencias } from "./transferencias";
import {
  agentAjustarDivida,
  agentApagarLancamento,
  agentCancelarCompromisso,
  agentContribuirMeta,
  agentCriarCompromisso,
  agentDividas,
  agentEditarLancamento,
  agentListarCompromissos,
  agentListarLancamentos,
  agentMetas,
  agentPagarCompromisso,
  agentPagarDivida,
} from "./ops";

import { checkRate, clientIp, extractKey, readJsonBody, runAgent } from "./http";
import { tratarMensagemMcp, type RpcRequest, type RpcResponse } from "./mcp";
import { createAgentDeps } from "./supabase.server";

// Ponte entre as rotas /api/agent/* e a lógica em core.ts.

export const handleMe = (request: Request) => runAgent(request, (key) => agentMe(createAgentDeps(), key));

export const handleCategorias = (request: Request) =>
  runAgent(request, (key) => agentCategorias(createAgentDeps(), key));

export const handleMes = (request: Request, periodo: string) =>
  runAgent(request, (key) => agentMes(createAgentDeps(), key, periodo));

export const handleCriarLancamento = (request: Request) =>
  runAgent(request, async (key) => {
    const corpo = await readJsonBody(request);
    return agentCriarLancamento(createAgentDeps(), key, corpo, request.headers.get("idempotency-key"));
  });

// ---------------------------------------------------------------------------
// Etapa 2
// ---------------------------------------------------------------------------
const idem = (request: Request) => request.headers.get("idempotency-key");
const query = (request: Request) => new URL(request.url).searchParams;

export const handleListarLancamentos = (request: Request) =>
  runAgent(request, (key) => {
    const q = query(request);
    return agentListarLancamentos(createAgentDeps(), key, {
      mes: q.get("mes"),
      categoria: q.get("categoria"),
      tipo: q.get("tipo"),
    });
  });

export const handleEditarLancamento = (request: Request, id: string) =>
  runAgent(request, async (key) => agentEditarLancamento(createAgentDeps(), key, id, await readJsonBody(request)));

export const handleApagarLancamento = (request: Request, id: string) =>
  runAgent(request, (key) => {
    const confirmar = ["true", "1", "sim"].includes((query(request).get("confirmar") ?? "").toLowerCase());
    return agentApagarLancamento(createAgentDeps(), key, id, confirmar);
  });

export const handleCartoes = (request: Request) =>
  runAgent(request, (key) => agentCartoes(createAgentDeps(), key, query(request).get("mes")));

export const handleCriarCartao = (request: Request) =>
  runAgent(request, async (key) => agentCriarCartao(createAgentDeps(), key, await readJsonBody(request)));

export const handleEditarCartao = (request: Request, id: string) =>
  runAgent(request, async (key) => agentEditarCartao(createAgentDeps(), key, id, await readJsonBody(request)));

export const handlePagamentoFatura = (request: Request, id: string) =>
  runAgent(request, async (key) =>
    agentRegistrarPagamentoFatura(createAgentDeps(), key, id, await readJsonBody(request), idem(request)),
  );

export const handleApagarPagamentoFatura = (request: Request, id: string, pagamentoId: string) =>
  runAgent(request, (key) => agentApagarPagamentoFatura(createAgentDeps(), key, id, pagamentoId));

export const handleFaturaInicial = (request: Request, id: string, periodo: string) =>
  runAgent(request, async (key) =>
    agentAjustarFaturaInicial(createAgentDeps(), key, id, periodo, await readJsonBody(request)),
  );

export const handleSaldoInicial = (request: Request, periodo: string) =>
  runAgent(request, (key) => agentSaldoInicial(createAgentDeps(), key, periodo));

export const handleAjustarSaldoInicial = (request: Request, periodo: string) =>
  runAgent(request, async (key) => agentAjustarSaldoInicial(createAgentDeps(), key, periodo, await readJsonBody(request)));

export const handlePlanejamento = (request: Request, periodo: string) =>
  runAgent(request, (key) => agentPlanejamento(createAgentDeps(), key, periodo));

export const handleAjustarPlanejamento = (request: Request, periodo: string) =>
  runAgent(request, async (key) => agentAjustarPlanejamento(createAgentDeps(), key, periodo, await readJsonBody(request)));

export const handleCriarCategoria = (request: Request) =>
  runAgent(request, async (key) => agentCriarCategoria(createAgentDeps(), key, await readJsonBody(request)));

export const handleRenomearCategoria = (request: Request, id: string) =>
  runAgent(request, async (key) => agentRenomearCategoria(createAgentDeps(), key, id, await readJsonBody(request)));

export const handleApagarCategoria = (request: Request, id: string) =>
  runAgent(request, (key) =>
    agentApagarCategoria(createAgentDeps(), key, id, query(request).get("destino")),
  );

export const handleListarTransferencias = (request: Request) =>
  runAgent(request, (key) => agentListarTransferencias(createAgentDeps(), key, query(request).get("mes")));

export const handleCriarTransferencia = (request: Request) =>
  runAgent(request, async (key) =>
    agentCriarTransferencia(createAgentDeps(), key, await readJsonBody(request), idem(request)),
  );

export const handleApagarTransferencia = (request: Request, id: string) =>
  runAgent(request, (key) => agentApagarTransferencia(createAgentDeps(), key, id));

export const handleDividas = (request: Request) => runAgent(request, (key) => agentDividas(createAgentDeps(), key));

export const handlePagarDivida = (request: Request, id: string) =>
  runAgent(request, async (key) =>
    agentPagarDivida(createAgentDeps(), key, id, await readJsonBody(request), idem(request)),
  );

export const handleAjustarDivida = (request: Request, id: string) =>
  runAgent(request, async (key) =>
    agentAjustarDivida(createAgentDeps(), key, id, await readJsonBody(request), idem(request)),
  );

export const handleMetas = (request: Request) => runAgent(request, (key) => agentMetas(createAgentDeps(), key));

export const handleContribuirMeta = (request: Request, id: string) =>
  runAgent(request, async (key) =>
    agentContribuirMeta(createAgentDeps(), key, id, await readJsonBody(request), idem(request)),
  );

export const handleListarCompromissos = (request: Request) =>
  runAgent(request, (key) => {
    const q = query(request);
    return agentListarCompromissos(createAgentDeps(), key, { status: q.get("status"), mes: q.get("mes") });
  });

export const handleCriarCompromisso = (request: Request) =>
  runAgent(request, async (key) =>
    agentCriarCompromisso(createAgentDeps(), key, await readJsonBody(request), idem(request)),
  );

export const handlePagarCompromisso = (request: Request, id: string) =>
  runAgent(request, async (key) => {
    // Corpo opcional: sem corpo, usa os dados do próprio compromisso.
    const texto = await request.text();
    const corpo = texto.trim() ? safeJson(texto) : {};
    return agentPagarCompromisso(createAgentDeps(), key, id, corpo);
  });

export const handleCancelarCompromisso = (request: Request, id: string) =>
  runAgent(request, (key) => agentCancelarCompromisso(createAgentDeps(), key, id));

function safeJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    throw new AgentError(400, "json_invalido", "O corpo não é um JSON válido.");
  }
}

// ---------------------------------------------------------------------------
// Etapa 3: páginas públicas e servidor MCP
// ---------------------------------------------------------------------------

const MAX_MCP_BODY = 64 * 1024;

function jsonMcp(status: number, body: unknown, extra: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      ...(body === null ? {} : { "content-type": "application/json; charset=utf-8" }),
      "cache-control": "no-store",
      ...extra,
    },
  });
}

export async function handleMcp(request: Request): Promise<Response> {
  const requestId = crypto.randomUUID();
  const erro = (status: number, codigo: string, mensagem: string, extra: Record<string, string> = {}) =>
    jsonMcp(status, { ok: false, codigo, mensagem, request_id: requestId }, { "x-request-id": requestId, ...extra });

  if (request.method !== "POST") {
    return erro(405, "metodo_nao_permitido", "Use POST com JSON-RPC.", { allow: "POST" });
  }
  const origem = request.headers.get("origin");
  if (origem && origem !== new URL(request.url).origin) {
    return erro(403, "origem_nao_permitida", "Origem não permitida.");
  }
  const key = extractKey(request);
  if (!key) {
    return erro(401, "chave_ausente", "Envie a chave em Authorization: Bearer <chave>.", {
      "www-authenticate": 'Bearer realm="focofinanceiro-agentes"',
    });
  }
  const rate = checkRate(`mcp|${clientIp(request)}|${key.slice(0, 12)}`);
  if (!rate.ok) {
    return erro(429, "limite_de_requisicoes", "Muitas requisições. Aguarde e tente de novo.", {
      "retry-after": String(rate.retryAfter),
    });
  }

  const texto = await request.text();
  if (texto.length > MAX_MCP_BODY) return erro(413, "corpo_grande_demais", "Corpo acima de 64 KB.");
  let entrada: unknown;
  try {
    entrada = JSON.parse(texto);
  } catch {
    return jsonMcp(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido." } });
  }

  try {
    const deps = createAgentDeps();
    const lote = Array.isArray(entrada);
    const mensagens = (lote ? entrada : [entrada]) as RpcRequest[];
    if (lote && mensagens.length === 0) {
      return jsonMcp(400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Lote vazio." } });
    }
    if (mensagens.length > 20) return erro(413, "lote_grande_demais", "No máximo 20 mensagens por lote.");

    const respostas: RpcResponse[] = [];
    for (const m of mensagens) {
      const r = await tratarMensagemMcp(deps, key, m);
      if (r) respostas.push(r);
    }
    if (respostas.length === 0) return new Response(null, { status: 202, headers: { "cache-control": "no-store" } });
    return jsonMcp(200, lote ? respostas : respostas[0], { "x-request-id": requestId });
  } catch (e) {
    if (e instanceof AgentError) {
      return erro(e.status, e.codigo, e.message, e.status === 401 ? { "www-authenticate": 'Bearer realm="focofinanceiro-agentes"' } : {});
    }
    console.error("[mcp] erro inesperado", requestId, e);
    return erro(500, "erro_no_servidor", "Erro inesperado.");
  }
}

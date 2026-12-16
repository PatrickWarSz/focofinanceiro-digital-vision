import { AgentError, agentCategorias, agentCriarLancamento, agentMe, agentMes } from "./core";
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

import { readJsonBody, runAgent } from "./http";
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

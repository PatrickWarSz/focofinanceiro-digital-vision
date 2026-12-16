import { agentCategorias, agentCriarLancamento, agentMe, agentMes } from "./core";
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

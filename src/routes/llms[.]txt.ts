import { createFileRoute } from "@tanstack/react-router";
import { respostaLlmsTxt } from "@/lib/agent/manual.server";

// Rota pública: o manual para agentes em texto puro (convenção llms.txt).
export const Route = createFileRoute("/llms.txt")({
  server: { handlers: { GET: () => respostaLlmsTxt() } },
});

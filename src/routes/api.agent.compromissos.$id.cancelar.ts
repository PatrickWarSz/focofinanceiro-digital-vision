import { createFileRoute } from "@tanstack/react-router";
import { handleCancelarCompromisso } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/compromissos/$id/cancelar")({
  server: { handlers: { POST: ({ request, params }) => handleCancelarCompromisso(request, params.id) } },
});

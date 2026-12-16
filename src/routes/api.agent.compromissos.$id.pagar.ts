import { createFileRoute } from "@tanstack/react-router";
import { handlePagarCompromisso } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/compromissos/$id/pagar")({
  server: { handlers: { POST: ({ request, params }) => handlePagarCompromisso(request, params.id) } },
});

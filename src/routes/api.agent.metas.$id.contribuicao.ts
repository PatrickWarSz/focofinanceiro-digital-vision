import { createFileRoute } from "@tanstack/react-router";
import { handleContribuirMeta } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/metas/$id/contribuicao")({
  server: { handlers: { POST: ({ request, params }) => handleContribuirMeta(request, params.id) } },
});

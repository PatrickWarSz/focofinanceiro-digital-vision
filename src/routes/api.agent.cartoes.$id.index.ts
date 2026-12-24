import { createFileRoute } from "@tanstack/react-router";
import { handleEditarCartao } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/cartoes/$id/")({
  server: { handlers: { PATCH: ({ request, params }) => handleEditarCartao(request, params.id) } },
});

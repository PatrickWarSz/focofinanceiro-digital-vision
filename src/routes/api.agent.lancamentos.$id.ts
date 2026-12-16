import { createFileRoute } from "@tanstack/react-router";
import { handleApagarLancamento, handleEditarLancamento } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/lancamentos/$id")({
  server: {
    handlers: {
      PATCH: ({ request, params }) => handleEditarLancamento(request, params.id),
      DELETE: ({ request, params }) => handleApagarLancamento(request, params.id),
    },
  },
});

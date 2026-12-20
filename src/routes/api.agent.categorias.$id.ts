import { createFileRoute } from "@tanstack/react-router";
import { handleApagarCategoria, handleRenomearCategoria } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/categorias/$id")({
  server: {
    handlers: {
      PATCH: ({ request, params }) => handleRenomearCategoria(request, params.id),
      DELETE: ({ request, params }) => handleApagarCategoria(request, params.id),
    },
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { handleCategorias, handleCriarCategoria } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/categorias")({
  server: {
    handlers: {
      GET: ({ request }) => handleCategorias(request),
      POST: ({ request }) => handleCriarCategoria(request),
    },
  },
});

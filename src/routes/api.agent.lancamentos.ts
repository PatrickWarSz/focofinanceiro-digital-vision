import { createFileRoute } from "@tanstack/react-router";
import { handleCriarLancamento, handleListarLancamentos } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/lancamentos")({
  server: {
    handlers: {
      GET: ({ request }) => handleListarLancamentos(request),
      POST: ({ request }) => handleCriarLancamento(request),
    },
  },
});

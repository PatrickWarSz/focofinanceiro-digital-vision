import { createFileRoute } from "@tanstack/react-router";
import { handleApagarPagamentoFatura } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/cartoes/$id/pagamentos/$pagamentoId")({
  server: {
    handlers: { DELETE: ({ request, params }) => handleApagarPagamentoFatura(request, params.id, params.pagamentoId) },
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { handlePagamentoFatura } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/cartoes/$id/pagamentos")({
  server: { handlers: { POST: ({ request, params }) => handlePagamentoFatura(request, params.id) } },
});

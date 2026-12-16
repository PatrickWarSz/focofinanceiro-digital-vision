import { createFileRoute } from "@tanstack/react-router";
import { handlePagarDivida } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/dividas/$id/pagamento")({
  server: { handlers: { POST: ({ request, params }) => handlePagarDivida(request, params.id) } },
});

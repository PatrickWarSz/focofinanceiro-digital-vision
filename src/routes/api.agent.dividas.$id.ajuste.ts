import { createFileRoute } from "@tanstack/react-router";
import { handleAjustarDivida } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/dividas/$id/ajuste")({
  server: { handlers: { POST: ({ request, params }) => handleAjustarDivida(request, params.id) } },
});

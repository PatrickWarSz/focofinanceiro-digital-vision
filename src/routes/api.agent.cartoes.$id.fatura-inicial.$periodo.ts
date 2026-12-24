import { createFileRoute } from "@tanstack/react-router";
import { handleFaturaInicial } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/cartoes/$id/fatura-inicial/$periodo")({
  server: { handlers: { PUT: ({ request, params }) => handleFaturaInicial(request, params.id, params.periodo) } },
});

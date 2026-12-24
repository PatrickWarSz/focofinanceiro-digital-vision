import { createFileRoute } from "@tanstack/react-router";
import { handleAjustarPlanejamento, handlePlanejamento } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/planejamento/$periodo")({
  server: {
    handlers: {
      GET: ({ request, params }) => handlePlanejamento(request, params.periodo),
      PUT: ({ request, params }) => handleAjustarPlanejamento(request, params.periodo),
    },
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { handleAjustarSaldoInicial, handleSaldoInicial } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/saldo-inicial/$periodo")({
  server: {
    handlers: {
      GET: ({ request, params }) => handleSaldoInicial(request, params.periodo),
      PUT: ({ request, params }) => handleAjustarSaldoInicial(request, params.periodo),
    },
  },
});

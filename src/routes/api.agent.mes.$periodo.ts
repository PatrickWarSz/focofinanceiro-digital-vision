import { createFileRoute } from "@tanstack/react-router";
import { handleMes } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/mes/$periodo")({
  server: { handlers: { GET: ({ request, params }) => handleMes(request, params.periodo) } },
});

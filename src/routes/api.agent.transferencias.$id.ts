import { createFileRoute } from "@tanstack/react-router";
import { handleApagarTransferencia } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/transferencias/$id")({
  server: {
    handlers: {
      DELETE: ({ request, params }) => handleApagarTransferencia(request, params.id),
    },
  },
});

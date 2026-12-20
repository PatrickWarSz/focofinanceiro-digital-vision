import { createFileRoute } from "@tanstack/react-router";
import { handleCriarTransferencia, handleListarTransferencias } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/transferencias")({
  server: {
    handlers: {
      GET: ({ request }) => handleListarTransferencias(request),
      POST: ({ request }) => handleCriarTransferencia(request),
    },
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { handleCriarCompromisso, handleListarCompromissos } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/compromissos")({
  server: {
    handlers: {
      GET: ({ request }) => handleListarCompromissos(request),
      POST: ({ request }) => handleCriarCompromisso(request),
    },
  },
});

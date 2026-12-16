import { createFileRoute } from "@tanstack/react-router";
import { handleCriarLancamento } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/lancamentos")({
  server: { handlers: { POST: ({ request }) => handleCriarLancamento(request) } },
});

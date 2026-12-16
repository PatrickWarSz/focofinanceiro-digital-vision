import { createFileRoute } from "@tanstack/react-router";
import { handleDividas } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/dividas")({
  server: { handlers: { GET: ({ request }) => handleDividas(request) } },
});

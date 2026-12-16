import { createFileRoute } from "@tanstack/react-router";
import { handleMetas } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/metas")({
  server: { handlers: { GET: ({ request }) => handleMetas(request) } },
});

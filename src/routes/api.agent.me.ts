import { createFileRoute } from "@tanstack/react-router";
import { handleMe } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/me")({
  server: { handlers: { GET: ({ request }) => handleMe(request) } },
});

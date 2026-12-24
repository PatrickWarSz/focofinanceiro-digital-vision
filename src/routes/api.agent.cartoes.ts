import { createFileRoute } from "@tanstack/react-router";
import { handleCartoes, handleCriarCartao } from "@/lib/agent/handlers.server";

export const Route = createFileRoute("/api/agent/cartoes")({
  server: {
    handlers: {
      GET: ({ request }) => handleCartoes(request),
      POST: ({ request }) => handleCriarCartao(request),
    },
  },
});

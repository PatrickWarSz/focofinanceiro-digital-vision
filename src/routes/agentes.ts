import { createFileRoute } from "@tanstack/react-router";
import { respostaPaginaAgentes } from "@/lib/agent/manual.server";

// Rota pública (fora do login): o mesmo manual, em página legível.
export const Route = createFileRoute("/agentes")({
  server: { handlers: { GET: () => respostaPaginaAgentes() } },
});

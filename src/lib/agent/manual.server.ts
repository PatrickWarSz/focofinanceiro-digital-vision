import manualBruto from "../../content/manual-agentes.md?raw";
import { paginaHtml } from "./markdown";

const manual = manualBruto.replace(/\r\n/g, "\n");

const CABECALHOS = {
  "cache-control": "public, max-age=300",
  "x-content-type-options": "nosniff",
};

/** /llms.txt — o manual em texto puro, para agentes. */
export function respostaLlmsTxt(): Response {
  return new Response(manual, {
    status: 200,
    headers: { "content-type": "text/plain; charset=utf-8", ...CABECALHOS },
  });
}

/** /agentes — o mesmo manual, em página legível para pessoas. */
export function respostaPaginaAgentes(): Response {
  return new Response(paginaHtml("Manual para agentes de IA · FocoFinanceiro", manual), {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", ...CABECALHOS },
  });
}

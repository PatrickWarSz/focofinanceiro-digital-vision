// Server-only helper para a API do Gemini (camada de compatibilidade OpenAI).
// Do NOT import from client code — só de `.functions.ts` handlers ou outros `.server.ts`.

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

// Endpoint oficial do Google — aceita o formato OpenAI (messages/response_format)
// direto com uma chave gerada em https://aistudio.google.com/apikey
const GATEWAY_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
// Gemini 3 Flash Preview: confirmado com tier gratuito na doc oficial do Google
// (o Gemini 2.5 Flash perdeu o acesso grátis em 1/abr/2026 — não usar mais).
const DEFAULT_MODEL = "gemini-3-flash-preview";

interface ChatOpts {
  apiKey?: string; // ignorado — sempre lemos GEMINI_API_KEY
  model?: string;
  messages: ChatMessage[];
  temperature?: number;
  jsonMode?: boolean;
}

/**
 * Chama a API do Gemini via camada de compatibilidade OpenAI. Retorna o `content` da mensagem.
 * Se `jsonMode`, pede response_format json_object.
 */
export async function lovableAiChat(opts: ChatOpts): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw new Error(
      "GEMINI_API_KEY não configurada. Gere uma chave grátis em https://aistudio.google.com/apikey e adicione nas variáveis de ambiente do projeto (Vercel + .env local).",
    );
  }

  let model = opts.model ?? DEFAULT_MODEL;
  // Normaliza nomes vindos de gateways multi-provider (ex: "google/gemini-2.5-flash")
  // pro formato que a API oficial do Gemini espera (sem prefixo de provedor).
  if (model.includes("/")) model = model.split("/").pop()!;
  // Modelos antigos (2.5, 2.0) perderam o tier gratuito em abril/2026 — redireciona
  // sempre pro Gemini 3 Flash, que tem gratuidade confirmada na doc oficial.
  if (model.includes("gemini-2") || model.includes("gemini-3-pro") || model.includes("gemini-3.1-pro")) {
    model = DEFAULT_MODEL;
  }

  const body: Record<string, unknown> = {
    model,
    messages: opts.messages,
    temperature: opts.temperature ?? 0.5,
  };
  if (opts.jsonMode) body.response_format = { type: "json_object" };

  const res = await fetch(GATEWAY_URL, {
    method: "POST",
    headers: {
      "Lovable-API-Key": key,
      "X-Lovable-AIG-SDK": "focofinanceiro-server-fetch",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status === 429) {
      throw new Error("Muitas requisições à IA agora — tente daqui alguns segundos.");
    }
    if (res.status === 402 || res.status === 400) {
      throw new Error(`Falha na IA: verifique cota/plano da chave Gemini. (${text.slice(0, 200)})`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error("Chave GEMINI_API_KEY inválida ou sem permissão.");
    }
    throw new Error(`Falha na IA (${res.status}): ${text.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return (data.choices?.[0]?.message?.content ?? "").trim();
}

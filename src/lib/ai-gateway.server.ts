// Server-only helper para a Lovable AI Gateway.
// Do NOT import from client code — só de `.functions.ts` handlers ou outros `.server.ts`.

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

const GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
const DEFAULT_MODEL = "google/gemini-2.5-flash";

interface ChatOpts {
  apiKey?: string; // ignorado — sempre lemos LOVABLE_API_KEY
  model?: string;
  messages: ChatMessage[];
  temperature?: number;
  jsonMode?: boolean;
}

/**
 * Chama o gateway da Lovable (compat OpenAI). Retorna o `content` da mensagem.
 * Se `jsonMode`, pede response_format json_object.
 */
export async function lovableAiChat(opts: ChatOpts): Promise<string> {
  const key = process.env.LOVABLE_API_KEY;
  if (!key) {
    throw new Error(
      "LOVABLE_API_KEY não configurada. Habilite a IA da Lovable nas configurações do projeto.",
    );
  }

  let model = opts.model ?? DEFAULT_MODEL;
  // Migração: nomes antigos (preview do Gemini) → estável suportado.
  if (model.includes("gemini-3")) model = "google/gemini-2.5-flash";
  if (!model.includes("/")) model = `google/${model}`;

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
    if (res.status === 402) {
      throw new Error("Créditos da IA esgotados. Adicione créditos nas configurações do workspace.");
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error("Chave da IA inválida ou sem permissão.");
    }
    throw new Error(`Falha na IA (${res.status}): ${text.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return (data.choices?.[0]?.message?.content ?? "").trim();
}

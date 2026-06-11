// Server-only helper for Lovable AI Gateway.
// Do NOT import from client code — only from `.functions.ts` handlers or other `.server.ts`.

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export async function lovableAiChat(opts: {
  apiKey: string;
  model?: string;
  messages: ChatMessage[];
  temperature?: number;
}): Promise<string> {
  const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Lovable-API-Key": opts.apiKey,
      "X-Lovable-AIG-SDK": "raw-fetch",
    },
    body: JSON.stringify({
      model: opts.model ?? "google/gemini-3-flash-preview",
      messages: opts.messages,
      temperature: opts.temperature ?? 0.4,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status === 429) {
      throw new Error("Limite de uso temporário atingido. Tente novamente em alguns minutos.");
    }
    if (res.status === 402) {
      throw new Error("Créditos de IA esgotados. Adicione créditos no workspace para continuar.");
    }
    throw new Error(`Falha no AI Gateway (${res.status}): ${text.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return data.choices?.[0]?.message?.content?.trim() ?? "";
}

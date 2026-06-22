// Server-only helper for Google Gemini API (direct).
// Do NOT import from client code — only from `.functions.ts` handlers or other `.server.ts`.

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Chama a API do Gemini (Google AI Studio) diretamente, sem passar pelo gateway
 * da Lovable. Usa a env var GEMINI_API_KEY.
 *
 * Mantém o nome `lovableAiChat` apenas pra compatibilidade com o restante do código.
 */
export async function lovableAiChat(opts: {
  apiKey?: string; // ignorado — usamos GEMINI_API_KEY
  model?: string;
  messages: ChatMessage[];
  temperature?: number;
}): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw new Error(
      "GEMINI_API_KEY não configurada. Adicione a chave nas configurações do projeto.",
    );
  }

  // Modelo default. Aceita qualquer ID válido do Gemini (ex: gemini-2.5-flash,
  // gemini-2.5-pro, gemini-2.0-flash). Se vier um nome no formato antigo
  // "google/gemini-...", removemos o prefixo.
  let model = opts.model ?? "gemini-2.5-flash";
  if (model.startsWith("google/")) model = model.slice("google/".length);
  // Mapeia nomes preview antigos pro estável atual.
  if (model.includes("gemini-3")) model = "gemini-2.5-flash";

  // Separa system messages do histórico.
  const systemParts = opts.messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const contents = opts.messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:generateContent?key=${encodeURIComponent(key)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...(systemParts
        ? { systemInstruction: { role: "system", parts: [{ text: systemParts }] } }
        : {}),
      contents,
      generationConfig: {
        temperature: opts.temperature ?? 0.5,
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status === 429) {
      throw new Error("Limite de uso do Gemini atingido. Tente novamente em alguns minutos.");
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error("Chave do Gemini inválida ou sem permissão. Verifique a GEMINI_API_KEY.");
    }
    throw new Error(`Falha na API do Gemini (${res.status}): ${text.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };

  const text = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? "")
    .join("")
    .trim();

  return text ?? "";
}

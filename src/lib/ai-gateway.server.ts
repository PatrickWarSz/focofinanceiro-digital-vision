// Server-only helper para a API nativa do Gemini (generateContent).
// Do NOT import from client code — só de `.functions.ts` handlers ou outros `.server.ts`.
//
// Por que a API nativa e não a camada de compatibilidade OpenAI:
// a Google lança/aposenta modelos e políticas de tier grátis com muita
// frequência (3 modelos novos só em 21/jul/2026). A rota nativa
// (`x-goog-api-key` + `contents`/`parts`) é a base sobre a qual tudo
// mais é construído — é o que tem menor chance de ficar defasado.

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

function endpointFor(model: string) {
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

// Configurável por variável de ambiente (GEMINI_MODEL) — se a Google trocar
// de novo qual modelo tem tier grátis, ajusta isso no .env/Vercel e redeploya,
// sem precisar mexer neste arquivo. Veja em aistudio.google.com/apikey qual
// modelo aparece marcado como gratuito pra sua chave.
// Fallback: gemini-3.5-flash-lite (confirmado com tier gratuito em jul/2026).
const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

interface ChatOpts {
  apiKey?: string; // ignorado — sempre lemos GEMINI_API_KEY
  model?: string;
  messages: ChatMessage[];
  temperature?: number;
  jsonMode?: boolean;
}

/**
 * Chama a API nativa do Gemini (generateContent). Retorna o texto da resposta.
 * Se `jsonMode`, pede responseMimeType application/json.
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
  // pro formato que a API nativa do Gemini espera (sem prefixo de provedor).
  if (model.includes("/")) model = model.split("/").pop()!;
  // Modelos antigos (2.x) perderam o tier gratuito em abril/2026 — redireciona
  // pro modelo padrão configurado acima.
  if (model.includes("gemini-2") || model.includes("-pro")) model = DEFAULT_MODEL;

  // A API nativa separa mensagens de sistema (`systemInstruction`) do
  // histórico de conversa (`contents`), e usa role "model" em vez de "assistant".
  const systemParts = opts.messages.filter((m) => m.role === "system").map((m) => m.content);
  const contents = opts.messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

  const generationConfig: Record<string, unknown> = {
    temperature: opts.temperature ?? 0.5,
  };
  if (opts.jsonMode) generationConfig.responseMimeType = "application/json";

  const body: Record<string, unknown> = { contents, generationConfig };
  if (systemParts.length > 0) {
    body.systemInstruction = { parts: [{ text: systemParts.join("\n\n") }] };
  }

  const res = await fetch(endpointFor(model), {
    method: "POST",
    headers: {
      "x-goog-api-key": key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    // Repassa o texto cru do erro da Google — evita eu ficar adivinhando
    // a causa; a mensagem real da Google já diz o que é (modelo, cota, chave etc).
    const text = await res.text().catch(() => "");
    if (res.status === 429) {
      throw new Error("Muitas requisições à IA agora — tente daqui alguns segundos.");
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Chave GEMINI_API_KEY inválida, restrita ou sem permissão. Detalhe da Google: ${text.slice(0, 300)}`);
    }
    if (res.status === 404) {
      throw new Error(`Modelo "${model}" não encontrado/disponível pra essa chave. Confirme o nome em aistudio.google.com/apikey e ajuste GEMINI_MODEL. Detalhe: ${text.slice(0, 200)}`);
    }
    throw new Error(`Falha na IA (${res.status}) com modelo "${model}": ${text.slice(0, 400)}`);
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  return (data.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim();
}

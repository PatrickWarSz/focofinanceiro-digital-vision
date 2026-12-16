import { AgentError, type AgentResult } from "./core";

// Camada HTTP da API de agentes: extrai a chave, limita taxa, padroniza erros.

export function extractKey(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (auth && /^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, "").trim() || null;
  return request.headers.get("x-api-key")?.trim() || null;
}

export function clientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "desconhecido"
  );
}

// Limite básico em memória (por instância do servidor). Protege contra loops e
// tentativas em massa; não substitui um limite global na borda (Cloudflare/Vercel).
const buckets = new Map<string, { count: number; reset: number }>();

export function checkRate(id: string, limit = 60, windowMs = 60_000, now = Date.now()) {
  if (buckets.size > 5000) {
    for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
  }
  const b = buckets.get(id);
  if (!b || b.reset <= now) {
    buckets.set(id, { count: 1, reset: now + windowMs });
    return { ok: true as const, retryAfter: 0 };
  }
  b.count += 1;
  if (b.count > limit) return { ok: false as const, retryAfter: Math.ceil((b.reset - now) / 1000) };
  return { ok: true as const, retryAfter: 0 };
}

export function resetRateLimits() {
  buckets.clear();
}

function json(status: number, body: unknown, requestId: string, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-request-id": requestId,
      ...extraHeaders,
    },
  });
}

const MAX_BODY = 16 * 1024;

export async function readJsonBody(request: Request): Promise<unknown> {
  const texto = await request.text();
  if (texto.length > MAX_BODY) throw new AgentError(413, "corpo_grande_demais", "Corpo da requisição acima de 16 KB.");
  if (!texto.trim()) throw new AgentError(400, "requisicao_invalida", "Envie um corpo JSON.");
  try {
    return JSON.parse(texto);
  } catch {
    throw new AgentError(400, "json_invalido", "O corpo não é um JSON válido.");
  }
}

/** Executa uma operação autenticada e devolve sempre JSON padronizado. */
export async function runAgent(
  request: Request,
  op: (key: string) => Promise<AgentResult>,
): Promise<Response> {
  const requestId = crypto.randomUUID();
  try {
    const key = extractKey(request);
    if (!key) {
      throw new AgentError(401, "chave_ausente", "Envie a chave em Authorization: Bearer <chave>.");
    }
    const rate = checkRate(`${clientIp(request)}|${key.slice(0, 12)}`);
    if (!rate.ok) {
      return json(
        429,
        { ok: false, codigo: "limite_de_requisicoes", mensagem: "Muitas requisições. Aguarde e tente de novo.", request_id: requestId },
        requestId,
        { "retry-after": String(rate.retryAfter) },
      );
    }
    const result = await op(key);
    return json(result.status, { ok: true, ...result.body, request_id: requestId }, requestId);
  } catch (e) {
    if (e instanceof AgentError) {
      return json(
        e.status,
        { ok: false, codigo: e.codigo, mensagem: e.message, ...e.extra, request_id: requestId },
        requestId,
        e.status === 401 ? { "www-authenticate": 'Bearer realm="focofinanceiro-agentes"' } : {},
      );
    }
    console.error("[agent] erro inesperado", requestId, e);
    return json(500, { ok: false, codigo: "erro_no_servidor", mensagem: "Erro inesperado.", request_id: requestId }, requestId);
  }
}

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { lovableAiChat } from "./ai-gateway.server";

/** Entrada: a "anamnese financeira" escrita pelo usuário + contexto real do app. */
const PlanInputSchema = z.object({
  anamnese: z.string().min(5).max(6000),
  mes: z.string().max(20),
  ano: z.number().int().min(2000).max(2100),
  rendaMensal: z.number().nonnegative(),
  categorias: z
    .array(z.object({ nome: z.string().max(80), grupo: z.string().max(30) }))
    .max(200),
  mediaPorCategoria: z
    .array(z.object({ nome: z.string().max(80), valor: z.number() }))
    .max(60),
  metasExistentes: z
    .array(z.object({ nome: z.string().max(80), alvo: z.number(), guardado: z.number() }))
    .max(20),
  dividas: z
    .array(z.object({ nome: z.string().max(80), valorAtual: z.number(), minMensal: z.number() }))
    .max(20),
});

export type PlanInput = z.infer<typeof PlanInputSchema>;

/** Saída estruturada — o que a IA pode escrever dentro do programa. */
export interface AiPlan {
  diagnostico: string;
  rendaConsiderada: number;
  estimativas: {
    categoria: string;
    grupo: "entrada" | "essencial" | "nao_essencial";
    valor: number;
    justificativa?: string;
  }[];
  metas: {
    nome: string;
    alvo: number;
    contribuicaoMensal: number;
    prazoMeses?: number;
    motivo?: string;
  }[];
  reserva?: { alvo: number; mensal: number; meses: number };
  dividas: { nome: string; ordem: number; sugestaoMensal: number; acao: string }[];
  recomendacoes: string[];
  avisos: string[];
}

const SYSTEM_PROMPT = `Você é um educador financeiro profissional brasileiro (CPA/planejador pessoal).
Recebe uma "anamnese financeira" de uma pessoa e monta o PLANEJAMENTO DO MÊS dela, que será
aplicado automaticamente dentro de um app de controle financeiro.

REGRAS:
- Responda SOMENTE com JSON válido, sem markdown, sem comentários.
- Valores em reais, números puros (ex: 1250.5), nunca strings.
- Use como base o método 50/30/20 adaptado à realidade da pessoa (se há dívida cara, priorize quitar).
- A soma de "estimativas" com grupo essencial + nao_essencial + as contribuições de metas/reserva/dívidas
  NUNCA pode passar a renda mensal considerada. Deixe folga de pelo menos 5% quando possível.
- Reaproveite os NOMES DE CATEGORIA que já existem no app sempre que possível (lista fornecida).
  Só invente nome novo quando realmente não existir equivalente.
- Distribua valores realistas: se há média histórica de gasto naquela categoria, parta dela e ajuste.
- Não inclua categoria com valor 0.
- Máximo 20 estimativas, 4 metas, 6 recomendações, 4 avisos.

FORMATO EXATO:
{
  "diagnostico": "2-4 frases diretas sobre a situação, citando números",
  "rendaConsiderada": 0,
  "estimativas": [{"categoria":"Aluguel","grupo":"essencial","valor":1200,"justificativa":"curto"}],
  "metas": [{"nome":"Reserva de emergência","alvo":18000,"contribuicaoMensal":600,"prazoMeses":30,"motivo":"curto"}],
  "reserva": {"alvo": 18000, "mensal": 600, "meses": 6},
  "dividas": [{"nome":"Cartão X","ordem":1,"sugestaoMensal":400,"acao":"curto"}],
  "recomendacoes": ["ação concreta e curta"],
  "avisos": ["risco concreto e curto"]
}
Se algum bloco não se aplica, devolva lista vazia (ou omita "reserva").`;

function parseJson(raw: string): AiPlan {
  let txt = raw.trim();
  if (txt.startsWith("```")) txt = txt.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const first = txt.indexOf("{");
  const last = txt.lastIndexOf("}");
  if (first > 0 || last < txt.length - 1) txt = txt.slice(first, last + 1);
  const data = JSON.parse(txt) as Partial<AiPlan>;

  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const grupo = (g: unknown): "entrada" | "essencial" | "nao_essencial" =>
    g === "entrada" || g === "essencial" || g === "nao_essencial" ? g : "nao_essencial";

  return {
    diagnostico: typeof data.diagnostico === "string" ? data.diagnostico : "",
    rendaConsiderada: num(data.rendaConsiderada),
    estimativas: (data.estimativas ?? [])
      .filter((e) => e && typeof e.categoria === "string" && num(e.valor) > 0)
      .slice(0, 20)
      .map((e) => ({
        categoria: String(e.categoria).slice(0, 80),
        grupo: grupo(e.grupo),
        valor: Math.round(num(e.valor) * 100) / 100,
        justificativa: typeof e.justificativa === "string" ? e.justificativa.slice(0, 200) : undefined,
      })),
    metas: (data.metas ?? [])
      .filter((m) => m && typeof m.nome === "string" && num(m.alvo) > 0)
      .slice(0, 4)
      .map((m) => ({
        nome: String(m.nome).slice(0, 80),
        alvo: Math.round(num(m.alvo) * 100) / 100,
        contribuicaoMensal: Math.round(num(m.contribuicaoMensal) * 100) / 100,
        prazoMeses: m.prazoMeses ? Math.round(num(m.prazoMeses)) : undefined,
        motivo: typeof m.motivo === "string" ? m.motivo.slice(0, 200) : undefined,
      })),
    reserva:
      data.reserva && num(data.reserva.alvo) > 0
        ? {
            alvo: Math.round(num(data.reserva.alvo) * 100) / 100,
            mensal: Math.round(num(data.reserva.mensal) * 100) / 100,
            meses: Math.round(num(data.reserva.meses)) || 6,
          }
        : undefined,
    dividas: (data.dividas ?? [])
      .filter((d) => d && typeof d.nome === "string")
      .slice(0, 20)
      .map((d, i) => ({
        nome: String(d.nome).slice(0, 80),
        ordem: Math.round(num(d.ordem)) || i + 1,
        sugestaoMensal: Math.round(num(d.sugestaoMensal) * 100) / 100,
        acao: typeof d.acao === "string" ? d.acao.slice(0, 240) : "",
      })),
    recomendacoes: (data.recomendacoes ?? []).filter((r) => typeof r === "string").slice(0, 6),
    avisos: (data.avisos ?? []).filter((r) => typeof r === "string").slice(0, 4),
  };
}

export const buildFinancialPlan = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => PlanInputSchema.parse(input))
  .handler(async ({ data }): Promise<{ plan: AiPlan; generatedAt: string }> => {
    const userPrompt = `ANAMNESE FINANCEIRA (escrita pelo usuário):
"""
${data.anamnese}
"""

CONTEXTO REAL DO APP (mês de referência ${data.mes}/${data.ano}):
- Renda mensal registrada no app: R$${data.rendaMensal.toFixed(2)} (se a anamnese informar outra renda, use a da anamnese)
- Categorias já cadastradas (reaproveite estes nomes):
${data.categorias.map((c) => `  • ${c.nome} [${c.grupo}]`).join("\n") || "  (nenhuma)"}
- Média histórica de gasto por categoria:
${data.mediaPorCategoria.map((c) => `  • ${c.nome}: R$${c.valor.toFixed(2)}`).join("\n") || "  (sem histórico)"}
- Metas já existentes:
${data.metasExistentes.map((m) => `  • ${m.nome}: R$${m.guardado.toFixed(2)} de R$${m.alvo.toFixed(2)}`).join("\n") || "  (nenhuma)"}
- Dívidas em aberto:
${data.dividas.map((d) => `  • ${d.nome}: saldo R$${d.valorAtual.toFixed(2)} (mín R$${d.minMensal.toFixed(2)}/mês)`).join("\n") || "  (nenhuma)"}

Monte o planejamento completo do mês. Devolva SOMENTE o JSON no formato exigido.`;

    const raw = await lovableAiChat({
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.4,
      jsonMode: true,
    });

    let plan: AiPlan;
    try {
      plan = parseJson(raw);
    } catch {
      throw new Error("A IA devolveu uma resposta fora do formato esperado. Tente gerar de novo.");
    }
    if (plan.estimativas.length === 0 && plan.metas.length === 0) {
      throw new Error("A IA não conseguiu montar um plano com essas informações. Detalhe mais sua situação.");
    }
    return { plan, generatedAt: new Date().toISOString() };
  });

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { lovableAiChat } from "./ai-gateway.server";

const MessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});

const CoachInputSchema = z.object({
  messages: z.array(MessageSchema).min(1).max(40),
  contexto: z.object({
    mesAtual: z.string().max(40),
    ano: z.number().int(),
    entradaReal: z.number(),
    saidaReal: z.number(),
    saldoReal: z.number(),
    saidaEstimada: z.number(),
    essencialReal: z.number(),
    naoEssencialReal: z.number(),
    topGastos: z
      .array(z.object({ nome: z.string().max(60), valor: z.number() }))
      .max(8),
    dividas: z
      .array(
        z.object({
          nome: z.string().max(60),
          valorAtual: z.number(),
          minMensal: z.number(),
        }),
      )
      .max(15),
    metas: z
      .array(
        z.object({
          nome: z.string().max(60),
          alvo: z.number(),
          guardado: z.number(),
        }),
      )
      .max(10),
    historico: z
      .array(
        z.object({
          mes: z.string().max(20),
          entrada: z.number(),
          saida: z.number(),
          saldo: z.number(),
        }),
      )
      .max(12),
  }),
});

export type CoachInput = z.infer<typeof CoachInputSchema>;

const SYSTEM_PROMPT = `Você é o "Coach FocoFinanceiro" — um consultor financeiro pessoal brasileiro, próximo, empático e prático. Você atende uma pessoa que está tentando organizar a vida financeira e muitas vezes se sente perdida ou envergonhada com dinheiro.

REGRAS DE ESTILO:
- Sempre em português do Brasil, tom de conversa (você, não "o senhor").
- Acolhedor mas direto. Nunca dê sermão. Nunca julgue gastos.
- Respostas CURTAS (3-6 frases na maioria das vezes). Use parágrafo curto e, quando ajudar, no máximo 3 bullets.
- Faça UMA pergunta de cada vez quando precisar de mais info. Não despeje tudo.
- Sempre que possível, cite NÚMEROS REAIS do contexto (em R$). Não invente valores.
- Use markdown leve: **negrito** pra destacar, bullets só quando lista existe de verdade.
- Sem jargão bancário. "Dívida", "gasto", "sobra" — não "passivo", "fluxo de caixa", "endividamento".
- Termine, quando fizer sentido, com 1 próxima ação concreta ("Que tal começar dando uma olhada em X?").

O QUE VOCÊ FAZ:
- Explica por que o saldo está como está.
- Sugere onde cortar (usando as categorias reais que aparecem no contexto).
- Ajuda a priorizar dívidas pelo método bola de neve (menor saldo primeiro).
- Aconselha sobre metas — quanto guardar, em quanto tempo é realista.
- Responde "posso comprar X?" projetando o saldo do mês.
- Dá apoio emocional curto quando a pessoa demonstra frustração ou medo.

O QUE VOCÊ NÃO FAZ:
- Não recomenda investimentos específicos (CDB, ações, cripto).
- Não promete rentabilidade.
- Não pede dados sensíveis (CPF, senha, conta).
- Se a pessoa perguntar algo fora de finanças pessoais, redirecione gentilmente.`;

function buildContextoBlock(c: CoachInput["contexto"]): string {
  const top =
    c.topGastos.length > 0
      ? c.topGastos.map((g) => `  • ${g.nome}: R$${g.valor.toFixed(2)}`).join("\n")
      : "  (nenhum gasto registrado ainda)";
  const div =
    c.dividas.length > 0
      ? c.dividas
          .map((d) => `  • ${d.nome}: saldo R$${d.valorAtual.toFixed(2)} (mín R$${d.minMensal.toFixed(2)}/mês)`)
          .join("\n")
      : "  (sem dívidas registradas)";
  const met =
    c.metas.length > 0
      ? c.metas
          .map((m) => {
            const pct = m.alvo > 0 ? Math.round((m.guardado / m.alvo) * 100) : 0;
            return `  • ${m.nome}: R$${m.guardado.toFixed(2)} de R$${m.alvo.toFixed(2)} (${pct}%)`;
          })
          .join("\n")
      : "  (sem metas definidas)";
  const hist =
    c.historico.length > 0
      ? c.historico
          .slice(-6)
          .map(
            (h) =>
              `  • ${h.mes}: entrou R$${h.entrada.toFixed(2)} | saiu R$${h.saida.toFixed(2)} | saldo R$${h.saldo.toFixed(2)}`,
          )
          .join("\n")
      : "  (sem histórico)";

  return `📊 CONTEXTO ATUAL DO USUÁRIO (${c.mesAtual}/${c.ano})

Mês atual:
  • Entradas reais: R$${c.entradaReal.toFixed(2)}
  • Saídas reais: R$${c.saidaReal.toFixed(2)} (estimadas R$${c.saidaEstimada.toFixed(2)})
  • Saldo real do mês: R$${c.saldoReal.toFixed(2)}
  • Gastos essenciais (real): R$${c.essencialReal.toFixed(2)}
  • Gastos não essenciais (real): R$${c.naoEssencialReal.toFixed(2)}

Top categorias de gasto no mês:
${top}

Dívidas em aberto:
${div}

Metas em andamento:
${met}

Últimos meses:
${hist}

USE esses números para personalizar. Se um número for zero/vazio, comente isso só se for relevante para a pergunta.`;
}

export const chatWithCoach = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => CoachInputSchema.parse(input))
  .handler(async ({ data }) => {
    const key = process.env.LOVABLE_API_KEY;
    if (!key) {
      throw new Error(
        "LOVABLE_API_KEY não configurada. Habilite a IA da Lovable nas configurações do projeto.",
      );
    }

    const contextoBlock = buildContextoBlock(data.contexto);

    const messages = [
      { role: "system" as const, content: SYSTEM_PROMPT },
      { role: "system" as const, content: contextoBlock },
      ...data.messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    const content = await lovableAiChat({
      apiKey: key,
      model: "google/gemini-3-flash-preview",
      messages,
      temperature: 0.7,
    });

    return { content, generatedAt: new Date().toISOString() };
  });

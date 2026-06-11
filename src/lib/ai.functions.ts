import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { lovableAiChat } from "./ai-gateway.server";

const MonthDigestSchema = z.object({
  mes: z.string().min(1).max(40),
  ano: z.number().int().min(2000).max(2100),
  entradaReal: z.number(),
  entradaEstimada: z.number(),
  saidaReal: z.number(),
  saidaEstimada: z.number(),
  saldoReal: z.number(),
  saldoEstimado: z.number(),
  essencialReal: z.number(),
  essencialEstimado: z.number(),
  naoEssencialReal: z.number(),
  naoEssencialEstimado: z.number(),
  topCategoriasGasto: z
    .array(z.object({ nome: z.string().max(60), valor: z.number() }))
    .max(10),
  dividasAbertas: z
    .array(
      z.object({
        nome: z.string().max(60),
        valorAtual: z.number(),
        minMensal: z.number(),
      }),
    )
    .max(20),
  historicoUltimosMeses: z
    .array(
      z.object({
        mes: z.string().max(20),
        entrada: z.number(),
        saida: z.number(),
        saldo: z.number(),
      }),
    )
    .max(12),
});

export type MonthDigest = z.infer<typeof MonthDigestSchema>;

const SYSTEM_PROMPT = `Você é um consultor financeiro pessoal brasileiro objetivo e prático. \
Responda SEMPRE em português do Brasil. \
Use linguagem clara, sem jargão de banco, sem listas longas. \
Foque em insights acionáveis (o que o usuário deve fazer essa semana). \
Sempre cite números reais do digest (em R$). \
Estruture a resposta em três blocos curtos com títulos em markdown:

### 📊 Diagnóstico
2-3 linhas sobre como o mês está em comparação ao planejado e ao histórico.

### ⚠️ Alertas
1-3 bullets com riscos concretos (estouro de orçamento, gasto crescente, dívida etc). \
Se não houver alertas, escreva "Nenhum alerta crítico".

### 🎯 Próximas ações
2-4 bullets com ações específicas (ex: "Reduzir delivery em R$ 200", "Pagar a dívida X primeiro pelo método bola de neve"). \
Sempre que possível, projete o saldo no fim do mês se nada mudar.

Não invente valores. Se um campo for zero ou vazio, comente isso e sugira preencher.`;

export const generateFinanceInsights = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => MonthDigestSchema.parse(input))
  .handler(async ({ data }) => {
    const key = process.env.LOVABLE_API_KEY;
    if (!key) {
      throw new Error(
        "LOVABLE_API_KEY não configurada. Habilite a IA da Lovable nas configurações do projeto.",
      );
    }

    const userPrompt = `Digest financeiro do usuário (valores em R$):

Mês de referência: ${data.mes}/${data.ano}

Resumo do mês atual:
- Entradas: real R$${data.entradaReal.toFixed(2)} | estimado R$${data.entradaEstimada.toFixed(2)}
- Saídas: real R$${data.saidaReal.toFixed(2)} | estimado R$${data.saidaEstimada.toFixed(2)}
- Saldo: real R$${data.saldoReal.toFixed(2)} | estimado R$${data.saldoEstimado.toFixed(2)}
- Essenciais: real R$${data.essencialReal.toFixed(2)} | estimado R$${data.essencialEstimado.toFixed(2)}
- Não essenciais: real R$${data.naoEssencialReal.toFixed(2)} | estimado R$${data.naoEssencialEstimado.toFixed(2)}

Top categorias de gasto no mês:
${data.topCategoriasGasto.map((c) => `- ${c.nome}: R$${c.valor.toFixed(2)}`).join("\n") || "(nenhuma)"}

Dívidas em aberto (bola de neve):
${data.dividasAbertas.map((d) => `- ${d.nome}: saldo R$${d.valorAtual.toFixed(2)}, parcela mínima R$${d.minMensal.toFixed(2)}`).join("\n") || "(nenhuma)"}

Histórico dos últimos meses:
${data.historicoUltimosMeses.map((h) => `- ${h.mes}: entrada R$${h.entrada.toFixed(2)} | saída R$${h.saida.toFixed(2)} | saldo R$${h.saldo.toFixed(2)}`).join("\n") || "(sem histórico)"}

Gere o relatório seguindo exatamente a estrutura dos três blocos.`;

    const content = await lovableAiChat({
      apiKey: key,
      model: "google/gemini-3-flash-preview",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.5,
    });

    return { content, generatedAt: new Date().toISOString() };
  });

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { lovableAiChat } from "./ai-gateway.server";

const CategoriaSchema = z.object({
  id: z.string(),
  nome: z.string().max(80),
  grupo: z.string().max(40),
});

const CartaoSchema = z.object({
  id: z.string(),
  nome: z.string().max(80),
});

const InputSchema = z.object({
  texto: z.string().min(2).max(500),
  categorias: z.array(CategoriaSchema).max(200),
  cartoes: z.array(CartaoSchema).max(30),
  hojeIso: z.string().max(20),
});

const ParsedSchema = z.object({
  tipo: z.enum(["saida", "entrada"]),
  valor: z.number().nonnegative(),
  descricao: z.string().max(120).default(""),
  categoriaId: z.string().nullable().default(null),
  formaPagamento: z.string().max(30).nullable().default(null),
  cartaoId: z.string().nullable().default(null),
  data: z.string().max(20).nullable().default(null),
  confianca: z.number().min(0).max(1).default(0.5),
  observacao: z.string().max(200).nullable().default(null),
});

export type ParsedTransaction = z.infer<typeof ParsedSchema>;

const SYSTEM = `Você extrai UMA movimentação financeira a partir de texto natural em português BR e devolve JSON.

REGRAS:
- Sempre retorne UM objeto JSON com as chaves: tipo, valor, descricao, categoriaId, formaPagamento, cartaoId, data, confianca, observacao.
- "tipo": "saida" se é gasto/compra/pagamento; "entrada" se é recebimento/salário/pix recebido/venda.
- "valor": número em reais (ex: "45,90" → 45.90). Se o texto disser "45 reais" → 45. NUNCA inclua R$.
- "descricao": frase curta identificando a compra (ex: "iFood - jantar", "Uber pra casa").
- "categoriaId": escolha o ID da categoria mais próxima da lista fornecida. Se nenhuma bate bem, retorne null.
- "formaPagamento": um de "Pix","Dinheiro","Débito","Crédito","Boleto" ou null. Se disser "cartão de crédito" → "Crédito". Se disser "no cartão do nubank" e existir esse cartão na lista → use cartaoId (e formaPagamento pode ficar null).
- "cartaoId": se o texto menciona um cartão que existe na lista, coloque o ID; senão null.
- "data": ISO yyyy-mm-dd. "hoje" ou nada → use hojeIso. "ontem" → subtraia 1 dia. Se não citar, null.
- "confianca": 0 a 1. Alto quando valor+tipo+categoria estão claros.
- "observacao": null quase sempre. Use só se a interpretação exigir aviso (ex: valor ambíguo).

Responda SOMENTE com JSON válido. Sem markdown, sem \`\`\`, sem texto antes ou depois.`;

export const parseTransactionText = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => InputSchema.parse(input))
  .handler(async ({ data }) => {
    const catList = data.categorias
      .map((c) => `- id=${c.id} | ${c.nome} (${c.grupo})`)
      .join("\n") || "(sem categorias)";
    const cardList = data.cartoes
      .map((c) => `- id=${c.id} | ${c.nome}`)
      .join("\n") || "(sem cartões)";

    const userPrompt = `Data de hoje: ${data.hojeIso}

Categorias disponíveis:
${catList}

Cartões disponíveis:
${cardList}

Texto do usuário:
"""
${data.texto}
"""

Devolva o JSON.`;

    const raw = await lovableAiChat({
      model: "google/gemini-2.5-flash",
      temperature: 0.1,
      jsonMode: true,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: userPrompt },
      ],
    });

    let obj: unknown;
    try {
      obj = JSON.parse(raw);
    } catch {
      // fallback: tenta extrair o primeiro bloco {...}
      const m = raw.match(/\{[\s\S]*\}/);
      if (!m) throw new Error("A IA não retornou JSON válido.");
      obj = JSON.parse(m[0]);
    }

    const parsed = ParsedSchema.parse(obj);
    return parsed;
  });

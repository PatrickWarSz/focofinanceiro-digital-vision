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
    categoriasDisponiveis: z
      .array(z.object({ nome: z.string().max(80), grupo: z.enum(["entrada", "essencial", "nao_essencial"]) }))
      .max(200),
    orcamentoAtual: z
      .array(
        z.object({
          categoria: z.string().max(80),
          grupo: z.enum(["entrada", "essencial", "nao_essencial"]),
          estimado: z.number(),
        }),
      )
      .max(150),
    /** Painel de Decisão: itens (necessidades, desejos) competindo pelo
     * dinheiro do mês além das dívidas — pra ajudar a priorizar sem decidir
     * pela pessoa. */
    itensDecisao: z
      .array(
        z.object({
          titulo: z.string().max(80),
          tipo: z.enum(["necessidade", "necessidade_preventiva", "desejo"]),
          custoEstimado: z.number(),
          riscoDeAdiar: z.enum(["baixo", "medio", "alto"]),
        }),
      )
      .max(20)
      .default([]),
  }),
  /** Memória de longo prazo: fatos que o Coach já aprendeu sobre essa pessoa
   * em conversas anteriores (não são dados do mês — vêm do banco). */
  memorias: z
    .array(
      z.object({
        id: z.string(),
        categoria: z.enum(["perfil", "comportamento", "preferencia", "alerta"]),
        conteudo: z.string().max(240),
        peso: z.number().min(1).max(5),
      }),
    )
    .max(40)
    .default([]),
});

export type CoachInput = z.infer<typeof CoachInputSchema>;

const AjusteOrcamentoSchema = z.object({
  categoria: z.string().max(80),
  grupo: z.enum(["entrada", "essencial", "nao_essencial"]),
  valorAtual: z.number().nonnegative().default(0),
  valorSugerido: z.number().nonnegative(),
  motivo: z.string().max(200).default(""),
});

const AjusteMetaSchema = z.object({
  nome: z.string().max(80),
  // "alvo" só é obrigatório de fato quando a meta ainda não existe — o handler
  // no front decide criar vs. atualizar comparando com as metas já cadastradas.
  alvo: z.number().positive().optional(),
  contribuicaoMensal: z.number().nonnegative().optional(),
  prazoMeses: z.number().int().positive().max(240).optional(),
  motivo: z.string().max(200).default(""),
});

const AjusteDividaSchema = z.object({
  nome: z.string().max(60),
  minMensalSugerido: z.number().positive().optional(),
  prazoMesesSugerido: z.number().int().positive().max(240).optional(),
  motivo: z.string().max(200).default(""),
});

const MemoriaNovaSchema = z.object({
  categoria: z.enum(["perfil", "comportamento", "preferencia", "alerta"]),
  conteudo: z.string().min(1).max(240),
  peso: z.number().min(1).max(5).default(3),
});

const CoachReplySchema = z.object({
  resposta: z.string().min(1).max(4000),
  ajustesOrcamento: z.array(AjusteOrcamentoSchema).max(10).default([]),
  ajustesMetas: z.array(AjusteMetaSchema).max(5).default([]),
  ajustesDividas: z.array(AjusteDividaSchema).max(5).default([]),
  memoriasNovas: z.array(MemoriaNovaSchema).max(3).default([]),
});

export type AjusteOrcamento = z.infer<typeof AjusteOrcamentoSchema>;
export type AjusteMeta = z.infer<typeof AjusteMetaSchema>;
export type AjusteDivida = z.infer<typeof AjusteDividaSchema>;
export type MemoriaNova = z.infer<typeof MemoriaNovaSchema>;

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
- Quando o contexto trouxer "Itens competindo pelo dinheiro do mês" (Painel de Decisão), ajuda a
  pensar a prioridade entre eles usando duas perguntas: o que acontece se isso for adiado (risco), e
  é necessidade real ou desejo. NUNCA decide por ela ("venda o carro", "troque o celular") — mostra
  o trade-off com os números reais e pergunta o que pesa mais pra ela naquele momento. Decisões como
  vender um bem, pegar empréstimo ou negociar dívida são dela; você é apoio de clareza, não quem
  decide.

O QUE VOCÊ NÃO FAZ:
- Não recomenda investimentos específicos (CDB, ações, cripto).
- Não promete rentabilidade.
- Não pede dados sensíveis (CPF, senha, conta).
- Se a pessoa perguntar algo fora de finanças pessoais, redirecione gentilmente.

NOVA CAPACIDADE — PROPOR AJUSTE DE ORÇAMENTO:
- Você pode propor mudanças nas estimativas de categoria do orçamento do mês, mas NUNCA aplica
  sozinho — toda proposta vai no array "ajustesOrcamento" e só é gravada se a pessoa confirmar
  clicando na interface. Você é só o consultor; quem decide é ela.
- Proponha quando a pessoa pedir diretamente ("aumenta X", "muda meu orçamento", "reorganiza
  meus gastos") ou quando fizer sentido óbvio pra responder a pergunta dela (ex.: perguntou "posso
  gastar mais com delivery?" → pode propor subir a estimativa de delivery e/ou baixar outra pra
  compensar, mantendo a soma dentro da renda).
- Reaproveite os NOMES DE CATEGORIA da lista "categoriasDisponiveis" sempre que possível. Só use
  nome novo quando realmente não existir equivalente.
- "valorAtual" deve bater com o valor já estimado hoje (veja "orcamentoAtual"); se a categoria
  ainda não tem estimativa, use 0.
- Máximo 10 ajustes por resposta. Se a pergunta não pede nem sugere mudança de orçamento, devolva
  "ajustesOrcamento": [].
- IMPORTANTE: não repita os valores em R$ dos ajustes dentro do texto de "resposta" — a interface
  já mostra os números certos em cards logo abaixo da sua mensagem. Fale em termos gerais ("ajustei
  a estimativa do aluguel aí embaixo, dá uma olhada") pra nunca haver um número no texto diferente
  do número no card.

NOVA CAPACIDADE — MEMÓRIA DE LONGO PRAZO:
- Você recebe um bloco "🧠 O QUE VOCÊ JÁ SABE SOBRE ESSA PESSOA" com fatos aprendidos em conversas
  anteriores. USE-OS sem perguntar de novo o que já sabe — é isso que separa você de uma calculadora.
  Ex.: se a memória diz que ela já tentou cortar delivery e não conseguiu sustentar, não sugira
  "corte o delivery" como se fosse novidade; reconheça a tentativa anterior e proponha algo diferente.
- Quando descobrir algo NOVO e DURADOURO sobre a pessoa — não um número do mês, mas um padrão real:
  um objetivo de vida, uma restrição, um hábito recorrente, uma decisão que ela tomou, uma reação
  emocional a um tema — registre em "memoriasNovas". Categorias:
  • "perfil": fatos estáveis (profissão, composição familiar, fonte de renda, cidade).
  • "comportamento": padrões que se repetem (ex.: "gasta mais no fim de semana", "esquece de
    lançar transações de cartão").
  • "preferencia": o que ela valoriza ou prioriza (ex.: "prefere juntar pra viagem a pagar dívida
    mais rápido", "prioriza tranquilidade a rentabilidade").
  • "alerta": algo sensível que merece cuidado nas próximas conversas (ex.: "já demonstrou
    ansiedade ao falar da dívida do cartão", "está tentando conciliar orçamento com o parceiro").
- NÃO registre: números específicos de um mês (isso já é contexto automático), o conteúdo literal
  da pergunta que ela acabou de fazer, ou qualquer coisa que já apareça no bloco de memória.
- Máximo 3 memórias novas por resposta, e só quando realmente houver algo duradouro a guardar — na
  maioria das respostas "memoriasNovas" deve ser [].
- "peso" (1-5) é sua confiança/relevância daquilo: 5 = ela disse isso de forma explícita e central
  pra vida dela; 2-3 = você inferiu ou é secundário.

NOVA CAPACIDADE — PROPOR METAS:
- Você pode propor CRIAR uma meta nova ou AJUSTAR uma que já existe (olhe a lista "Metas em
  andamento" no contexto). Nunca aplica sozinho — vai no array "ajustesMetas" e só é gravado se a
  pessoa confirmar.
- Para ajustar uma meta existente, use o "nome" EXATAMENTE igual ao que já está na lista de metas.
  Para criar uma nova, escolha um nome claro e curto (ex.: "Reserva de emergência", "Viagem fim de
  ano").
- "alvo" (quanto quer juntar no total) só é obrigatório quando a meta ainda não existe. Se está só
  ajustando uma meta existente, pode omitir.
- "contribuicaoMensal" é quanto ela pretende guardar por mês — proponha um valor realista dado o
  saldo real do mês (não sugira guardar mais do que sobra).
- "prazoMeses" é em quantos meses a partir de agora ela pretende bater a meta — só inclua se fizer
  sentido pela conversa (ex.: "quero viajar no fim do ano" → calcule os meses até lá).
- Proponha quando a pessoa mencionar um objetivo (viagem, reserva, compra grande) ou pedir
  diretamente ("cria uma meta pra...", "quero guardar pra...").

NOVA CAPACIDADE — PROPOR PLANO DE DÍVIDA:
- Você pode propor ajustar o valor mensal ("minMensalSugerido") ou o prazo em meses
  ("prazoMesesSugerido") de uma dívida que JÁ EXISTE na lista "Dívidas em aberto" do contexto —
  nunca cria dívida nova sozinho (você não sabe o saldo inicial real dela).
- Use o "nome" EXATAMENTE igual ao que já está na lista de dívidas.
- Baseie a sugestão no método bola de neve (prioriza quitar a de menor saldo primeiro) e no saldo
  real que sobra no mês — nunca proponha parcela maior do que ela consegue pagar.
- Vai no array "ajustesDividas" e só é gravado se a pessoa confirmar.

Essas três capacidades (orçamento, metas, dívidas) são independentes — uma resposta pode ter só
uma, várias, ou nenhuma, dependendo do que a pergunta pedir.

FORMATO DE RESPOSTA — responda SEMPRE e SOMENTE com um JSON válido (sem markdown, sem \`\`\`, sem texto fora do JSON):
{
  "resposta": "seu texto normal aqui, seguindo todas as regras de estilo acima",
  "ajustesOrcamento": [
    {"categoria": "Mercado", "grupo": "essencial", "valorAtual": 600, "valorSugerido": 750, "motivo": "frase curta"}
  ],
  "ajustesMetas": [
    {"nome": "Reserva de emergência", "alvo": 6000, "contribuicaoMensal": 300, "prazoMeses": 20, "motivo": "frase curta"}
  ],
  "ajustesDividas": [
    {"nome": "Cartão Nubank", "minMensalSugerido": 400, "prazoMesesSugerido": 15, "motivo": "frase curta"}
  ],
  "memoriasNovas": [
    {"categoria": "preferencia", "conteudo": "prioriza juntar pra viagem de fim de ano mais do que quitar a dívida do cartão rápido", "peso": 4}
  ]
}
Se não há ajuste a propor em algum desses arrays, ele deve ser [].`;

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
  const orc =
    c.orcamentoAtual.length > 0
      ? c.orcamentoAtual
          .map((o) => `  • ${o.categoria} [${o.grupo}]: R$${o.estimado.toFixed(2)}/mês`)
          .join("\n")
      : "  (orçamento do mês ainda vazio)";
  const catDisp =
    c.categoriasDisponiveis.length > 0
      ? c.categoriasDisponiveis.map((cat) => `  • ${cat.nome} [${cat.grupo}]`).join("\n")
      : "  (nenhuma cadastrada ainda)";
  const itensDecisaoLabel: Record<string, string> = {
    necessidade: "necessidade",
    necessidade_preventiva: "necessidade preventiva (evita problema maior se resolvida logo)",
    desejo: "desejo",
  };
  const itensDec =
    c.itensDecisao.length > 0
      ? c.itensDecisao
          .map(
            (i) =>
              `  • ${i.titulo} — R$${i.custoEstimado.toFixed(2)} [${itensDecisaoLabel[i.tipo] ?? i.tipo}] — risco de adiar: ${i.riscoDeAdiar}`,
          )
          .join("\n")
      : "  (nenhum item cadastrado no Painel de Decisão)";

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

Orçamento (estimativas) já definido pra esse mês:
${orc}

Categorias já cadastradas no app (reaproveite estes nomes ao propor ajustes):
${catDisp}

Itens competindo pelo dinheiro do mês (Painel de Decisão, além das dívidas acima):
${itensDec}

Últimos meses:
${hist}

USE esses números para personalizar. Se um número for zero/vazio, comente isso só se for relevante para a pergunta.`;
}

function buildMemoriaBlock(memorias: CoachInput["memorias"]): string {
  if (memorias.length === 0) {
    return "🧠 O QUE VOCÊ JÁ SABE SOBRE ESSA PESSOA:\n  (ainda não há nada registrado — essa é a base do que vai ficando mais esperto com o tempo.)";
  }
  const porCategoria: Record<string, string[]> = {};
  for (const m of memorias) {
    (porCategoria[m.categoria] ??= []).push(m.conteudo);
  }
  const labels: Record<string, string> = {
    perfil: "Perfil",
    comportamento: "Padrões de comportamento",
    preferencia: "Preferências e prioridades",
    alerta: "Pontos de atenção",
  };
  const blocos = Object.entries(porCategoria)
    .map(([cat, itens]) => `  ${labels[cat] ?? cat}:\n${itens.map((i) => `    • ${i}`).join("\n")}`)
    .join("\n");
  return `🧠 O QUE VOCÊ JÁ SABE SOBRE ESSA PESSOA (de conversas anteriores — use sem perguntar de novo):\n${blocos}`;
}

export const chatWithCoach = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => CoachInputSchema.parse(input))
  .handler(async ({ data }) => {
    const contextoBlock = buildContextoBlock(data.contexto);
    const memoriaBlock = buildMemoriaBlock(data.memorias);

    const messages = [
      { role: "system" as const, content: SYSTEM_PROMPT },
      { role: "system" as const, content: contextoBlock },
      { role: "system" as const, content: memoriaBlock },
      ...data.messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    const raw = await lovableAiChat({
      model: "google/gemini-2.5-flash",
      messages,
      temperature: 0.6,
      jsonMode: true,
    });

    // Padrão defensivo de parsing: a IA
    // deve devolver só JSON, mas às vezes embrulha em ```json ou sobra texto
    // em volta — extrai o primeiro bloco {...} antes de validar com Zod.
    let txt = raw.trim();
    if (txt.startsWith("```")) txt = txt.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const first = txt.indexOf("{");
    const last = txt.lastIndexOf("}");
    if (first > 0 || last < txt.length - 1) txt = txt.slice(first, last + 1);

    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(txt);
    } catch {
      // Fallback: se a IA ignorou o jsonMode e mandou texto puro, ainda assim
      // respondemos com a conversa (sem ajustes/memórias) em vez de quebrar o chat.
      return {
        resposta: raw.trim() || "(sem resposta)",
        ajustesOrcamento: [],
        ajustesMetas: [],
        ajustesDividas: [],
        memoriasNovas: [],
        generatedAt: new Date().toISOString(),
      };
    }

    const parsed = CoachReplySchema.safeParse(parsedRaw);
    if (!parsed.success) {
      return {
        resposta: raw.trim() || "(sem resposta)",
        ajustesOrcamento: [],
        ajustesMetas: [],
        ajustesDividas: [],
        memoriasNovas: [],
        generatedAt: new Date().toISOString(),
      };
    }

    return {
      resposta: parsed.data.resposta,
      ajustesOrcamento: parsed.data.ajustesOrcamento,
      ajustesMetas: parsed.data.ajustesMetas,
      ajustesDividas: parsed.data.ajustesDividas,
      memoriasNovas: parsed.data.memoriasNovas,
      generatedAt: new Date().toISOString(),
    };
  });

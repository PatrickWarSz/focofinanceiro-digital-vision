import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui-extra/Section";
import { useFinance, monthSummary } from "@/lib/finance/store";
import { MONTHS, parcelaOf, type MonthKey, type CoachMemoria, type ItemDecisao } from "@/lib/finance/types";
import { coachMemoriaApi, itensDecisaoApi } from "@/lib/finance/api";
import { chatWithCoach, type AjusteOrcamento, type AjusteMeta, type AjusteDivida } from "@/lib/coach.functions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Sparkles,
  Send,
  Loader2,
  RefreshCw,
  Bot,
  User as UserIcon,
  Trash2,
  TrendingDown,
  Snowflake,
  PiggyBank,
  HelpCircle,
  Wand2,
  Check,
  CheckCircle2,
  Brain,
  X,
  Target,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatBRL } from "@/lib/finance/format";
import { toast } from "sonner";

export const Route = createFileRoute("/coach")({
  head: () => ({
    meta: [
      { property: "og:title", content: "Consultor IA · FocoFinanceiro" },
      { property: "og:description", content: "Converse sobre seu orçamento, dívidas e metas com seu consultor financeiro." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Consultor IA · FocoFinanceiro" },
      {
        name: "description",
        content:
          "Converse com seu consultor financeiro pessoal: ele acompanha seus gastos, dívidas e metas e ajuda a organizar sua vida financeira.",
      },
    ],
  }),
  component: CoachPage,
});

const STORAGE_KEY = "focofinanceiro:coach:messages:v1";
const MAX_HISTORY = 20; // mensagens enviadas pro modelo

interface Msg {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  /** Ajustes de orçamento propostos pela IA nessa mensagem (se houver). */
  ajustes?: AjusteOrcamento[];
  /** true depois que o usuário confirma e os ajustes são gravados. */
  ajustesAplicados?: boolean;
  /** Metas propostas (criar ou ajustar) pela IA nessa mensagem. */
  ajustesMetas?: AjusteMeta[];
  metasAplicadas?: boolean;
  /** Ajustes de plano de dívida propostos pela IA nessa mensagem. */
  ajustesDividas?: AjusteDivida[];
  dividasAplicadas?: boolean;
}

function loadMessages(): Msg[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as Msg[];
  } catch {
    return [];
  }
}

function saveMessages(msgs: Msg[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(msgs.slice(-50)));
  } catch {
    /* ignore */
  }
}

const SUGESTOES: { icon: typeof TrendingDown; label: string; prompt: string }[] = [
  {
    icon: TrendingDown,
    label: "Onde gasto demais?",
    prompt: "Olha meus gastos do mês — onde você acha que estou gastando demais e o que dá pra cortar primeiro?",
  },
  {
    icon: Snowflake,
    label: "Como saio da dívida?",
    prompt: "Quero sair das minhas dívidas. Olhando o que tenho hoje, qual eu devo atacar primeiro e como?",
  },
  {
    icon: PiggyBank,
    label: "Posso me dar um luxo?",
    prompt: "Tô pensando em gastar uns R$ 300 com algo que quero. Posso, ou seria furada esse mês?",
  },
  {
    icon: HelpCircle,
    label: "Me explica meu mês",
    prompt: "Faz um resumo rápido do meu mês atual em linguagem simples — tá indo bem ou mal, e por quê?",
  },
];

function CoachPage() {
  const { state, ensureCategoria, setEstimado, addGoal, updateGoal, updateSnowball } = useFinance();
  const chat = useServerFn(chatWithCoach);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [memorias, setMemorias] = useState<CoachMemoria[]>([]);
  const [itensDecisao, setItensDecisao] = useState<ItemDecisao[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const mesAtual: MonthKey = MONTHS[new Date().getMonth()].key;

  useEffect(() => {
    setMessages(loadMessages());
    coachMemoriaApi.listar().then(setMemorias);
    itensDecisaoApi.listar().then((data) => setItensDecisao(data.filter((i) => !i.resolvido)));
  }, []);

  /**
   * Compara um fato novo com o que já está guardado. Se for essencialmente a
   * mesma coisa (a IA descreveu de novo algo que já sabia), reforçamos a
   * confiança em vez de duplicar a memória — é isso que a faz "aprender" ao
   * invés de só acumular texto repetido.
   */
  const encontrarMemoriaParecida = (conteudo: string) => {
    const norm = (s: string) => s.toLowerCase().trim();
    const alvo = norm(conteudo);
    return memorias.find((m) => {
      const existente = norm(m.conteudo);
      return existente === alvo || existente.includes(alvo) || alvo.includes(existente);
    });
  };

  /** Grava as memórias novas propostas pelo Coach após uma resposta. Roda em
   * segundo plano — nunca deve travar ou quebrar a conversa. */
  const salvarMemoriasNovas = async (
    novas: { categoria: string; conteudo: string; peso: number }[],
  ) => {
    if (novas.length === 0) return;
    let houveFatoNovo = false;
    for (const n of novas) {
      const parecida = encontrarMemoriaParecida(n.conteudo);
      try {
        if (parecida) {
          await coachMemoriaApi.reforcar(parecida.id, parecida.peso, parecida.vezesReforcado);
        } else {
          await coachMemoriaApi.inserir(n);
          houveFatoNovo = true;
        }
      } catch (e) {
        console.error("[coach] salvarMemoriasNovas", e);
      }
    }
    const atualizadas = await coachMemoriaApi.listar();
    setMemorias(atualizadas);
    if (houveFatoNovo) {
      toast.success("🧠 Aprendi algo novo sobre você", {
        description: "Vou usar isso pra deixar os próximos conselhos mais certeiros.",
      });
    }
  };

  useEffect(() => {
    saveMessages(messages);
    // scroll to bottom
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const buildContexto = () => {
    const summary = monthSummary(state, mesAtual);
    const md = state.meses[mesAtual];
    const mesLabel = MONTHS.find((m) => m.key === mesAtual)?.label ?? mesAtual;

    const catTotals = new Map<string, number>();
    for (const t of md.transactions) {
      if (t.tipo === "saida") {
        catTotals.set(t.categoriaId, (catTotals.get(t.categoriaId) || 0) + t.valor);
      }
    }
    const topGastos = Array.from(catTotals.entries())
      .map(([id, valor]) => ({
        nome: state.categorias.find((c) => c.id === id)?.nome ?? "—",
        valor,
      }))
      .sort((a, b) => b.valor - a.valor)
      .slice(0, 6);

    const essIds = new Set(
      state.categorias.filter((c) => c.grupo === "essencial").map((c) => c.id),
    );
    const naoEssIds = new Set(
      state.categorias.filter((c) => c.grupo === "nao_essencial").map((c) => c.id),
    );
    let essencialReal = 0;
    let naoEssencialReal = 0;
    for (const t of md.transactions) {
      if (t.tipo !== "saida") continue;
      if (essIds.has(t.categoriaId)) essencialReal += t.valor;
      else if (naoEssIds.has(t.categoriaId)) naoEssencialReal += t.valor;
    }

    const idx = MONTHS.findIndex((m) => m.key === mesAtual);
    const historico = MONTHS.slice(0, idx + 1).map((m) => {
      const s = monthSummary(state, m.key);
      return {
        mes: m.short,
        entrada: s.entradaReal,
        saida: s.saidaRealTotal,
        saldo: s.saldoReal,
      };
    });

    return {
      mesAtual: mesLabel,
      ano: state.ano,
      entradaReal: summary.entradaReal,
      saidaReal: summary.saidaRealTotal,
      saldoReal: summary.saldoReal,
      saidaEstimada: summary.saidaEstimadaTotal,
      essencialReal,
      naoEssencialReal,
      topGastos,
      dividas: state.snowball
        .filter((d) => d.valorAtual > 0)
        .sort((a, b) => a.valorAtual - b.valorAtual)
        .slice(0, 10)
        .map((d) => ({ nome: d.nome, valorAtual: d.valorAtual, minMensal: parcelaOf(d) })),
      metas: state.metas.slice(0, 8).map((g) => ({
        nome: g.nome,
        alvo: g.alvo,
        guardado: g.guardado,
      })),
      historico,
      categoriasDisponiveis: state.categorias
        .filter((c) => c.grupo === "entrada" || c.grupo === "essencial" || c.grupo === "nao_essencial")
        .slice(0, 200)
        .map((c) => ({
          nome: c.nome,
          grupo: c.grupo,
        })),
      orcamentoAtual: [
        ...md.entradas.map((r) => ({ bucket: "entrada" as const, r })),
        ...md.essenciais.map((r) => ({ bucket: "essencial" as const, r })),
        ...md.naoEssenciais.map((r) => ({ bucket: "nao_essencial" as const, r })),
      ]
        .slice(0, 150)
        .map(({ bucket, r }) => ({
          categoria: state.categorias.find((c) => c.id === r.categoriaId)?.nome ?? "—",
          grupo: bucket,
          estimado: r.estimado,
        })),
      itensDecisao: itensDecisao.slice(0, 20).map((i) => ({
        titulo: i.titulo,
        tipo: i.tipo,
        custoEstimado: i.custoEstimado,
        riscoDeAdiar: i.riscoDeAdiar,
      })),
    };
  };

  const send = async (overridePrompt?: string) => {
    const text = (overridePrompt ?? input).trim();
    if (!text || loading) return;

    const userMsg: Msg = {
      id: Math.random().toString(36).slice(2),
      role: "user",
      content: text,
      createdAt: Date.now(),
    };
    const nextMsgs = [...messages, userMsg];
    setMessages(nextMsgs);
    setInput("");
    setLoading(true);

    try {
      const historyForAI = nextMsgs.slice(-MAX_HISTORY).map((m) => ({
        role: m.role,
        content: m.content,
      }));
      const res = await chat({
        data: {
          messages: historyForAI,
          contexto: buildContexto(),
          memorias: memorias.map((m) => ({
            id: m.id,
            categoria: m.categoria,
            conteudo: m.conteudo,
            peso: m.peso,
          })),
        },
      });
      const assistant: Msg = {
        id: Math.random().toString(36).slice(2),
        role: "assistant",
        content: res.resposta || "(sem resposta)",
        ajustes: res.ajustesOrcamento?.length ? res.ajustesOrcamento : undefined,
        ajustesMetas: res.ajustesMetas?.length ? res.ajustesMetas : undefined,
        ajustesDividas: res.ajustesDividas?.length ? res.ajustesDividas : undefined,
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, assistant]);
      // Não bloqueia a resposta na tela — grava a memória em segundo plano.
      void salvarMemoriasNovas(res.memoriasNovas ?? []);
    } catch (e) {
      const err = e instanceof Error ? e.message : "Erro inesperado.";
      toast.error("O Coach não conseguiu responder", { description: err });
      setMessages((prev) => [
        ...prev,
        {
          id: Math.random().toString(36).slice(2),
          role: "assistant",
          content: `⚠️ Não consegui responder agora: ${err}`,
          createdAt: Date.now(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const clearChat = () => {
    if (!confirm("Apagar todo o histórico da conversa?")) return;
    setMessages([]);
    window.localStorage.removeItem(STORAGE_KEY);
    toast.success("Conversa limpa");
  };

  /**
   * Grava os ajustes de orçamento que a IA propôs — só roda quando o
   * usuário clica em "Aplicar" no cartão, nunca sozinho.
   */
  const aplicarAjustes = (msgId: string, ajustes: AjusteOrcamento[]) => {
    for (const a of ajustes) {
      const bucket = a.grupo === "entrada" ? "entradas" : a.grupo === "essencial" ? "essenciais" : "naoEssenciais";
      const catId = ensureCategoria(a.categoria, a.grupo);
      setEstimado(mesAtual, bucket, catId, a.valorSugerido);
    }
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, ajustesAplicados: true } : m)));
    toast.success(
      `${ajustes.length} ${ajustes.length === 1 ? "estimativa atualizada" : "estimativas atualizadas"} no orçamento do mês.`,
    );
  };

  /** hoje + N meses, no formato YYYY-MM-DD (mesmo formato usado em Goal.prazo). */
  const prazoEmMeses = (n: number) => {
    const d = new Date();
    d.setMonth(d.getMonth() + n);
    return d.toISOString().slice(0, 10);
  };

  /**
   * Grava as metas propostas: se já existe uma meta com esse nome, ajusta;
   * senão, cria. Só roda quando o usuário confirma no cartão.
   */
  const aplicarAjustesMetas = (msgId: string, ajustes: AjusteMeta[]) => {
    for (const a of ajustes) {
      const existente = state.metas.find((m) => m.nome.toLowerCase() === a.nome.toLowerCase());
      const prazo = a.prazoMeses ? prazoEmMeses(a.prazoMeses) : existente?.prazo;
      if (existente) {
        updateGoal(existente.id, {
          ...(a.alvo !== undefined ? { alvo: a.alvo } : {}),
          ...(a.contribuicaoMensal !== undefined ? { contribuicaoMensal: a.contribuicaoMensal } : {}),
          ...(prazo ? { prazo } : {}),
        });
      } else {
        addGoal({
          nome: a.nome,
          alvo: a.alvo ?? 0,
          guardado: 0,
          prazo,
          contribuicaoMensal: a.contribuicaoMensal,
        });
      }
    }
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, metasAplicadas: true } : m)));
    toast.success(`${ajustes.length} ${ajustes.length === 1 ? "meta atualizada" : "metas atualizadas"}.`);
  };

  /**
   * Ajusta o plano (parcela/prazo) de dívidas que já existem no Bola de Neve.
   * O Coach nunca cria dívida nova sozinho — só ajusta o plano de pagamento.
   */
  const aplicarAjustesDividas = (msgId: string, ajustes: AjusteDivida[]) => {
    let aplicadas = 0;
    for (const a of ajustes) {
      const existente = state.snowball.find((d) => d.nome.toLowerCase() === a.nome.toLowerCase());
      if (!existente) continue;
      const patch: { minMensal?: number; prazoMeses?: number } = {};
      if (a.minMensalSugerido !== undefined) patch.minMensal = a.minMensalSugerido;
      if (a.prazoMesesSugerido !== undefined) patch.prazoMeses = a.prazoMesesSugerido;
      if (Object.keys(patch).length === 0) continue;
      updateSnowball(existente.id, patch);
      aplicadas++;
    }
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, dividasAplicadas: true } : m)));
    toast.success(
      aplicadas > 0
        ? `Plano atualizado em ${aplicadas} ${aplicadas === 1 ? "dívida" : "dívidas"}.`
        : "Nenhuma dívida com esse nome foi encontrada pra atualizar.",
    );
  };

  return (
    <AppShell>
      <PageHeader
        eyebrow="IA · seu lado"
        title="Consultor IA"
        description="Converse à vontade sobre sua vida financeira. Mudanças no orçamento só valem se você confirmar — mas o Coach vai lembrando o que aprende sobre você a cada conversa."
        action={
          messages.length > 0 && (
            <Button variant="outline" size="sm" onClick={clearChat} className="gap-1.5">
              <Trash2 className="size-3.5" /> Limpar conversa
            </Button>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_280px]">
        {/* Chat */}
        <div className="flex h-[calc(100vh-220px)] min-h-[520px] flex-col overflow-hidden rounded-xl border border-border bg-card">
          {/* Mensagens */}
          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-5">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <div className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary ring-1 ring-inset ring-primary/20">
                  <Sparkles className="size-6" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-semibold tracking-tight">
                    Oi! Sou seu Coach financeiro.
                  </h3>
                  <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                    Pergunta o que quiser sobre seu dinheiro. Eu já olhei seus gastos, dívidas e
                    metas. Vamos com calma, sem julgamento.
                  </p>
                </div>
                <div className="mt-2 grid w-full max-w-md grid-cols-1 gap-2 sm:grid-cols-2">
                  {SUGESTOES.map((s) => {
                    const Icon = s.icon;
                    return (
                      <button
                        key={s.label}
                        onClick={() => send(s.prompt)}
                        className="group flex items-start gap-2.5 rounded-lg border border-border bg-background p-3 text-left text-sm transition-all hover:border-primary/40 hover:bg-primary/[0.03]"
                      >
                        <div className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                          <Icon className="size-3.5" />
                        </div>
                        <span className="font-medium text-foreground/90 group-hover:text-foreground">
                          {s.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <Bubble
                  key={m.id}
                  msg={m}
                  onAplicarAjustes={aplicarAjustes}
                  onAplicarMetas={aplicarAjustesMetas}
                  onAplicarDividas={aplicarAjustesDividas}
                />
              ))
            )}
            {loading && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <div className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                  <Bot className="size-3.5" />
                </div>
                <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-sm bg-surface px-4 py-2.5">
                  <Dot delay={0} />
                  <Dot delay={150} />
                  <Dot delay={300} />
                </div>
              </div>
            )}
          </div>

          {/* Composer */}
          <div className="border-t border-border bg-background/60 p-3 backdrop-blur">
            <div className="flex items-end gap-2">
              <Textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder="Pergunta qualquer coisa sobre seu dinheiro… (Enter envia, Shift+Enter quebra linha)"
                rows={2}
                className="resize-none text-sm"
                disabled={loading}
              />
              <Button
                onClick={() => send()}
                disabled={loading || !input.trim()}
                size="icon"
                className="size-10 shrink-0"
                aria-label="Enviar"
              >
                {loading ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              </Button>
            </div>
            <div className="mt-1.5 px-1 text-[10px] text-muted-foreground">
              O Coach usa seus números atuais a cada mensagem · pode propor ajustes de orçamento,
              mas nada é gravado sem sua confirmação · respostas geradas por IA podem ter erros
            </div>
          </div>
        </div>

        {/* Sidebar dicas */}
        <aside className="hidden lg:block">
          <div className="sticky top-6 space-y-3">
            <div className="rounded-xl border border-border bg-card p-4">
              <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
                <Sparkles className="size-3" /> Sugestões
              </div>
              <div className="space-y-1.5">
                {SUGESTOES.map((s) => {
                  const Icon = s.icon;
                  return (
                    <button
                      key={s.label}
                      onClick={() => send(s.prompt)}
                      disabled={loading}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground/85 transition-colors hover:bg-surface hover:text-foreground disabled:opacity-50"
                    >
                      <Icon className="size-3.5 shrink-0 text-primary" />
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-dashed border-border bg-surface/60 p-4 text-xs text-muted-foreground">
              <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-foreground/70">
                <RefreshCw className="size-3" /> Como funciona
              </div>
              <p className="leading-relaxed">
                Toda mensagem o Coach recebe um resumo atualizado das suas finanças (mês atual, orçamento,
                dívidas e metas). Quando fizer sentido, ele propõe ajustar seu orçamento, suas metas ou o
                plano de uma dívida — você revisa em cartões abaixo da resposta e só é gravado no que você
                clicar "Aplicar".
              </p>
            </div>

            {memorias.length > 0 && (
              <div className="rounded-xl border border-border bg-card p-4">
                <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
                  <Brain className="size-3" /> O que o Coach já sabe
                </div>
                <div className="space-y-1.5">
                  {memorias.slice(0, 8).map((m) => (
                    <div
                      key={m.id}
                      className="group flex items-start justify-between gap-2 rounded-md px-2 py-1.5 text-xs text-foreground/80 hover:bg-surface"
                    >
                      <span className="leading-relaxed">{m.conteudo}</span>
                      <button
                        onClick={async () => {
                          await coachMemoriaApi.remover(m.id);
                          setMemorias((prev) => prev.filter((x) => x.id !== m.id));
                        }}
                        className="mt-0.5 shrink-0 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                        title="Esquecer isso"
                      >
                        <X className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
                {memorias.length > 8 && (
                  <p className="mt-1.5 text-[11px] text-muted-foreground">
                    +{memorias.length - 8} outra{memorias.length - 8 > 1 ? "s" : ""} lembrança{memorias.length - 8 > 1 ? "s" : ""}
                  </p>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </AppShell>
  );
}

function Bubble({
  msg,
  onAplicarAjustes,
  onAplicarMetas,
  onAplicarDividas,
}: {
  msg: Msg;
  onAplicarAjustes: (msgId: string, ajustes: AjusteOrcamento[]) => void;
  onAplicarMetas: (msgId: string, ajustes: AjusteMeta[]) => void;
  onAplicarDividas: (msgId: string, ajustes: AjusteDivida[]) => void;
}) {
  const isUser = msg.role === "user";
  return (
    <div className={cn("flex gap-2.5", isUser ? "flex-row-reverse" : "flex-row")}>
      <div
        className={cn(
          "grid size-7 shrink-0 place-items-center rounded-full",
          isUser ? "bg-foreground text-background" : "bg-primary/10 text-primary",
        )}
      >
        {isUser ? <UserIcon className="size-3.5" /> : <Bot className="size-3.5" />}
      </div>
      <div className="max-w-[80%] space-y-2">
        <div
          className={cn(
            "whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
            isUser
              ? "rounded-tr-sm bg-primary text-primary-foreground"
              : "rounded-tl-sm bg-surface text-foreground",
          )}
        >
          {renderInline(msg.content)}
        </div>
        {msg.ajustes && msg.ajustes.length > 0 && (
          <AjustesCard msg={msg} onAplicar={onAplicarAjustes} />
        )}
        {msg.ajustesMetas && msg.ajustesMetas.length > 0 && (
          <MetasCard msg={msg} onAplicar={onAplicarMetas} />
        )}
        {msg.ajustesDividas && msg.ajustesDividas.length > 0 && (
          <DividasCard msg={msg} onAplicar={onAplicarDividas} />
        )}
      </div>
    </div>
  );
}

const GRUPO_LABEL: Record<AjusteOrcamento["grupo"], string> = {
  entrada: "entrada",
  essencial: "essencial",
  nao_essencial: "não essencial",
};

/** Cartão de ajustes de orçamento propostos pelo Coach — revisar e confirmar antes de gravar. */
function AjustesCard({
  msg,
  onAplicar,
}: {
  msg: Msg;
  onAplicar: (msgId: string, ajustes: AjusteOrcamento[]) => void;
}) {
  const ajustes = msg.ajustes ?? [];
  const [ignorados, setIgnorados] = useState<Set<number>>(new Set());

  const toggle = (i: number) =>
    setIgnorados((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const selecionados = ajustes.filter((_, i) => !ignorados.has(i));

  return (
    <div className="w-full rounded-lg border border-primary/30 bg-primary/[0.04] p-3">
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
        <Wand2 className="size-3" /> Ajustes de orçamento propostos
      </div>
      <ul className="space-y-1.5">
        {ajustes.map((a, i) => {
          const off = ignorados.has(i);
          return (
            <li key={i} className={cn("flex items-start gap-2 text-sm", off && "opacity-40")}>
              {!msg.ajustesAplicados && (
                <button
                  type="button"
                  onClick={() => toggle(i)}
                  aria-label={off ? "Incluir ajuste" : "Remover ajuste"}
                  className={cn(
                    "mt-0.5 grid size-4 shrink-0 place-items-center rounded border transition-colors",
                    off ? "border-border" : "border-primary bg-primary text-primary-foreground",
                  )}
                >
                  {!off && <Check className="size-3" />}
                </button>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="font-medium">{a.categoria}</span>
                  <span className="font-mono text-xs">
                    {formatBRL(a.valorAtual)} <span className="text-muted-foreground">→</span>{" "}
                    <strong>{formatBRL(a.valorSugerido)}</strong>
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <span className="rounded-full bg-muted px-1.5 py-0.5 uppercase tracking-wide">
                    {GRUPO_LABEL[a.grupo]}
                  </span>
                  {a.motivo && <span className="truncate">{a.motivo}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-2.5 flex justify-end">
        {msg.ajustesAplicados ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[color:var(--color-success)]">
            <CheckCircle2 className="size-3.5" /> Aplicado no orçamento
          </span>
        ) : (
          <Button
            size="sm"
            className="h-7 gap-1.5 text-xs"
            disabled={selecionados.length === 0}
            onClick={() => onAplicar(msg.id, selecionados)}
          >
            <Wand2 className="size-3.5" />
            Aplicar {selecionados.length > 0 ? `(${selecionados.length})` : ""}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Cartão de metas propostas (criar ou ajustar) pelo Coach — revisar e confirmar antes de gravar. */
function MetasCard({
  msg,
  onAplicar,
}: {
  msg: Msg;
  onAplicar: (msgId: string, ajustes: AjusteMeta[]) => void;
}) {
  const ajustes = msg.ajustesMetas ?? [];
  const [ignorados, setIgnorados] = useState<Set<number>>(new Set());

  const toggle = (i: number) =>
    setIgnorados((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const selecionados = ajustes.filter((_, i) => !ignorados.has(i));

  return (
    <div className="w-full rounded-lg border border-primary/30 bg-primary/[0.04] p-3">
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
        <Target className="size-3" /> Metas propostas
      </div>
      <ul className="space-y-1.5">
        {ajustes.map((a, i) => {
          const off = ignorados.has(i);
          return (
            <li key={i} className={cn("flex items-start gap-2 text-sm", off && "opacity-40")}>
              {!msg.metasAplicadas && (
                <button
                  type="button"
                  onClick={() => toggle(i)}
                  aria-label={off ? "Incluir meta" : "Remover meta"}
                  className={cn(
                    "mt-0.5 grid size-4 shrink-0 place-items-center rounded border transition-colors",
                    off ? "border-border" : "border-primary bg-primary text-primary-foreground",
                  )}
                >
                  {!off && <Check className="size-3" />}
                </button>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="font-medium">{a.nome}</span>
                  {a.alvo !== undefined && (
                    <span className="font-mono text-xs">
                      meta <strong>{formatBRL(a.alvo)}</strong>
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  {a.contribuicaoMensal !== undefined && (
                    <span className="rounded-full bg-muted px-1.5 py-0.5">
                      {formatBRL(a.contribuicaoMensal)}/mês
                    </span>
                  )}
                  {a.prazoMeses !== undefined && (
                    <span className="rounded-full bg-muted px-1.5 py-0.5">em {a.prazoMeses} meses</span>
                  )}
                  {a.motivo && <span className="truncate">{a.motivo}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-2.5 flex justify-end">
        {msg.metasAplicadas ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[color:var(--color-success)]">
            <CheckCircle2 className="size-3.5" /> Aplicado nas metas
          </span>
        ) : (
          <Button
            size="sm"
            className="h-7 gap-1.5 text-xs"
            disabled={selecionados.length === 0}
            onClick={() => onAplicar(msg.id, selecionados)}
          >
            <Target className="size-3.5" />
            Aplicar {selecionados.length > 0 ? `(${selecionados.length})` : ""}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Cartão de ajuste de plano de dívida (bola de neve) proposto pelo Coach. */
function DividasCard({
  msg,
  onAplicar,
}: {
  msg: Msg;
  onAplicar: (msgId: string, ajustes: AjusteDivida[]) => void;
}) {
  const ajustes = msg.ajustesDividas ?? [];
  const [ignorados, setIgnorados] = useState<Set<number>>(new Set());

  const toggle = (i: number) =>
    setIgnorados((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const selecionados = ajustes.filter((_, i) => !ignorados.has(i));

  return (
    <div className="w-full rounded-lg border border-primary/30 bg-primary/[0.04] p-3">
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
        <Snowflake className="size-3" /> Plano de dívida proposto
      </div>
      <ul className="space-y-1.5">
        {ajustes.map((a, i) => {
          const off = ignorados.has(i);
          return (
            <li key={i} className={cn("flex items-start gap-2 text-sm", off && "opacity-40")}>
              {!msg.dividasAplicadas && (
                <button
                  type="button"
                  onClick={() => toggle(i)}
                  aria-label={off ? "Incluir ajuste" : "Remover ajuste"}
                  className={cn(
                    "mt-0.5 grid size-4 shrink-0 place-items-center rounded border transition-colors",
                    off ? "border-border" : "border-primary bg-primary text-primary-foreground",
                  )}
                >
                  {!off && <Check className="size-3" />}
                </button>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="font-medium">{a.nome}</span>
                  {a.minMensalSugerido !== undefined && (
                    <span className="font-mono text-xs">
                      parcela <strong>{formatBRL(a.minMensalSugerido)}</strong>/mês
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  {a.prazoMesesSugerido !== undefined && (
                    <span className="rounded-full bg-muted px-1.5 py-0.5">
                      quita em {a.prazoMesesSugerido} meses
                    </span>
                  )}
                  {a.motivo && <span className="truncate">{a.motivo}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-2.5 flex justify-end">
        {msg.dividasAplicadas ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[color:var(--color-success)]">
            <CheckCircle2 className="size-3.5" /> Plano atualizado
          </span>
        ) : (
          <Button
            size="sm"
            className="h-7 gap-1.5 text-xs"
            disabled={selecionados.length === 0}
            onClick={() => onAplicar(msg.id, selecionados)}
          >
            <Snowflake className="size-3.5" />
            Aplicar {selecionados.length > 0 ? `(${selecionados.length})` : ""}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Renderiza markdown muito leve: **bold** + bullets de linha. */
function renderInline(text: string) {
  const lines = text.split("\n");
  return (
    <>
      {lines.map((raw, i) => {
        const isBullet = /^\s*[-*•]\s+/.test(raw);
        const line = raw.replace(/^\s*[-*•]\s+/, "");
        const parts = line.split(/(\*\*[^*]+\*\*)/g).map((p, j) => {
          if (/^\*\*[^*]+\*\*$/.test(p)) {
            return (
              <strong key={j} className="font-semibold">
                {p.slice(2, -2)}
              </strong>
            );
          }
          return <span key={j}>{p}</span>;
        });
        if (isBullet) {
          return (
            <div key={i} className="flex gap-2">
              <span className="mt-2 size-1 shrink-0 rounded-full bg-current opacity-60" />
              <span>{parts}</span>
            </div>
          );
        }
        if (!raw.trim()) return <div key={i} className="h-2" aria-hidden />;
        return <div key={i}>{parts}</div>;
      })}
    </>
  );
}

function Dot({ delay }: { delay: number }) {
  return (
    <span
      className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60"
      style={{ animationDelay: `${delay}ms` }}
    />
  );
}

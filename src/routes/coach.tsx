import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui-extra/Section";
import { useFinance, monthSummary } from "@/lib/finance/store";
import { MONTHS, type MonthKey } from "@/lib/finance/types";
import { chatWithCoach } from "@/lib/coach.functions";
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
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export const Route = createFileRoute("/coach")({
  head: () => ({
    meta: [
      { title: "Coach IA · FocoFinanceiro" },
      {
        name: "description",
        content:
          "Converse com seu consultor financeiro pessoal. Ele conhece seus números e te ajuda a decidir.",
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
  const { state } = useFinance();
  const chat = useServerFn(chatWithCoach);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessages(loadMessages());
  }, []);

  useEffect(() => {
    saveMessages(messages);
    // scroll to bottom
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const buildContexto = () => {
    const mesAtual: MonthKey = MONTHS[new Date().getMonth()].key;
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
        .map((d) => ({ nome: d.nome, valorAtual: d.valorAtual, minMensal: d.minMensal })),
      metas: state.metas.slice(0, 8).map((g) => ({
        nome: g.nome,
        alvo: g.alvo,
        guardado: g.guardado,
      })),
      historico,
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
        },
      });
      const assistant: Msg = {
        id: Math.random().toString(36).slice(2),
        role: "assistant",
        content: res.content || "(sem resposta)",
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, assistant]);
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

  return (
    <AppShell>
      <PageHeader
        eyebrow="IA · seu lado"
        title="Coach FocoFinanceiro"
        description="Converse à vontade. O Coach já conhece seus números do mês e te ajuda a decidir sem julgamento."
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
              messages.map((m) => <Bubble key={m.id} msg={m} />)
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
              O Coach usa seus números atuais a cada mensagem · respostas geradas por IA podem ter erros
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
                Toda mensagem o Coach recebe um resumo atualizado das suas finanças (mês atual, dívidas e
                metas). Quanto mais você preenche, melhores ficam as respostas.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </AppShell>
  );
}

function Bubble({ msg }: { msg: Msg }) {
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
      <div
        className={cn(
          "max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
          isUser
            ? "rounded-tr-sm bg-primary text-primary-foreground"
            : "rounded-tl-sm bg-surface text-foreground",
        )}
      >
        {renderInline(msg.content)}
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

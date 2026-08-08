import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui-extra/Section";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AiPlanner } from "@/components/finance/AiPlanner";
import { useFinance, monthSummary } from "@/lib/finance/store";
import { MONTHS, type MonthKey } from "@/lib/finance/types";
import { chatWithCoach, type AjusteOrcamento } from "@/lib/coach.functions";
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
  MessageCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatBRL } from "@/lib/finance/format";
import { toast } from "sonner";

export const Route = createFileRoute("/coach")({
  head: () => ({
    meta: [
      { title: "Consultor IA · FocoFinanceiro" },
      {
        name: "description",
        content:
          "Converse com seu consultor financeiro pessoal ou deixe a IA montar o planejamento do mês inteiro por você.",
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
  const { state, ensureCategoria, setEstimado } = useFinance();
  const chat = useServerFn(chatWithCoach);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const mesAtual: MonthKey = MONTHS[new Date().getMonth()].key;
  const [tab, setTab] = useState<"conversa" | "plano">("conversa");
  const [mesPlano, setMesPlano] = useState<MonthKey>(mesAtual);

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
        content: res.resposta || "(sem resposta)",
        ajustes: res.ajustesOrcamento?.length ? res.ajustesOrcamento : undefined,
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

  /**
   * Grava os ajustes de orçamento que a IA propôs — só roda quando o
   * usuário clica em "Aplicar" no cartão, nunca sozinho. Mesmo mapeamento
   * grupo → bucket que o Planejador (AiPlanner.tsx) já usa, pra manter
   * consistência entre as duas features de IA que escrevem estimativas.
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

  return (
    <AppShell>
      <PageHeader
        eyebrow="IA · seu lado"
        title="Consultor IA"
        description="Converse à vontade ou peça um planejamento completo do mês. Nada é gravado no programa sem você confirmar."
        action={
          tab === "conversa" &&
          messages.length > 0 && (
            <Button variant="outline" size="sm" onClick={clearChat} className="gap-1.5">
              <Trash2 className="size-3.5" /> Limpar conversa
            </Button>
          )
        }
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as "conversa" | "plano")}>
        <TabsList className="mb-4">
          <TabsTrigger value="conversa" className="gap-1.5">
            <MessageCircle className="size-3.5" /> Conversa
          </TabsTrigger>
          <TabsTrigger value="plano" className="gap-1.5">
            <Wand2 className="size-3.5" /> Plano completo
          </TabsTrigger>
        </TabsList>

        <TabsContent value="conversa" className="mt-0">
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
                <Bubble key={m.id} msg={m} onAplicarAjustes={aplicarAjustes} />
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
                dívidas e metas). Quando fizer sentido, ele propõe ajustar suas estimativas — você revisa
                em cartões abaixo da resposta e só é gravado no que você clicar "Aplicar".
              </p>
            </div>
          </div>
        </aside>
      </div>
        </TabsContent>

        <TabsContent value="plano" className="mt-0">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Aplicar no mês:</span>
            {MONTHS.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setMesPlano(m.key)}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                  mesPlano === m.key
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:bg-muted",
                )}
              >
                {m.short}
              </button>
            ))}
          </div>
          <AiPlanner mes={mesPlano} />
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}

function Bubble({
  msg,
  onAplicarAjustes,
}: {
  msg: Msg;
  onAplicarAjustes: (msgId: string, ajustes: AjusteOrcamento[]) => void;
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

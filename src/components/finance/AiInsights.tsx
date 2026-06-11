import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles, Loader2, RefreshCw } from "lucide-react";
import { generateFinanceInsights } from "@/lib/ai.functions";
import { useFinance, monthSummary } from "@/lib/finance/store";
import { MONTHS, type MonthKey } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";

interface Props {
  mes?: MonthKey;
}

function buildDigest(state: ReturnType<typeof useFinance>["state"], mes: MonthKey) {
  const summary = monthSummary(state, mes);
  const md = state.meses[mes];
  const monthLabel = MONTHS.find((m) => m.key === mes)?.label ?? mes;

  // Top categorias do mês
  const catTotals = new Map<string, number>();
  for (const t of md.transactions) {
    if (t.tipo === "saida") {
      catTotals.set(t.categoriaId, (catTotals.get(t.categoriaId) || 0) + t.valor);
    }
  }
  const topCategoriasGasto = Array.from(catTotals.entries())
    .map(([id, valor]) => ({
      nome: state.categorias.find((c) => c.id === id)?.nome ?? "—",
      valor,
    }))
    .sort((a, b) => b.valor - a.valor)
    .slice(0, 6);

  // Histórico (até o mês atual)
  const idx = MONTHS.findIndex((m) => m.key === mes);
  const historico = MONTHS.slice(0, idx + 1).map((m) => {
    const s = monthSummary(state, m.key);
    return {
      mes: m.short,
      entrada: s.entradaReal,
      saida: s.saidaRealTotal,
      saldo: s.saldoReal,
    };
  });

  // Soma de essenciais e não essenciais (real)
  const essIds = new Set(state.categorias.filter((c) => c.grupo === "essencial").map((c) => c.id));
  const naoEssIds = new Set(state.categorias.filter((c) => c.grupo === "nao_essencial").map((c) => c.id));
  let essencialReal = 0;
  let naoEssencialReal = 0;
  for (const t of md.transactions) {
    if (t.tipo !== "saida") continue;
    if (essIds.has(t.categoriaId)) essencialReal += t.valor;
    else if (naoEssIds.has(t.categoriaId)) naoEssencialReal += t.valor;
  }

  const dividasAbertas = state.snowball
    .filter((d) => d.valorAtual > 0)
    .sort((a, b) => a.valorAtual - b.valorAtual)
    .slice(0, 10)
    .map((d) => ({ nome: d.nome, valorAtual: d.valorAtual, minMensal: d.minMensal }));

  return {
    mes: monthLabel,
    ano: state.ano,
    entradaReal: summary.entradaReal,
    entradaEstimada: summary.entradaEstimada,
    saidaReal: summary.saidaRealTotal,
    saidaEstimada: summary.saidaEstimadaTotal,
    saldoReal: summary.saldoReal,
    saldoEstimado: summary.saldoEstimado,
    essencialReal,
    essencialEstimado: summary.essencialEstimado,
    naoEssencialReal,
    naoEssencialEstimado: summary.naoEssEstimado,
    topCategoriasGasto,
    dividasAbertas,
    historicoUltimosMeses: historico,
  };
}

function renderMarkdown(md: string) {
  // Renderização leve: headers ### e bullets - .
  const lines = md.split("\n");
  const out: React.ReactNode[] = [];
  let bulletBuffer: string[] = [];
  const flushBullets = (key: string) => {
    if (bulletBuffer.length === 0) return;
    out.push(
      <ul key={`ul-${key}`} className="my-2 space-y-1.5 pl-1">
        {bulletBuffer.map((b, i) => (
          <li key={i} className="flex gap-2 text-sm leading-relaxed text-foreground">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
            <span>{b}</span>
          </li>
        ))}
      </ul>,
    );
    bulletBuffer = [];
  };
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) {
      flushBullets(`b${i}`);
      return;
    }
    if (line.startsWith("### ")) {
      flushBullets(`b${i}`);
      out.push(
        <h3 key={i} className="mt-4 mb-1 text-sm font-semibold tracking-tight text-foreground first:mt-0">
          {line.replace(/^###\s+/, "")}
        </h3>,
      );
    } else if (line.startsWith("- ") || line.startsWith("* ")) {
      bulletBuffer.push(line.replace(/^[-*]\s+/, ""));
    } else {
      flushBullets(`b${i}`);
      out.push(
        <p key={i} className="text-sm leading-relaxed text-foreground">
          {line}
        </p>,
      );
    }
  });
  flushBullets("end");
  return out;
}

export function AiInsights({ mes }: Props) {
  const { state } = useFinance();
  const gen = useServerFn(generateFinanceInsights);
  const [loading, setLoading] = useState(false);
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Mês default = atual (índice 0 do ano) caso não passado
  const referenceMes: MonthKey = mes ?? MONTHS[new Date().getMonth()].key;

  const run = async () => {
    setLoading(true);
    setError(null);
    try {
      const digest = buildDigest(state, referenceMes);
      const res = await gen({ data: digest });
      setContent(res.content);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro inesperado.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      {!content && !loading && !error && (
        <div className="flex flex-col items-start gap-3 rounded-md border border-dashed border-primary/30 bg-primary/[0.04] p-5">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <span className="text-sm font-medium text-foreground">
              Insights de IA sobre suas finanças
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            A IA analisa seu mês, histórico e dívidas em aberto e devolve um diagnóstico, alertas
            e próximas ações concretas. Tudo processado no servidor.
          </p>
          <Button onClick={run} className="gap-1.5" size="sm">
            <Sparkles className="size-3.5" /> Gerar insights
          </Button>
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 rounded-md border border-border bg-surface p-4 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Analisando seus dados…
        </div>
      )}

      {error && (
        <div className="space-y-2 rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p className="font-medium text-destructive">Não foi possível gerar agora.</p>
          <p className="text-xs text-muted-foreground">{error}</p>
          <Button onClick={run} size="sm" variant="outline" className="gap-1.5">
            <RefreshCw className="size-3.5" /> Tentar de novo
          </Button>
        </div>
      )}

      {content && (
        <div className="space-y-2">
          <div className="rounded-md border border-border bg-card p-5">{renderMarkdown(content)}</div>
          <div className="flex justify-end">
            <Button onClick={run} size="sm" variant="outline" className="gap-1.5">
              <RefreshCw className="size-3.5" /> Regenerar
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

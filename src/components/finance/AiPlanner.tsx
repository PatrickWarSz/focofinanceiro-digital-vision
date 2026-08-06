import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Sparkles,
  Loader2,
  RefreshCw,
  Wand2,
  Target,
  ShieldCheck,
  Snowflake,
  AlertTriangle,
  CheckCircle2,
  Check,
} from "lucide-react";
import { toast } from "sonner";
import { buildFinancialPlan, type AiPlan } from "@/lib/ai-plan.functions";
import { useFinance, monthSummary } from "@/lib/finance/store";
import { MONTHS, type MonthKey } from "@/lib/finance/types";
import { formatBRL } from "@/lib/finance/format";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const EXEMPLO = `Ganho R$ 4.200 por mês como CLT e minha esposa contribui com R$ 1.100.
Pago R$ 1.300 de aluguel, R$ 320 de mercado por semana, tenho um carro (gasolina ~R$ 400).
Tenho uma dívida de cartão de R$ 6.000 e quero juntar dinheiro pra uma viagem no fim do ano.
Gasto muito com delivery e não consigo guardar nada. Quero começar uma reserva de emergência.`;

interface Props {
  mes: MonthKey;
}

/** Média de gasto real por categoria nos meses já preenchidos. */
function mediasPorCategoria(state: ReturnType<typeof useFinance>["state"]) {
  const totais = new Map<string, { soma: number; meses: Set<string> }>();
  for (const m of MONTHS) {
    for (const t of state.meses[m.key].transactions) {
      if (t.tipo !== "saida") continue;
      const cur = totais.get(t.categoriaId) ?? { soma: 0, meses: new Set<string>() };
      cur.soma += t.valor;
      cur.meses.add(m.key);
      totais.set(t.categoriaId, cur);
    }
  }
  return Array.from(totais.entries())
    .map(([id, v]) => ({
      nome: state.categorias.find((c) => c.id === id)?.nome ?? "—",
      valor: Math.round((v.soma / Math.max(1, v.meses.size)) * 100) / 100,
    }))
    .sort((a, b) => b.valor - a.valor)
    .slice(0, 40);
}

export function AiPlanner({ mes }: Props) {
  const { state, ensureCategoria, setEstimado, addGoal } = useFinance();
  const gerar = useServerFn(buildFinancialPlan);

  const [anamnese, setAnamnese] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<AiPlan | null>(null);
  const [aplicado, setAplicado] = useState(false);
  const [ignorados, setIgnorados] = useState<Set<string>>(new Set());
  const [metasIgnoradas, setMetasIgnoradas] = useState<Set<string>>(new Set());

  const monthLabel = MONTHS.find((m) => m.key === mes)?.label ?? mes;
  const summary = monthSummary(state, mes);

  const totalPlano = useMemo(() => {
    if (!plan) return { entradas: 0, saidas: 0 };
    let entradas = 0;
    let saidas = 0;
    for (const e of plan.estimativas) {
      if (ignorados.has(e.categoria)) continue;
      if (e.grupo === "entrada") entradas += e.valor;
      else saidas += e.valor;
    }
    return { entradas, saidas };
  }, [plan, ignorados]);

  const toggle = (key: string) =>
    setIgnorados((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const toggleMeta = (key: string) =>
    setMetasIgnoradas((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const run = async () => {
    if (anamnese.trim().length < 20) {
      toast.error("Conte um pouco mais sobre sua situação (pelo menos algumas frases).");
      return;
    }
    setLoading(true);
    setError(null);
    setAplicado(false);
    try {
      const res = await gerar({
        data: {
          anamnese: anamnese.trim().slice(0, 6000),
          mes: monthLabel,
          ano: state.ano,
          rendaMensal: summary.entradaReal || summary.entradaEstimada || 0,
          categorias: state.categorias.map((c) => ({ nome: c.nome, grupo: c.grupo })).slice(0, 200),
          mediaPorCategoria: mediasPorCategoria(state),
          metasExistentes: state.metas
            .slice(0, 20)
            .map((m) => ({ nome: m.nome, alvo: m.alvo, guardado: m.guardado })),
          dividas: state.snowball
            .filter((d) => d.valorAtual > 0)
            .slice(0, 20)
            .map((d) => ({ nome: d.nome, valorAtual: d.valorAtual, minMensal: d.minMensal })),
        },
      });
      setPlan(res.plan);
      setIgnorados(new Set());
      setMetasIgnoradas(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro inesperado.");
    } finally {
      setLoading(false);
    }
  };

  const aplicar = () => {
    if (!plan) return;
    let nEst = 0;
    let nMetas = 0;

    for (const e of plan.estimativas) {
      if (ignorados.has(e.categoria)) continue;
      const grupoCat = e.grupo === "entrada" ? "entrada" : e.grupo;
      const catId = ensureCategoria(e.categoria, grupoCat);
      const bucket =
        e.grupo === "entrada" ? "entradas" : e.grupo === "essencial" ? "essenciais" : "naoEssenciais";
      setEstimado(mes, bucket, catId, e.valor);
      nEst++;
    }

    const metasParaCriar = [...plan.metas];
    if (
      plan.reserva &&
      !metasParaCriar.some((m) => m.nome.toLowerCase().includes("reserva")) &&
      !state.metas.some((m) => m.nome.toLowerCase().includes("reserva"))
    ) {
      metasParaCriar.push({
        nome: "Reserva de emergência",
        alvo: plan.reserva.alvo,
        contribuicaoMensal: plan.reserva.mensal,
        prazoMeses: plan.reserva.meses,
      });
    }

    for (const m of metasParaCriar) {
      if (metasIgnoradas.has(m.nome)) continue;
      const jaExiste = state.metas.some(
        (g) => g.nome.trim().toLowerCase() === m.nome.trim().toLowerCase(),
      );
      if (jaExiste) continue;
      addGoal({
        nome: m.nome,
        alvo: m.alvo,
        guardado: 0,
        descricao: m.motivo,
        contribuicaoMensal: m.contribuicaoMensal || undefined,
      });
      nMetas++;
    }

    setAplicado(true);
    toast.success(
      `Plano aplicado: ${nEst} estimativa${nEst === 1 ? "" : "s"} em ${monthLabel}` +
        (nMetas > 0 ? ` e ${nMetas} meta${nMetas === 1 ? "" : "s"} criada${nMetas === 1 ? "" : "s"}.` : "."),
    );
  };

  return (
    <div className="space-y-4">
      {/* Anamnese */}
      <div className="rounded-md border border-border bg-card p-5">
        <div className="mb-1 flex items-center gap-2">
          <Wand2 className="size-4 text-primary" />
          <h2 className="font-display text-sm font-semibold tracking-tight">
            Anamnese financeira
          </h2>
        </div>
        <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
          Conte sua situação com suas palavras: quanto ganha, com quem mora, o que paga todo mês,
          dívidas, sonhos e onde acha que está errando. O consultor monta o planejamento de{" "}
          <strong className="text-foreground">{monthLabel}</strong> e preenche os gastos essenciais,
          não essenciais e suas metas dentro do programa.
        </p>
        <Textarea
          value={anamnese}
          onChange={(e) => setAnamnese(e.target.value)}
          placeholder={EXEMPLO}
          rows={7}
          className="resize-y text-sm"
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button onClick={run} disabled={loading} className="gap-1.5" size="sm">
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
            {loading ? "Montando seu plano…" : "Montar meu planejamento"}
          </Button>
          {!anamnese && (
            <Button
              variant="ghost"
              size="sm"
              className="text-xs"
              onClick={() => setAnamnese(EXEMPLO)}
            >
              Usar exemplo
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="space-y-2 rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p className="font-medium text-destructive">Não foi possível gerar agora.</p>
          <p className="text-xs text-muted-foreground">{error}</p>
          <Button onClick={run} size="sm" variant="outline" className="gap-1.5">
            <RefreshCw className="size-3.5" /> Tentar de novo
          </Button>
        </div>
      )}

      {plan && (
        <div className="space-y-4">
          {/* Diagnóstico */}
          {plan.diagnostico && (
            <div className="rounded-md border border-primary/25 bg-primary/[0.04] p-5">
              <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
                <Sparkles className="size-4 text-primary" /> Diagnóstico
              </div>
              <p className="text-sm leading-relaxed text-foreground">{plan.diagnostico}</p>
              {plan.rendaConsiderada > 0 && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Renda considerada: <strong className="text-foreground">{formatBRL(plan.rendaConsiderada)}</strong>
                </p>
              )}
            </div>
          )}

          {/* Estimativas */}
          <div className="rounded-md border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
              <h3 className="text-sm font-semibold">Planejamento de {monthLabel}</h3>
              <div className="flex gap-3 font-mono text-[11px] text-muted-foreground">
                <span>entradas <strong className="text-foreground">{formatBRL(totalPlano.entradas)}</strong></span>
                <span>saídas <strong className="text-foreground">{formatBRL(totalPlano.saidas)}</strong></span>
                <span>
                  sobra{" "}
                  <strong className={cn(totalPlano.entradas - totalPlano.saidas >= 0 ? "text-emerald-600" : "text-destructive")}>
                    {formatBRL(totalPlano.entradas - totalPlano.saidas)}
                  </strong>
                </span>
              </div>
            </div>
            <ul className="divide-y divide-border">
              {plan.estimativas.map((e) => {
                const off = ignorados.has(e.categoria);
                return (
                  <li
                    key={e.categoria}
                    className={cn(
                      "flex items-start gap-3 px-5 py-2.5 text-sm transition-opacity",
                      off && "opacity-40",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => toggle(e.categoria)}
                      aria-label={off ? "Incluir no plano" : "Remover do plano"}
                      className={cn(
                        "mt-0.5 grid size-4 shrink-0 place-items-center rounded border transition-colors",
                        off ? "border-border" : "border-primary bg-primary text-primary-foreground",
                      )}
                    >
                      {!off && <Check className="size-3" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="truncate font-medium">{e.categoria}</span>
                        <span className="shrink-0 font-mono text-sm">{formatBRL(e.valor)}</span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="rounded-full bg-muted px-1.5 py-0.5 uppercase tracking-wide">
                          {e.grupo === "entrada" ? "entrada" : e.grupo === "essencial" ? "essencial" : "não essencial"}
                        </span>
                        {e.justificativa && <span className="truncate">{e.justificativa}</span>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Metas + reserva */}
          {(plan.metas.length > 0 || plan.reserva) && (
            <div className="rounded-md border border-border bg-card">
              <div className="border-b border-border px-5 py-3 text-sm font-semibold">
                <span className="inline-flex items-center gap-2"><Target className="size-4 text-primary" /> Metas sugeridas</span>
              </div>
              <ul className="divide-y divide-border">
                {plan.metas.map((m) => {
                  const off = metasIgnoradas.has(m.nome);
                  return (
                    <li key={m.nome} className={cn("flex items-start gap-3 px-5 py-2.5 text-sm", off && "opacity-40")}>
                      <button
                        type="button"
                        onClick={() => toggleMeta(m.nome)}
                        aria-label={off ? "Incluir meta" : "Remover meta"}
                        className={cn(
                          "mt-0.5 grid size-4 shrink-0 place-items-center rounded border transition-colors",
                          off ? "border-border" : "border-primary bg-primary text-primary-foreground",
                        )}
                      >
                        {!off && <Check className="size-3" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="truncate font-medium">{m.nome}</span>
                          <span className="shrink-0 font-mono text-sm">{formatBRL(m.alvo)}</span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {formatBRL(m.contribuicaoMensal)}/mês
                          {m.prazoMeses ? ` · ${m.prazoMeses} meses` : ""}
                          {m.motivo ? ` · ${m.motivo}` : ""}
                        </p>
                      </div>
                    </li>
                  );
                })}
                {plan.reserva && (
                  <li className="flex items-start gap-3 px-5 py-2.5 text-sm">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div>
                      <div className="font-medium">Reserva de emergência</div>
                      <p className="text-[11px] text-muted-foreground">
                        Alvo {formatBRL(plan.reserva.alvo)} ({plan.reserva.meses} meses de custo) ·{" "}
                        {formatBRL(plan.reserva.mensal)}/mês
                      </p>
                    </div>
                  </li>
                )}
              </ul>
            </div>
          )}

          {/* Dívidas */}
          {plan.dividas.length > 0 && (
            <div className="rounded-md border border-border bg-card">
              <div className="border-b border-border px-5 py-3 text-sm font-semibold">
                <span className="inline-flex items-center gap-2"><Snowflake className="size-4 text-primary" /> Ordem de ataque das dívidas</span>
              </div>
              <ol className="divide-y divide-border">
                {plan.dividas.map((d) => (
                  <li key={d.nome} className="flex gap-3 px-5 py-2.5 text-sm">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 font-mono text-[10px] text-primary">
                      {d.ordem}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="font-medium">{d.nome}</span>
                        {d.sugestaoMensal > 0 && (
                          <span className="font-mono text-xs text-muted-foreground">
                            {formatBRL(d.sugestaoMensal)}/mês
                          </span>
                        )}
                      </div>
                      {d.acao && <p className="text-[11px] text-muted-foreground">{d.acao}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Recomendações e avisos */}
          {(plan.recomendacoes.length > 0 || plan.avisos.length > 0) && (
            <div className="grid gap-4 md:grid-cols-2">
              {plan.recomendacoes.length > 0 && (
                <div className="rounded-md border border-border bg-card p-5">
                  <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                    <CheckCircle2 className="size-4 text-emerald-600" /> Próximas ações
                  </div>
                  <ul className="space-y-1.5">
                    {plan.recomendacoes.map((r, i) => (
                      <li key={i} className="flex gap-2 text-sm leading-relaxed">
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                        <span>{r}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {plan.avisos.length > 0 && (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/[0.06] p-5">
                  <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                    <AlertTriangle className="size-4 text-amber-600" /> Atenção
                  </div>
                  <ul className="space-y-1.5">
                    {plan.avisos.map((r, i) => (
                      <li key={i} className="flex gap-2 text-sm leading-relaxed">
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-500" />
                        <span>{r}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Aplicar */}
          <div className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-primary/30 bg-card/95 p-4 shadow-lg backdrop-blur">
            <p className="text-xs text-muted-foreground">
              Nada é gravado até você confirmar. Ao aplicar, as estimativas entram em{" "}
              <strong className="text-foreground">{monthLabel}</strong> e as metas marcadas são criadas.
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={run} disabled={loading} className="gap-1.5">
                <RefreshCw className="size-3.5" /> Refazer
              </Button>
              <Button size="sm" onClick={aplicar} className="gap-1.5">
                {aplicado ? <CheckCircle2 className="size-3.5" /> : <Wand2 className="size-3.5" />}
                {aplicado ? "Aplicar novamente" : "Aplicar no programa"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

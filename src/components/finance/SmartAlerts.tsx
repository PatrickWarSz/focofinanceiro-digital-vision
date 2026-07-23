import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Info, CheckCircle2, TrendingUp, ArrowRight } from "lucide-react";
import { useFinance, monthSummary } from "@/lib/finance/store";
import { computeAlerts, type AlertLevel } from "@/lib/finance/alerts";
import { sugerirEstimados } from "@/lib/finance/suggest";
import type { MonthKey } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatBRL } from "@/lib/finance/format";
import { toast } from "sonner";

const ICONS: Record<AlertLevel, React.ComponentType<{ className?: string }>> = {
  danger: AlertTriangle,
  warning: AlertTriangle,
  info: Info,
  success: CheckCircle2,
};

const STYLES: Record<AlertLevel, string> = {
  danger: "border-destructive/30 bg-destructive/5 text-destructive",
  warning: "border-warning/40 bg-warning/[0.08] text-warning-foreground",
  info: "border-primary/25 bg-primary/[0.04] text-foreground",
  success: "border-[color:var(--color-success)]/30 bg-[color:var(--color-success)]/[0.08] text-foreground",
};

interface Props {
  mes: MonthKey;
}

export function SmartAlerts({ mes }: Props) {
  const { state, setEstimado } = useFinance();
  const alerts = useMemo(() => computeAlerts(state, mes), [state, mes]);
  const sugestoes = useMemo(() => sugerirEstimados(state, mes), [state, mes]);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _summary = monthSummary(state, mes);

  if (alerts.length === 0 && sugestoes.length === 0) return null;

  function aplicarSugestao(catId: string, grupo: "entradas" | "essenciais" | "naoEssenciais", valor: number) {
    setEstimado(mes, grupo, catId, valor);
    toast.success("Estimativa aplicada");
  }

  function aplicarTodas() {
    for (const s of sugestoes) aplicarSugestao(s.categoriaId, s.grupo, s.mediaHistorica);
    toast.success(`${sugestoes.length} estimativas aplicadas com base no histórico`);
  }

  return (
    <div className="space-y-3">
      {alerts.map((a) => {
        const Icon = ICONS[a.level];
        return (
          <div
            key={a.id}
            className={cn(
              "flex items-start gap-3 rounded-md border px-4 py-3",
              STYLES[a.level],
            )}
          >
            <Icon className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">{a.titulo}</div>
              <div className="mt-0.5 text-xs opacity-90">{a.descricao}</div>
            </div>
            {a.cta && (
              <Button asChild size="sm" variant="ghost" className="h-8 shrink-0 gap-1">
                <Link to={a.cta.to}>
                  {a.cta.label} <ArrowRight className="size-3" />
                </Link>
              </Button>
            )}
          </div>
        );
      })}

      {sugestoes.length > 0 && (
        <div className="rounded-md border border-primary/25 bg-primary/[0.03] p-4">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="flex gap-2">
              <TrendingUp className="mt-0.5 size-4 text-primary" />
              <div>
                <div className="text-sm font-semibold text-foreground">
                  {sugestoes.length} sugestão{sugestoes.length > 1 ? "ões" : ""} baseada{sugestoes.length > 1 ? "s" : ""} no seu histórico
                </div>
                <div className="text-xs text-muted-foreground">
                  Aplique estimativas automaticamente para categorias em zero.
                </div>
              </div>
            </div>
            <Button size="sm" onClick={aplicarTodas} className="h-8 shrink-0">
              Aplicar todas
            </Button>
          </div>
          <div className="space-y-1.5">
            {sugestoes.slice(0, 5).map((s) => (
              <div
                key={s.categoriaId}
                className="flex items-center justify-between gap-3 rounded border border-border/60 bg-background/60 px-3 py-1.5"
              >
                <span className="min-w-0 truncate text-sm">{s.categoriaNome}</span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="num text-xs text-muted-foreground">
                    média {formatBRL(s.mediaHistorica)}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7"
                    onClick={() => aplicarSugestao(s.categoriaId, s.grupo, s.mediaHistorica)}
                  >
                    Aplicar
                  </Button>
                </div>
              </div>
            ))}
            {sugestoes.length > 5 && (
              <div className="pt-1 text-center text-[11px] text-muted-foreground">
                +{sugestoes.length - 5} mais…
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

import { cn } from "@/lib/utils";
import { formatBRL } from "@/lib/finance/format";

export function KpiCard({
  label,
  estimado,
  real,
  tone = "neutral",
  invert = false,
}: {
  label: string;
  estimado: number;
  real: number;
  tone?: "neutral" | "positive" | "negative" | "primary";
  /** Se true, "Real > Estimado" é negativo (gasto). Se false, positivo (entrada). */
  invert?: boolean;
}) {
  const diff = real - estimado;
  const isGood = invert ? diff <= 0 : diff >= 0;
  const diffTone = diff === 0 ? "neutral" : isGood ? "positive" : "negative";

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        {label}
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Real</div>
          <div
            className={cn(
              "num font-display text-xl font-semibold leading-tight",
              tone === "primary" && "text-primary",
              tone === "positive" && "text-[color:var(--color-success)]",
              tone === "negative" && "text-destructive",
            )}
          >
            {formatBRL(real)}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Estimado</div>
          <div className="num text-sm font-medium text-muted-foreground">{formatBRL(estimado)}</div>
        </div>
      </div>
      <div
        className={cn(
          "num mt-2 inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium",
          diffTone === "positive" && "bg-[color:var(--color-success)]/10 text-[color:var(--color-success)]",
          diffTone === "negative" && "bg-destructive/10 text-destructive",
          diffTone === "neutral" && "bg-muted text-muted-foreground",
        )}
      >
        {diff > 0 ? "+" : diff < 0 ? "−" : ""}
        {formatBRL(Math.abs(diff))}
      </div>
    </div>
  );
}

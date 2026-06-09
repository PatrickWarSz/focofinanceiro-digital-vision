import { cn } from "@/lib/utils";
import { formatBRL } from "@/lib/finance/format";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

type Tone = "neutral" | "positive" | "negative" | "primary";

export function KpiCard({
  label,
  estimado,
  real,
  tone = "neutral",
  invert = false,
  icon,
}: {
  label: string;
  estimado: number;
  real: number;
  tone?: Tone;
  /** Se true, "Real > Estimado" é negativo (estourou orçamento). */
  invert?: boolean;
  icon?: React.ReactNode;
}) {
  const diff = real - estimado;
  const isGood = invert ? diff <= 0 : diff >= 0;
  const diffTone: Tone = diff === 0 ? "neutral" : isGood ? "positive" : "negative";

  const pct = estimado > 0 ? Math.min(100, Math.round((real / estimado) * 100)) : real > 0 ? 100 : 0;

  // Cores por tone (faixa, barra, valor real)
  const palette = {
    primary: {
      bg: "bg-primary/[0.06] border-primary/20",
      accent: "bg-primary",
      value: "text-primary",
      chip: "bg-primary/10 text-primary",
      iconBg: "bg-primary text-primary-foreground",
    },
    positive: {
      bg: "bg-[color:var(--color-success)]/[0.06] border-[color:var(--color-success)]/25",
      accent: "bg-[color:var(--color-success)]",
      value: "text-[color:var(--color-success)]",
      chip: "bg-[color:var(--color-success)]/12 text-[color:var(--color-success)]",
      iconBg: "bg-[color:var(--color-success)] text-white",
    },
    negative: {
      bg: "bg-destructive/[0.05] border-destructive/25",
      accent: "bg-destructive",
      value: "text-destructive",
      chip: "bg-destructive/10 text-destructive",
      iconBg: "bg-destructive text-destructive-foreground",
    },
    neutral: {
      bg: "bg-card border-border",
      accent: "bg-foreground/70",
      value: "text-foreground",
      chip: "bg-muted text-muted-foreground",
      iconBg: "bg-foreground text-background",
    },
  }[tone];

  const diffPalette =
    diffTone === "positive"
      ? "bg-[color:var(--color-success)]/12 text-[color:var(--color-success)] ring-[color:var(--color-success)]/20"
      : diffTone === "negative"
        ? "bg-destructive/10 text-destructive ring-destructive/20"
        : "bg-muted text-muted-foreground ring-border";

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border p-5 shadow-sm",
        palette.bg,
      )}
    >
      {/* faixa de cor lateral */}
      <span className={cn("absolute inset-y-0 left-0 w-1", palette.accent)} aria-hidden />

      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          {icon && (
            <div className={cn("grid size-8 place-items-center rounded-lg", palette.iconBg)}>
              {icon}
            </div>
          )}
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            {label}
          </div>
        </div>
        <span
          className={cn(
            "num inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset",
            diffPalette,
          )}
          title={`${invert ? "Acima do estimado é ruim" : "Acima do estimado é bom"}`}
        >
          {diff > 0 ? (
            <ArrowUpRight className="size-3" />
          ) : diff < 0 ? (
            <ArrowDownRight className="size-3" />
          ) : (
            <Minus className="size-3" />
          )}
          {formatBRL(Math.abs(diff))}
        </span>
      </div>

      <div className="mt-3">
        <div
          className={cn(
            "num font-display text-[28px] font-semibold leading-none tracking-tight",
            palette.value,
          )}
        >
          {formatBRL(real)}
        </div>
        <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
          <span>
            Real <span className="text-foreground/60">vs</span> estimado{" "}
            <span className="num font-medium text-foreground/80">{formatBRL(estimado)}</span>
          </span>
          {estimado > 0 && <span className="num font-medium">{pct}%</span>}
        </div>

        {/* barra de progresso */}
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-foreground/[0.06]">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              estimado === 0
                ? "bg-foreground/20"
                : invert && real > estimado
                  ? "bg-destructive"
                  : palette.accent,
            )}
            style={{ width: `${estimado === 0 ? (real > 0 ? 100 : 0) : pct}%` }}
          />
        </div>
        {estimado === 0 && (
          <div className="mt-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            Sem estimativa definida
          </div>
        )}
      </div>
    </div>
  );
}

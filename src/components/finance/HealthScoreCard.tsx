import { useState } from "react";
import { ChevronDown, Info, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HealthScore } from "@/lib/finance/calculations";

interface Props {
  score: HealthScore;
  delta?: number; // vs mês anterior
}

const TONE = {
  success: {
    ring: "stroke-emerald-500",
    text: "text-emerald-600 dark:text-emerald-400",
    bg: "bg-emerald-500/10",
    border: "border-emerald-500/25",
  },
  warning: {
    ring: "stroke-amber-500",
    text: "text-amber-600 dark:text-amber-400",
    bg: "bg-amber-500/10",
    border: "border-amber-500/25",
  },
  danger: {
    ring: "stroke-red-500",
    text: "text-red-600 dark:text-red-400",
    bg: "bg-red-500/10",
    border: "border-red-500/25",
  },
  neutral: {
    ring: "stroke-slate-400",
    text: "text-slate-500",
    bg: "bg-slate-500/10",
    border: "border-slate-500/25",
  },
} as const;

export function HealthScoreCard({ score, delta }: Props) {
  const [open, setOpen] = useState(false);
  const tone = TONE[score.cor];
  const circ = 2 * Math.PI * 42;
  const dash = (score.total / 100) * circ;

  return (
    <div className={cn("rounded-xl border bg-card", tone.border)}>
      <div className="flex items-center gap-4 p-4 md:p-5">
        <div className="relative shrink-0">
          <svg width={100} height={100} viewBox="0 0 100 100" className="-rotate-90">
            <circle cx={50} cy={50} r={42} strokeWidth={8} className="fill-none stroke-muted" />
            <circle
              cx={50}
              cy={50}
              r={42}
              strokeWidth={8}
              strokeLinecap="round"
              className={cn("fill-none transition-all", tone.ring)}
              strokeDasharray={`${dash} ${circ}`}
            />
          </svg>
          <div className="absolute inset-0 grid place-items-center">
            <div className="text-center">
              <div className={cn("font-display text-2xl font-bold tabular-nums", tone.text)}>
                {score.total}
              </div>
              <div className="-mt-1 font-mono text-[9px] uppercase tracking-widest text-muted-foreground">
                /100
              </div>
            </div>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2">
            <Shield className={cn("size-4", tone.text)} />
            <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Health Score
            </span>
          </div>
          <div className={cn("font-display text-xl font-semibold", tone.text)}>
            {score.faixa}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Saúde financeira do mês</span>
            {delta != null && delta !== 0 && (
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                  delta > 0
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : "bg-red-500/15 text-red-600 dark:text-red-400",
                )}
              >
                {delta > 0 ? "+" : ""}
                {delta} vs mês anterior
              </span>
            )}
          </div>
        </div>

        <button
          onClick={() => setOpen((v) => !v)}
          className="hidden shrink-0 items-center gap-1 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent md:inline-flex"
        >
          <Info className="size-3.5" />
          {open ? "Ocultar" : "Ver fórmula"}
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
        </button>
      </div>

      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-center gap-1 border-t border-border px-3 py-2 text-[11px] font-medium text-muted-foreground hover:bg-accent md:hidden"
      >
        <Info className="size-3" />
        {open ? "Ocultar componentes" : "Ver componentes do score"}
        <ChevronDown className={cn("size-3 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="grid grid-cols-1 gap-2 border-t border-border p-4 md:grid-cols-2">
          {score.componentes.map((c) => (
            <div key={c.chave} className="rounded-md border border-border bg-background/50 p-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-medium">{c.label}</span>
                <span className="font-mono text-[10px] text-muted-foreground">peso {c.peso}%</span>
              </div>
              <div className="mb-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    "h-full transition-all",
                    c.valor >= 70 ? "bg-emerald-500" : c.valor >= 40 ? "bg-amber-500" : "bg-red-500",
                  )}
                  style={{ width: `${c.valor}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>{c.descricao}</span>
                <span className="tabular-nums font-semibold">{c.valor}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

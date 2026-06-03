import { cn } from "@/lib/utils";
import { formatBRL } from "@/lib/finance/format";

export function Stat({
  label,
  value,
  hint,
  tone = "neutral",
  className,
}: {
  label: string;
  value: number | string;
  hint?: string;
  tone?: "neutral" | "positive" | "negative" | "primary";
  className?: string;
}) {
  const v = typeof value === "number" ? formatBRL(value) : value;
  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-card p-5",
        className,
      )}
    >
      <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </div>
      <div
        className={cn(
          "num mt-2 text-2xl font-semibold tracking-tight",
          tone === "positive" && "text-[color:var(--color-success)]",
          tone === "negative" && "text-destructive",
          tone === "primary" && "text-primary",
        )}
      >
        {v}
      </div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

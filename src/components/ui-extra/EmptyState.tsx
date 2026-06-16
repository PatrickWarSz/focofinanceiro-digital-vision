import { cn } from "@/lib/utils";
import { type ReactNode } from "react";

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  /** Dicas extras / 1-3 bullets explicativos */
  hints?: string[];
  className?: string;
  /** "compact" reduz padding (uso em sub-seções) */
  variant?: "default" | "compact";
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  hints,
  className,
  variant = "default",
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border border-dashed border-border bg-gradient-to-br from-surface to-card",
        variant === "default" ? "p-8 md:p-10" : "p-5 md:p-6",
        className,
      )}
    >
      {/* Decoração de fundo */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-10 -top-10 size-48 rounded-full bg-primary/[0.04] blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-16 -left-10 size-40 rounded-full bg-primary/[0.03] blur-3xl"
      />

      <div className="relative mx-auto flex max-w-md flex-col items-center text-center">
        <div
          className={cn(
            "grid place-items-center rounded-2xl bg-primary/10 text-primary ring-1 ring-inset ring-primary/20",
            variant === "default" ? "size-14 mb-4" : "size-11 mb-3",
          )}
        >
          {icon}
        </div>
        <h3
          className={cn(
            "font-display font-semibold tracking-tight text-foreground",
            variant === "default" ? "text-lg" : "text-base",
          )}
        >
          {title}
        </h3>
        <p
          className={cn(
            "mt-1.5 text-muted-foreground",
            variant === "default" ? "text-sm" : "text-[13px]",
          )}
        >
          {description}
        </p>

        {hints && hints.length > 0 && (
          <ul className="mt-4 w-full space-y-1.5 text-left">
            {hints.map((h, i) => (
              <li
                key={i}
                className="flex gap-2 rounded-md bg-background/60 px-3 py-2 text-[13px] text-foreground/85 ring-1 ring-inset ring-border/60"
              >
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        )}

        {action && <div className="mt-5">{action}</div>}
      </div>
    </div>
  );
}

import { CATEGORY_COLORS } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

interface Props {
  value?: string;
  onChange: (cor: string) => void;
  size?: "sm" | "md";
}

export function ColorPicker({ value, onChange, size = "md" }: Props) {
  const dim = size === "sm" ? "size-5" : "size-6";
  return (
    <div className="flex flex-wrap gap-1.5">
      {CATEGORY_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          aria-label={`Cor ${c}`}
          className={cn(
            "rounded-full ring-offset-2 ring-offset-background transition-all",
            dim,
            value === c ? "ring-2 ring-ring scale-110" : "hover:scale-110",
          )}
          style={{ backgroundColor: c }}
        />
      ))}
    </div>
  );
}

export function CategoryDot({ cor, className }: { cor?: string; className?: string }) {
  return (
    <span
      className={cn("inline-block size-2.5 shrink-0 rounded-full", className)}
      style={{ backgroundColor: cor || "var(--color-muted-foreground)" }}
    />
  );
}

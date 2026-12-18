import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { parseDecimalBR } from "@/lib/finance/format";

const decimal = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function MoneyInput({ value, onChange, label, className }: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(decimal.format(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setDraft(decimal.format(value)); setInvalid(false); }, [value]);
  return <Input
    type="text"
    inputMode="decimal"
    aria-label={label}
    aria-invalid={invalid}
    className={className}
    value={draft}
    onChange={event => { setDraft(event.target.value); setInvalid(false); }}
    onBlur={() => {
      const amount = parseDecimalBR(draft);
      if (amount === null) { setInvalid(true); return; }
      onChange(amount);
      setDraft(decimal.format(amount));
    }}
  />;
}
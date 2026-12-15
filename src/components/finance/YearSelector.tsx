import { useFinance } from "@/lib/finance/store";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function YearSelector() {
  const { state, selectYear, loading } = useFinance();
  const current = new Date().getFullYear();
  const first = Math.min(current - 5, state.ano - 1);
  const last = Math.max(current + 5, state.ano + 1);
  const years = Array.from({ length: last - first + 1 }, (_, index) => first + index);
  return (
    <Select value={String(state.ano)} onValueChange={(value) => void selectYear(Number(value))} disabled={loading}>
      <SelectTrigger aria-label="Selecionar ano financeiro" className="h-9 w-24 bg-background">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {years.map((year) => <SelectItem key={year} value={String(year)}>{year}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
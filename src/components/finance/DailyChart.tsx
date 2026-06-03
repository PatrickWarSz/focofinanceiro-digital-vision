import { useMemo } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { useFinance } from "@/lib/finance/store";
import type { MonthKey } from "@/lib/finance/types";
import { formatBRL } from "@/lib/finance/format";

export function DailyChart({ mes }: { mes: MonthKey }) {
  const { state } = useFinance();
  const md = state.meses[mes];

  const data = useMemo(() => {
    const acc: Record<string, number> = {};
    for (const t of md.transactions) {
      if (t.tipo !== "saida") continue;
      const d = t.data.slice(8, 10);
      acc[d] = (acc[d] || 0) + t.valor;
    }
    return Object.keys(acc)
      .sort()
      .map((d) => ({ dia: d, valor: Number(acc[d].toFixed(2)) }));
  }, [md.transactions]);

  if (data.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center text-xs text-muted-foreground">
        Sem saídas registradas no mês.
      </div>
    );
  }

  return (
    <div className="h-44">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="dia" tick={{ fontSize: 10, fill: "var(--color-muted-foreground)" }} tickLine={false} axisLine={false} />
          <YAxis hide />
          <Tooltip
            cursor={{ stroke: "var(--color-primary)", strokeWidth: 1, strokeDasharray: "3 3" }}
            contentStyle={{
              background: "var(--color-card)",
              border: "1px solid var(--color-border)",
              borderRadius: 8,
              fontSize: 12,
            }}
            formatter={(v: number) => [formatBRL(v), "Saída"]}
            labelFormatter={(d) => `Dia ${d}`}
          />
          <Area type="monotone" dataKey="valor" stroke="var(--color-primary)" strokeWidth={2} fill="url(#grad)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

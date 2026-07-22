import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TrendingUp } from "lucide-react";
import type { PontoProjecao } from "@/lib/finance/calculations";
import { formatBRL } from "@/lib/finance/format";

export function ProjecaoAnual({ pontos }: { pontos: PontoProjecao[] }) {
  const primeiroProjetado = pontos.findIndex((p) => p.fonte === "projetado");
  const linhaCorte =
    primeiroProjetado > 0 ? pontos[primeiroProjetado - 1].mes : undefined;

  const final = pontos[pontos.length - 1];
  const inicial = pontos[0];
  const variacao = final.saldoAcumulado - inicial.saldoAcumulado;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="inline-flex items-center gap-2 rounded-md bg-primary/10 px-2.5 py-1.5 text-primary">
          <TrendingUp className="size-3.5" />
          <span className="font-medium">
            Projeção baseada nos últimos meses reais + recorrências ativas
          </span>
        </div>
        <div className="text-muted-foreground">
          Em <strong className="text-foreground">{final.mes}</strong> você deve
          ter{" "}
          <strong
            className={
              final.saldoAcumulado >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-red-600 dark:text-red-400"
            }
          >
            {formatBRL(final.saldoAcumulado)}
          </strong>{" "}
          acumulado ({variacao >= 0 ? "+" : ""}
          {formatBRL(variacao)} vs início)
        </div>
      </div>

      <div className="h-72 w-full">
        <ResponsiveContainer>
          <AreaChart
            data={pontos}
            margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
          >
            <defs>
              <linearGradient id="saldoGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#2563EB" stopOpacity={0.35} />
                <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis
              dataKey="mes"
              stroke="var(--color-muted-foreground)"
              fontSize={11}
            />
            <YAxis
              stroke="var(--color-muted-foreground)"
              fontSize={11}
              tickFormatter={(v: number) =>
                v.toLocaleString("pt-BR", { notation: "compact" })
              }
            />
            <Tooltip
              contentStyle={{
                background: "var(--color-card)",
                border: "1px solid var(--color-border)",
                borderRadius: 8,
                fontSize: 12,
              }}
              formatter={(v: number, name) => [
                formatBRL(v),
                name === "saldoAcumulado" ? "Acumulado" : name,
              ]}
              labelFormatter={(l, p) => {
                const src = p?.[0]?.payload as PontoProjecao | undefined;
                return `${l} ${src?.fonte === "real" ? "· real" : "· projetado"}`;
              }}
            />
            {linhaCorte && (
              <ReferenceLine
                x={linhaCorte}
                stroke="var(--color-muted-foreground)"
                strokeDasharray="4 4"
                label={{
                  value: "hoje",
                  fill: "var(--color-muted-foreground)",
                  fontSize: 10,
                  position: "insideTopRight",
                }}
              />
            )}
            <Area
              type="monotone"
              dataKey="saldoAcumulado"
              stroke="#2563EB"
              strokeWidth={2}
              fill="url(#saldoGrad)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        A linha pontilhada marca <strong>hoje</strong>. À esquerda é o que
        realmente aconteceu; à direita é a projeção assumindo que você mantenha
        o padrão dos últimos 3 meses e cumpra as recorrências ativas. Meta,
        aporte extra ou controle de dívidas mudam essa curva pra melhor.
      </p>
    </div>
  );
}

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
import { TrendingUp, AlertCircle, Info } from "lucide-react";
import type { ResultadoProjecao, PontoProjecao } from "@/lib/finance/calculations";
import { formatBRL } from "@/lib/finance/format";

export function ProjecaoAnual({ resultado }: { resultado: ResultadoProjecao }) {
  const { pontos, premissas } = resultado;

  if (!premissas.temBaseSuficiente) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-surface/50 p-8 text-center">
        <div className="mb-2 grid size-10 place-items-center rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
          <AlertCircle className="size-5" />
        </div>
        <h4 className="text-sm font-semibold text-foreground">Sem base suficiente para projetar</h4>
        <p className="mt-1 max-w-md text-xs text-muted-foreground">
          Para não gerar projeções irreais a partir de entradas avulsas ou parciais, o sistema projeta o futuro com base em receitas recorrentes, compromissos e parcelas de dívidas.
        </p>
        <p className="mt-2 text-xs font-medium text-primary">
          Cadastre suas entradas/saídas fixas em Configurações ou Dívidas na Bola de Neve.
        </p>
      </div>
    );
  }

  const primeiroProjetado = pontos.findIndex((p) => p.fonte === "projetado");
  const linhaCorte = primeiroProjetado > 0 ? pontos[primeiroProjetado - 1].mes : undefined;

  const final = pontos[pontos.length - 1];
  const inicial = pontos[0];
  const variacao = final.saldoAcumulado - inicial.saldoAcumulado;

  return (
    <div className="space-y-4">
      {/* Resumo e Premissas */}
      <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between text-xs">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <TrendingUp className="size-3.5 text-primary" />
            <span>Premissas da projeção futura:</span>
          </div>
          <div className="text-[11px] text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5">
            <span>Entradas recorrentes: <strong className="text-foreground">{formatBRL(premissas.entradasRecorrentes)}/mês</strong></span>
            <span>·</span>
            <span>Saídas recorrentes: <strong className="text-foreground">{formatBRL(premissas.recorrenciasSaida)}/mês</strong></span>
            {premissas.dividasParcelas > 0 && (
              <>
                <span>·</span>
                <span>Parcelas de dívidas com vencimento no período: <strong className="text-foreground">{formatBRL(premissas.dividasParcelas)}</strong></span>
              </>
            )}
          </div>
        </div>

        <div className="text-muted-foreground sm:text-right border-t sm:border-t-0 pt-2 sm:pt-0">
          Saldo projetado em <strong className="text-foreground">{final.mes}</strong>:{" "}
          <strong
            className={
              final.saldoAcumulado >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-red-600 dark:text-red-400"
            }
          >
            {formatBRL(final.saldoAcumulado)}
          </strong>
        </div>
      </div>

      {/* Gráfico */}
      <div className="h-72 w-full">
        <ResponsiveContainer>
          <AreaChart data={pontos} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
            <defs>
              <linearGradient id="saldoGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#2563EB" stopOpacity={0.35} />
                <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis dataKey="mes" stroke="var(--color-muted-foreground)" fontSize={11} />
            <YAxis
              stroke="var(--color-muted-foreground)"
              fontSize={11}
              tickFormatter={(v: number) => v.toLocaleString("pt-BR", { notation: "compact" })}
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
                name === "saldoAcumulado" ? "Saldo Acumulado" : name,
              ]}
              labelFormatter={(l, p) => {
                const src = p?.[0]?.payload as PontoProjecao | undefined;
                return `${l} (${src?.fonte === "real" ? "Dado Real" : "Projetado Conhecido"})`;
              }}
            />
            {linhaCorte && (
              <ReferenceLine
                x={linhaCorte}
                stroke="var(--color-muted-foreground)"
                strokeDasharray="4 4"
                label={{
                  value: "Divisão Real / Projeção",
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

      <div className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
        <Info className="size-3.5 shrink-0 mt-0.5 text-primary" />
        <p>
          Meses à esquerda da linha pontilhada são <strong>valores reais apurados</strong>. Meses à direita consideram <strong>somente compromissos e receitas recorrentes fixas</strong>, sem estender receitas extraordinárias temporárias.
        </p>
      </div>
    </div>
  );
}

import { cn } from "@/lib/utils";
import { formatBRL } from "@/lib/finance/format";
import { destaqueDoMes } from "@/lib/finance/destaque";
import { ArrowDownRight, ArrowUpRight, Info } from "lucide-react";

/**
 * Herói do dashboard do mês, tratado como o topo de um extrato:
 * o número grande é o saldo em CAIXA (igual ao banco) quando o saldo inicial foi informado;
 * o fluxo do mês (entradas − saídas) aparece rotulado como fluxo, e entradas/saídas são a régua
 * de como se chegou nele. Sem saldo inicial, o destaque se diz "fluxo" e avisa. É o único lugar (junto do relatório anual)
 * que usa o traço serrilhado — o resto da UI fica quieto.
 */
export function LedgerHero({
  label,
  entradaEstimada,
  entradaReal,
  saidaEstimada,
  saidaReal,
  saldoEstimado,
  saldoReal,
  saldoInicial,
  saldoFinalReal,
}: {
  label: string;
  entradaEstimada: number;
  entradaReal: number;
  saidaEstimada: number;
  saidaReal: number;
  saldoEstimado: number;
  /** Fluxo do mês: entradas − saídas (o que antes aparecia como "saldo"). */
  saldoReal: number;
  saldoInicial: number | null | undefined;
  /** Saldo em caixa: saldo inicial + fluxo do mês. */
  saldoFinalReal: number;
}) {
  const d = destaqueDoMes({ saldoInicial, saldoReal, saldoFinalReal, saldoEstimado });
  const positivo = d.valor >= 0;

  return (
    <div className="receipt-edge overflow-hidden rounded-lg border border-border bg-card">
      <div className="px-5 pt-6 pb-5 sm:px-7 sm:pt-7">
        <div className="flex items-baseline justify-between gap-3">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            {d.rotulo} · {label}
          </div>
          {d.modo === "fluxo" && d.fluxo.percentualDoEstimado !== null && (
            <div className="num font-mono text-[11px] text-muted-foreground">
              {d.fluxo.percentualDoEstimado}% do estimado
            </div>
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-1">
          <div
            className={cn(
              "num font-display text-[40px] font-semibold leading-none tracking-tight sm:text-[48px]",
              positivo ? "text-foreground" : "text-destructive",
            )}
          >
            {formatBRL(d.valor)}
          </div>
          {d.modo === "fluxo" && (
            <div className="num pb-1 font-mono text-xs text-muted-foreground">
              estimado {formatBRL(d.fluxo.estimado)}
            </div>
          )}
        </div>

        {d.modo === "caixa" ? (
          <div className="num mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-mono text-xs text-muted-foreground">
            <span>
              {d.fluxo.rotulo}: <strong className="text-foreground">{formatBRL(d.fluxo.valor)}</strong>
            </span>
            <span aria-hidden>·</span>
            <span>estimado {formatBRL(d.fluxo.estimado)}</span>
            {d.fluxo.percentualDoEstimado !== null && (
              <>
                <span aria-hidden>·</span>
                <span>{d.fluxo.percentualDoEstimado}% do estimado</span>
              </>
            )}
          </div>
        ) : (
          <p role="note" className="mt-3 flex items-start gap-1.5 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>{d.aviso}</span>
          </p>
        )}
      </div>

      {/* linha de corte — separa o número-herói do detalhamento, como o
          filete que fecha o total de um extrato antes do detalhamento */}
      <div className="mx-5 border-t border-dashed border-border sm:mx-7" />

      <div className="grid grid-cols-2 divide-x divide-border">
        <div className="px-5 py-4 sm:px-7">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            <ArrowUpRight className="size-3 text-[color:var(--color-success)]" />
            Entradas
          </div>
          <div className="num mt-1.5 font-display text-xl font-semibold tracking-tight text-foreground">
            {formatBRL(entradaReal)}
          </div>
          <div className="num mt-0.5 font-mono text-[11px] text-muted-foreground">
            de {formatBRL(entradaEstimada)} estimado
          </div>
        </div>
        <div className="px-5 py-4 sm:px-7">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            <ArrowDownRight className="size-3 text-destructive" />
            Saídas
          </div>
          <div className="num mt-1.5 font-display text-xl font-semibold tracking-tight text-foreground">
            {formatBRL(saidaReal)}
          </div>
          <div className="num mt-0.5 font-mono text-[11px] text-muted-foreground">
            de {formatBRL(saidaEstimada)} estimado
          </div>
        </div>
      </div>
    </div>
  );
}

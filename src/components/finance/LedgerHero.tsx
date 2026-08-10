import { cn } from "@/lib/utils";
import { formatBRL } from "@/lib/finance/format";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";

/**
 * Herói do dashboard do mês, tratado como o topo de um extrato:
 * o saldo é o número que importa, entradas/saídas são a régua de
 * como se chegou nele. É o único lugar (junto do relatório anual)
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
  caixaInformado,
}: {
  label: string;
  entradaEstimada: number;
  entradaReal: number;
  saidaEstimada: number;
  saidaReal: number;
  saldoEstimado: number;
  saldoReal: number;
  /** Quanto a pessoa informou ter de verdade (finan_caixa_atual). Quando
   *  presente, vira o número principal do card — é a verdade que ela digitou,
   *  em vez do fluxo (entradas-saídas) que pode ficar negativo por atraso de
   *  registro mesmo quando ela tem dinheiro guardado. */
  caixaInformado?: number | null;
}) {
  const usandoCaixa = caixaInformado != null;
  const saldoExibido = usandoCaixa ? caixaInformado! : saldoReal;
  const positivo = saldoExibido >= 0;
  const pctEstimado =
    saldoEstimado !== 0 ? Math.round((saldoExibido / saldoEstimado) * 100) : null;
  const diferencaDoFluxo = usandoCaixa ? caixaInformado! - saldoReal : 0;

  return (
    <div className="receipt-edge overflow-hidden rounded-lg border border-border bg-card">
      <div className="px-5 pt-6 pb-5 sm:px-7 sm:pt-7">
        <div className="flex items-baseline justify-between gap-3">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Saldo · {label}
            {usandoCaixa && <span className="ml-1.5 normal-case text-primary">(seu caixa)</span>}
          </div>
          {pctEstimado !== null && (
            <div className="num font-mono text-[11px] text-muted-foreground">
              {pctEstimado}% do estimado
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
            {formatBRL(saldoExibido)}
          </div>
          <div className="num pb-1 font-mono text-xs text-muted-foreground">
            estimado {formatBRL(saldoEstimado)}
          </div>
        </div>

        {usandoCaixa && Math.abs(diferencaDoFluxo) >= 0.01 && (
          <div className="mt-1.5 font-mono text-[11px] text-muted-foreground">
            Fluxo calculado (entradas − saídas): {formatBRL(saldoReal)}
            {" · "}
            <span className={diferencaDoFluxo >= 0 ? "text-[color:var(--color-success)]" : "text-destructive"}>
              {diferencaDoFluxo >= 0 ? "+" : ""}
              {formatBRL(diferencaDoFluxo)} não registrado
            </span>
          </div>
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

import { useEffect, useState } from "react";
import { Wallet, Pencil, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatBRL } from "@/lib/finance/format";
import { useCaixaAtual } from "@/lib/finance/caixa";
import type { MonthKey } from "@/lib/finance/types";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

/**
 * Caixa atual: o dinheiro que existe de verdade na conta hoje.
 * Resolve o caso "já gastei mas ainda não recebi" — o saldo do mês fica
 * negativo enquanto a conta segue com dinheiro. A partir do caixa,
 * projetamos como ele termina o mês (a receber − a pagar).
 */
export function CaixaAtualCard({
  ano,
  mes,
  aReceber,
  aPagar,
}: {
  ano: number;
  mes: MonthKey;
  aReceber: number;
  aPagar: number;
}) {
  const { valor, atualizadoEm, salvar } = useCaixaAtual(ano, mes);
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState("");

  useEffect(() => {
    setRascunho(valor === null ? "" : String(valor));
  }, [valor, editando]);

  const definido = valor !== null;
  const projetado = (valor ?? 0) + aReceber - aPagar;

  function confirmar() {
    const v = parseFloat(rascunho.replace(/\./g, "").replace(",", "."));
    salvar(Number.isFinite(v) ? v : null);
    setEditando(false);
  }

  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 sm:px-7">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            <Wallet className="size-3 text-primary" />
            Caixa atual · dinheiro em conta
          </div>

          {editando ? (
            <div className="mt-2 flex items-center gap-2">
              <Input
                autoFocus
                inputMode="decimal"
                value={rascunho}
                placeholder="0,00"
                onChange={(e) => setRascunho(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") confirmar();
                  if (e.key === "Escape") setEditando(false);
                }}
                className="num h-11 w-44 text-right text-xl font-semibold"
              />
              <Button size="icon" className="size-9" onClick={confirmar} aria-label="Salvar caixa">
                <Check className="size-4" />
              </Button>
              <Button
                size="icon"
                variant="outline"
                className="size-9"
                onClick={() => setEditando(false)}
                aria-label="Cancelar"
              >
                <X className="size-4" />
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditando(true)}
              className="group mt-1.5 flex items-center gap-2 text-left"
            >
              <span
                className={cn(
                  "num font-display text-[28px] font-semibold leading-none tracking-tight",
                  !definido
                    ? "text-muted-foreground"
                    : (valor ?? 0) >= 0
                      ? "text-foreground"
                      : "text-destructive",
                )}
              >
                {definido ? formatBRL(valor ?? 0) : "Informar"}
              </span>
              <Pencil className="size-3.5 text-muted-foreground opacity-60 group-hover:opacity-100" />
            </button>
          )}

          <p className="mt-1.5 max-w-md text-[11px] text-muted-foreground">
            {definido
              ? atualizadoEm
                ? `Atualizado em ${new Date(atualizadoEm).toLocaleDateString("pt-BR")}`
                : "Saldo informado por você."
              : "Informe quanto você tem em conta hoje — assim o saldo do mês não parece irreal quando você já gastou mas ainda não recebeu."}
          </p>
        </div>

        {definido && (
          <div className="grid grid-cols-3 gap-4 sm:gap-6">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                A receber
              </div>
              <div className="num mt-1 text-sm font-semibold text-[color:var(--color-success)]">
                {formatBRL(aReceber)}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                A pagar
              </div>
              <div className="num mt-1 text-sm font-semibold text-destructive">{formatBRL(aPagar)}</div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Fim do mês
              </div>
              <div
                className={cn(
                  "num mt-1 text-sm font-semibold",
                  projetado >= 0 ? "text-foreground" : "text-destructive",
                )}
              >
                {formatBRL(projetado)}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

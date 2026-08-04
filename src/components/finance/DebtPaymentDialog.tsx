import { useEffect, useState } from "react";
import { useFinance } from "@/lib/finance/store";
import type { SnowballDebt } from "@/lib/finance/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatBRL } from "@/lib/finance/format";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { ArrowDownRight, TrendingUp } from "lucide-react";

const NONE = "__none__";

/**
 * Registrar um movimento da dívida. Diferente do modelo antigo (um clique
 * marcava a parcela fixa), aqui o valor é livre: pode pagar menos, mais, ou
 * registrar que a dívida AUMENTOU (juros, atraso, nova compra).
 * Quando há categoria escolhida, o banco cria a saída real no extrato do mês.
 */
export function DebtPaymentDialog({
  debt,
  open,
  onOpenChange,
  parcela,
  dataSugerida,
}: {
  debt: SnowballDebt | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  parcela: number;
  dataSugerida?: string;
}) {
  const { state, addDebtLedger } = useFinance();
  const categoriasPagamento = state.categorias.filter((c) => c.grupo === "pagamento");

  const [tipo, setTipo] = useState<"pagamento" | "ajuste_aumento" | "ajuste_reducao">("pagamento");
  const [valor, setValor] = useState("");
  const [data, setData] = useState("");
  const [categoriaId, setCategoriaId] = useState<string>(NONE);
  const [observacao, setObservacao] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTipo("pagamento");
    setValor(parcela > 0 ? parcela.toFixed(2) : "");
    setData(dataSugerida ?? new Date().toISOString().slice(0, 10));
    setCategoriaId(categoriasPagamento[0]?.id ?? NONE);
    setObservacao("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, parcela, dataSugerida]);

  if (!debt) return null;

  const submit = async () => {
    const v = parseFloat(valor.replace(",", "."));
    if (!v || v <= 0) {
      toast.error("Informe um valor maior que zero.");
      return;
    }
    setSaving(true);
    const ok = await addDebtLedger({
      dividaId: debt.id,
      tipo,
      valor: v,
      data,
      valorEsperado: tipo === "pagamento" && parcela > 0 ? parcela : undefined,
      observacao: observacao.trim() || undefined,
      categoriaId: tipo === "pagamento" && categoriaId !== NONE ? categoriaId : undefined,
      formaPagamento: "Pix",
    });
    setSaving(false);
    if (!ok) return;
    toast.success(
      tipo === "pagamento"
        ? categoriaId !== NONE
          ? "Pagamento registrado na dívida e no extrato do mês ❄️"
          : "Pagamento registrado na dívida ❄️"
        : tipo === "ajuste_aumento"
          ? "Aumento da dívida registrado"
          : "Redução da dívida registrada",
    );
    onOpenChange(false);
  };

  const diff = parseFloat(valor.replace(",", ".")) - parcela;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{debt.nome}</DialogTitle>
          <DialogDescription>
            Falta quitar <strong className="num">{formatBRL(debt.valorAtual)}</strong>. Registre
            quanto você realmente pagou — pode ser mais ou menos que a parcela.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { k: "pagamento", label: "Paguei", icon: ArrowDownRight },
                { k: "ajuste_aumento", label: "Aumentou", icon: TrendingUp },
                { k: "ajuste_reducao", label: "Desconto", icon: ArrowDownRight },
              ] as const
            ).map(({ k, label, icon: Icon }) => (
              <button
                key={k}
                type="button"
                onClick={() => setTipo(k)}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-md border px-2 py-2 text-xs font-medium transition-colors",
                  tipo === k
                    ? k === "ajuste_aumento"
                      ? "border-destructive/40 bg-destructive/5 text-destructive"
                      : "border-primary/40 bg-primary/5 text-primary"
                    : "border-border bg-card text-muted-foreground hover:bg-accent",
                )}
              >
                <Icon className="size-3.5" /> {label}
              </button>
            ))}
          </div>

          <div>
            <Label className="mb-1.5 block text-xs">Valor (R$)</Label>
            <Input
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              inputMode="decimal"
              autoFocus
              className="num h-12 text-right text-2xl font-semibold"
            />
            {tipo === "pagamento" && parcela > 0 && (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                Estimado: <span className="num">{formatBRL(parcela)}</span>
                {Number.isFinite(diff) && Math.abs(diff) >= 0.01 && (
                  <>
                    {" · "}
                    <span className={diff > 0 ? "text-[color:var(--color-success)]" : "text-destructive"}>
                      {diff > 0 ? "+" : "−"}
                      {formatBRL(Math.abs(diff))} {diff > 0 ? "a mais" : "a menos"}
                    </span>
                  </>
                )}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block text-xs">Data</Label>
              <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
            </div>
            {tipo === "pagamento" && (
              <div>
                <Label className="mb-1.5 block text-xs">Categoria da saída</Label>
                <Select value={categoriaId} onValueChange={setCategoriaId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Sem lançar no extrato" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Não lançar no extrato</SelectItem>
                    {categoriasPagamento.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div>
            <Label className="mb-1.5 block text-xs">Observação (opcional)</Label>
            <Input
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              placeholder={tipo === "ajuste_aumento" ? "Ex.: juros por atraso" : "Ex.: paguei metade"}
            />
          </div>

          {tipo === "pagamento" && categoriaId !== NONE && (
            <p className="rounded-md border border-primary/25 bg-primary/[0.04] p-2 text-[11px] text-muted-foreground">
              Esse valor entra como saída real no seu mês — o saldo do extrato bate com a dívida.
            </p>
          )}
        </div>

        <DialogFooter className="gap-2 sm:flex-row">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="flex-1">
            Cancelar
          </Button>
          <Button onClick={submit} disabled={saving} className="flex-1">
            {saving ? "Salvando…" : "Registrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

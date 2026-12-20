import { useEffect, useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { validarTransferencia, type ErrosTransferencia } from "@/lib/finance/transferencias";
import type { Transferencia } from "@/lib/finance/types";

/** Data inicial: hoje, se cair no mês aberto; senão o dia 1 do mês aberto. */
export function dataInicialDoMes(ano: number, mesNumero: number, hoje: Date = new Date()): string {
  const mm = String(mesNumero).padStart(2, "0");
  if (hoje.getFullYear() === ano && hoje.getMonth() + 1 === mesNumero) {
    return `${ano}-${mm}-${String(hoje.getDate()).padStart(2, "0")}`;
  }
  return `${ano}-${mm}-01`;
}

export function TransferenciaDialog({
  open,
  onOpenChange,
  ano,
  mesNumero,
  contasSugeridas,
  onSalvar,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ano: number;
  mesNumero: number;
  contasSugeridas: string[];
  onSalvar: (dados: Omit<Transferencia, "id" | "origem">) => Promise<boolean>;
}) {
  const id = useId();
  const [valorTexto, setValorTexto] = useState("");
  const [origem, setOrigem] = useState("");
  const [destino, setDestino] = useState("");
  const [data, setData] = useState(() => dataInicialDoMes(ano, mesNumero));
  const [descricao, setDescricao] = useState("");
  const [erros, setErros] = useState<ErrosTransferencia>({});
  const [salvando, setSalvando] = useState(false);

  // Cada vez que abre, começa limpo e na data do mês aberto.
  useEffect(() => {
    if (!open) return;
    setValorTexto("");
    setOrigem("");
    setDestino("");
    setDescricao("");
    setErros({});
    setSalvando(false);
    setData(dataInicialDoMes(ano, mesNumero));
  }, [open, ano, mesNumero]);

  const mm = String(mesNumero).padStart(2, "0");
  const ultimoDia = new Date(ano, mesNumero, 0).getDate();

  const salvar = async () => {
    const r = validarTransferencia({ valorTexto, contaOrigem: origem, contaDestino: destino, data, descricao });
    if (!r.ok) {
      setErros(r.erros);
      return;
    }
    setErros({});
    setSalvando(true);
    const ok = await onSalvar(r.dados);
    setSalvando(false);
    if (ok) onOpenChange(false);
  };

  const campo = "h-12 text-base";
  const msg = (e?: string, campoId?: string) =>
    e ? (
      <p id={campoId} role="alert" className="mt-1 text-sm text-destructive">
        {e}
      </p>
    ) : null;

  return (
    <Dialog open={open} onOpenChange={(o) => (salvando ? undefined : onOpenChange(o))}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Transferência entre contas</DialogTitle>
          <DialogDescription>
            Dinheiro que só mudou de uma conta sua para outra. Não conta como entrada nem como saída e não muda o saldo do mês.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label htmlFor={`${id}-valor`}>Valor</Label>
            <Input
              id={`${id}-valor`}
              className={campo}
              inputMode="decimal"
              placeholder="0,00"
              value={valorTexto}
              onChange={(e) => setValorTexto(e.target.value)}
              aria-invalid={!!erros.valor}
              aria-describedby={erros.valor ? `${id}-valor-erro` : undefined}
              autoFocus
            />
            {msg(erros.valor, `${id}-valor-erro`)}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor={`${id}-de`}>Saiu da conta</Label>
              <Input
                id={`${id}-de`}
                className={campo}
                list={`${id}-contas`}
                placeholder="Ex.: Conta digital"
                maxLength={60}
                value={origem}
                onChange={(e) => setOrigem(e.target.value)}
                aria-invalid={!!erros.contaOrigem}
                aria-describedby={erros.contaOrigem ? `${id}-de-erro` : undefined}
              />
              {msg(erros.contaOrigem, `${id}-de-erro`)}
            </div>
            <div>
              <Label htmlFor={`${id}-para`}>Foi para a conta</Label>
              <Input
                id={`${id}-para`}
                className={campo}
                list={`${id}-contas`}
                placeholder="Ex.: Conta corrente"
                maxLength={60}
                value={destino}
                onChange={(e) => setDestino(e.target.value)}
                aria-invalid={!!erros.contaDestino}
                aria-describedby={erros.contaDestino ? `${id}-para-erro` : undefined}
              />
              {msg(erros.contaDestino, `${id}-para-erro`)}
            </div>
          </div>
          <datalist id={`${id}-contas`}>
            {contasSugeridas.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>

          <div>
            <Label htmlFor={`${id}-data`}>Data</Label>
            <Input
              id={`${id}-data`}
              className={campo}
              type="date"
              min={`${ano}-${mm}-01`}
              max={`${ano}-${mm}-${String(ultimoDia).padStart(2, "0")}`}
              value={data}
              onChange={(e) => setData(e.target.value)}
              aria-invalid={!!erros.data}
              aria-describedby={erros.data ? `${id}-data-erro` : undefined}
            />
            {msg(erros.data, `${id}-data-erro`)}
          </div>

          <div>
            <Label htmlFor={`${id}-desc`}>Descrição (opcional)</Label>
            <Input
              id={`${id}-desc`}
              className={campo}
              maxLength={160}
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              aria-invalid={!!erros.descricao}
            />
            {msg(erros.descricao)}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="outline" className="h-12 text-base" onClick={() => onOpenChange(false)} disabled={salvando}>
            Cancelar
          </Button>
          <Button type="button" className="h-12 text-base font-semibold" onClick={salvar} disabled={salvando} aria-busy={salvando}>
            {salvando ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" /> Salvando...
              </>
            ) : (
              "Salvar transferência"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

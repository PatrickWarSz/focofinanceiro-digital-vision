import { useEffect, useState } from "react";
import { useFinance } from "@/lib/finance/store";
import type { MonthKey, Transaction } from "@/lib/finance/types";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetFooter,
} from "@/components/ui/sheet";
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
import { toast } from "sonner";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";

const PAYMENT_FALLBACK = ["Pix", "Dinheiro", "Boleto", "Débito"];

type EditPayload = (Transaction & { id: string }) | null;

interface Props {
  mes: MonthKey;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing?: EditPayload;
}

export function TransactionSheet({ mes, open, onOpenChange, editing }: Props) {
  const { state, addTransaction, updateTransaction } = useFinance();
  const today = new Date().toISOString().slice(0, 10);

  const [tipo, setTipo] = useState<"entrada" | "saida">("saida");
  const [data, setData] = useState(today);
  const [categoriaId, setCategoriaId] = useState("");
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [pgto, setPgto] = useState("pg:Pix");
  const [parcelas, setParcelas] = useState(1);
  const [proxMes, setProxMes] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTipo(editing.tipo);
      setData(editing.data);
      setCategoriaId(editing.categoriaId);
      setDescricao(editing.descricao);
      setValor(String(editing.valor));
      setPgto(editing.cardId ? `card:${editing.cardId}` : `pg:${editing.formaPagamento}`);
      setParcelas(editing.parcelas ?? 1);
      setProxMes(!!editing.proxMes);
    } else {
      setTipo("saida");
      setData(today);
      setCategoriaId("");
      setDescricao("");
      setValor("");
      setPgto("pg:Pix");
      setParcelas(1);
      setProxMes(false);
    }
  }, [open, editing, today]);

  const cats = state.categorias.filter((c) =>
    tipo === "entrada"
      ? c.grupo === "entrada"
      : c.grupo === "essencial" || c.grupo === "nao_essencial",
  );
  const pgs = state.categorias.filter((c) => c.grupo === "pagamento").map((c) => c.nome);
  const methods = pgs.length ? pgs : PAYMENT_FALLBACK;

  function submit() {
    const v = parseFloat(valor.replace(",", "."));
    if (!categoriaId) return toast.error("Selecione uma categoria");
    if (!v || v <= 0) return toast.error("Informe um valor válido");

    let cardId: string | undefined;
    let formaPagamento = "Pix";
    if (pgto.startsWith("card:")) {
      cardId = pgto.slice(5);
      formaPagamento = state.cartoes.find((c) => c.id === cardId)?.nome ?? "Cartão";
    } else {
      formaPagamento = pgto.slice(3);
    }

    const payload = {
      data,
      tipo,
      categoriaId,
      descricao: descricao.trim(),
      valor: v,
      formaPagamento,
      cardId,
      parcelas,
      proxMes,
    };

    if (editing) {
      updateTransaction(mes, editing.id, payload);
      toast.success("Movimentação atualizada");
    } else {
      addTransaction(mes, payload);
      toast.success("Movimentação lançada");
    }
    onOpenChange(false);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{editing ? "Editar movimentação" : "Nova movimentação"}</SheetTitle>
          <SheetDescription>
            Preencha os dados. O total de cada bloco é recalculado automaticamente.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-5">
          {/* Tipo — toggle visual */}
          <div>
            <Label className="mb-2 block text-xs">Tipo</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => { setTipo("saida"); setCategoriaId(""); }}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-md border px-3 py-2.5 text-sm font-medium transition-colors",
                  tipo === "saida"
                    ? "border-destructive/40 bg-destructive/5 text-destructive"
                    : "border-border bg-card text-muted-foreground hover:bg-accent",
                )}
              >
                <ArrowDownRight className="size-4" /> Saída
              </button>
              <button
                type="button"
                onClick={() => { setTipo("entrada"); setCategoriaId(""); }}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-md border px-3 py-2.5 text-sm font-medium transition-colors",
                  tipo === "entrada"
                    ? "border-[color:var(--color-success)]/40 bg-[color:var(--color-success)]/10 text-[color:var(--color-success)]"
                    : "border-border bg-card text-muted-foreground hover:bg-accent",
                )}
              >
                <ArrowUpRight className="size-4" /> Entrada
              </button>
            </div>
          </div>

          {/* Valor (destaque) */}
          <div>
            <Label className="mb-1.5 block text-xs">Valor (R$)</Label>
            <Input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              placeholder="0,00"
              autoFocus
              className="num h-12 text-right text-2xl font-semibold"
            />
          </div>

          {/* Categoria */}
          <div>
            <Label className="mb-1.5 block text-xs">Categoria</Label>
            <Select value={categoriaId} onValueChange={setCategoriaId}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione…" />
              </SelectTrigger>
              <SelectContent>
                {cats.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-muted-foreground">
                    Nenhuma categoria. Cadastre em Configurações.
                  </div>
                ) : (
                  cats.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>

          {/* Descrição */}
          <div>
            <Label className="mb-1.5 block text-xs">Descrição (opcional)</Label>
            <Input
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="Ex.: Mercado da semana"
            />
          </div>

          {/* Forma de pagamento */}
          <div>
            <Label className="mb-1.5 block text-xs">Forma de pagamento</Label>
            <Select value={pgto} onValueChange={setPgto}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {methods.map((p) => (
                  <SelectItem key={p} value={`pg:${p}`}>{p}</SelectItem>
                ))}
                {state.cartoes.map((c) => (
                  <SelectItem key={c.id} value={`card:${c.id}`}>Cartão · {c.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Linha extra: data + parcelas */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block text-xs">Data</Label>
              <Input
                type="date"
                value={data}
                onChange={(e) => setData(e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Parcelas</Label>
              <Input
                type="number"
                min={1}
                value={parcelas}
                onChange={(e) => setParcelas(parseInt(e.target.value) || 1)}
              />
            </div>
          </div>

          {/* Só no próximo mês */}
          <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-surface p-3">
            <input
              type="checkbox"
              checked={proxMes}
              onChange={(e) => setProxMes(e.target.checked)}
              className="mt-0.5 size-4 accent-[color:var(--color-primary)]"
            />
            <div className="text-sm">
              <div className="font-medium">Só será pago no próximo mês</div>
              <div className="text-xs text-muted-foreground">
                Útil para compras de cartão que caem na próxima fatura.
              </div>
            </div>
          </label>
        </div>

        <SheetFooter className="mt-6 gap-2 sm:flex-row">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="flex-1">
            Cancelar
          </Button>
          <Button onClick={submit} className="flex-1">
            {editing ? "Salvar" : "Lançar"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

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
import { ArrowDownRight, ArrowUpRight, Target, Snowflake } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatBRL } from "@/lib/finance/format";
import { dateForPeriod } from "@/lib/finance/year";
import { periodoKey } from "@/lib/finance/monthMap";

const PAYMENT_FALLBACK = ["Pix", "Dinheiro", "Boleto", "Débito"];
const NONE = "__none__";

type EditPayload = (Transaction & { id: string }) | null;

interface Props {
  mes: MonthKey;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing?: EditPayload;
}

export function TransactionSheet({ mes, open, onOpenChange, editing }: Props) {
  const { state, addTransaction, updateTransaction } = useFinance();
  const today = dateForPeriod(state.ano, mes);

  const [tipo, setTipo] = useState<"entrada" | "saida">("saida");
  const [data, setData] = useState(today);
  const [categoriaId, setCategoriaId] = useState("");
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [pgto, setPgto] = useState("pg:Pix");
  const [parcelas, setParcelas] = useState(1);
  const [proxMes, setProxMes] = useState(false);
  const [goalId, setGoalId] = useState<string>(NONE);
  const [snowballDebtId, setSnowballDebtId] = useState<string>(NONE);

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
      setGoalId(editing.goalId ?? NONE);
      setSnowballDebtId(editing.snowballDebtId ?? NONE);
    } else {
      setTipo("saida");
      setData(today);
      setCategoriaId("");
      setDescricao("");
      setValor("");
      setPgto("pg:Pix");
      setParcelas(1);
      setProxMes(false);
      setGoalId(NONE);
      setSnowballDebtId(NONE);
    }
  }, [open, editing, today]);

  const cats = state.categorias.filter((c) =>
    tipo === "entrada"
      ? c.grupo === "entrada"
      : c.grupo === "essencial" || c.grupo === "nao_essencial" || c.grupo === "contribuicao" || c.grupo === "pagamento",
  );
  const pgs = state.categorias.filter((c) => c.grupo === "pagamento").map((c) => c.nome);
  const methods = pgs.length ? pgs : PAYMENT_FALLBACK;

  const catSelecionada = state.categorias.find((c) => c.id === categoriaId);
  const isAporte = tipo === "saida" && catSelecionada?.grupo === "contribuicao";
  const isPagamentoDivida = tipo === "saida" && catSelecionada?.grupo === "pagamento";
  const metasAtivas = state.metas.filter((m) => m.guardado < m.alvo);
  const dividasAtivas = state.snowball.filter((d) => d.valorAtual > 0);

  function submit() {
    const v = parseFloat(valor.replace(",", "."));
    if (!categoriaId) return toast.error("Selecione uma categoria");
    if (!v || v <= 0) return toast.error("Informe um valor válido");
    if (data.slice(0, 7) !== periodoKey(state.ano, mes)) {
      return toast.error("Escolha uma data do mês e ano abertos, ou abra o período desejado.");
    }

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
      goalId: isAporte && goalId !== NONE ? goalId : undefined,
      snowballDebtId: isPagamentoDivida && snowballDebtId !== NONE ? snowballDebtId : undefined,
    };

    if (editing) {
      updateTransaction(mes, editing.id, payload);
      toast.success("Movimentação atualizada");
    } else {
      addTransaction(mes, payload);
      if (payload.goalId) toast.success("Aporte lançado e somado à meta 🎯");
      else if (payload.snowballDebtId) toast.success("Pagamento registrado na dívida ❄️");
      else toast.success("Movimentação lançada");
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
          <div>
            <Label className="mb-2 block text-xs">Tipo</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => { setTipo("saida"); setCategoriaId(""); setGoalId(NONE); setSnowballDebtId(NONE); }}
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
                onClick={() => { setTipo("entrada"); setCategoriaId(""); setGoalId(NONE); setSnowballDebtId(NONE); }}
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
                    <SelectItem key={c.id} value={c.id}>
                      {c.nome}
                      {c.grupo === "contribuicao" && " · aporte"}
                      {c.grupo === "pagamento" && " · pagamento"}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
            {tipo === "saida" && (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                💡 Categorias de <strong>aporte</strong> permitem vincular a uma meta.{" "}
                <strong>Pagamento</strong> permite abater uma dívida da Bola de Neve.
              </p>
            )}
          </div>

          {/* Meta destino — só pra aportes */}
          {isAporte && (
            <div className="rounded-md border border-primary/30 bg-primary/[0.04] p-3">
              <Label className="mb-1.5 flex items-center gap-1.5 text-xs">
                <Target className="size-3.5 text-primary" /> Meta destino (opcional)
              </Label>
              <Select value={goalId} onValueChange={setGoalId}>
                <SelectTrigger>
                  <SelectValue placeholder="Nenhuma meta específica" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Nenhuma meta específica</SelectItem>
                  {metasAtivas.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.nome} — {formatBRL(m.guardado)} / {formatBRL(m.alvo)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                Ao salvar, o valor é somado ao <strong>guardado</strong> da meta escolhida.
              </p>
            </div>
          )}

          {/* Dívida destino — só pra pagamentos */}
          {isPagamentoDivida && dividasAtivas.length > 0 && (
            <div className="rounded-md border border-primary/30 bg-primary/[0.04] p-3">
              <Label className="mb-1.5 flex items-center gap-1.5 text-xs">
                <Snowflake className="size-3.5 text-primary" /> Dívida (Bola de Neve) — opcional
              </Label>
              <Select value={snowballDebtId} onValueChange={setSnowballDebtId}>
                <SelectTrigger>
                  <SelectValue placeholder="Não vincular a uma dívida" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Não vincular</SelectItem>
                  {dividasAtivas.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.nome} — falta {formatBRL(d.valorAtual)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                Abate automaticamente o saldo da dívida escolhida.
              </p>
            </div>
          )}

          <div>
            <Label className="mb-1.5 block text-xs">Descrição (opcional)</Label>
            <Input
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="Ex.: Mercado da semana"
            />
          </div>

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

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block text-xs">Data</Label>
              <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
            </div>
                      <div>
              <Label className="mb-1.5 block text-xs">Parcelas</Label>
              <Input type="number" min={1} value={parcelas} onChange={(e) => setParcelas(parseInt(e.target.value) || 1)} />
            </div>
          </div>

          {parcelas > 1 && (
            <div className="rounded-md border border-border bg-muted/40 p-2.5 text-[11px] text-muted-foreground">
              <span className="font-semibold text-foreground">
                {parcelas}x de ~{formatBRL((parseFloat(valor.replace(",", ".")) || 0) / parcelas)}
              </span>
              <p className="mt-0.5">
                A 1ª parcela cai no mês selecionado. As próximas {parcelas - 1} parcelas serão criadas automaticamente nos meses seguintes como previstas.
              </p>
            </div>
          )}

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

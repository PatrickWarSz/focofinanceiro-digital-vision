import { createFileRoute, notFound, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader, Section } from "@/components/ui-extra/Section";
import { Stat } from "@/components/ui-extra/Stat";
import { useFinance, monthSummary, cardInvoiceAtual } from "@/lib/finance/store";
import { MONTHS, type MonthKey, type Transaction } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { formatBRL } from "@/lib/finance/format";
import { Plus, Trash2, Pencil, ArrowDownCircle, ArrowUpCircle, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";

const MONTH_KEYS: MonthKey[] = MONTHS.map((m) => m.key);

export const Route = createFileRoute("/mes/$mes")({
  parseParams: ({ mes }) => {
    const key = mes.toUpperCase() as MonthKey;
    if (!MONTH_KEYS.includes(key)) throw notFound();
    return { mes: key };
  },
  head: ({ params }) => {
    const label = MONTHS.find((m) => m.key === params.mes)?.label ?? "Mês";
    return {
      meta: [
        { title: `${label} · FocoFinanceiro` },
        { name: "description", content: `Controle financeiro de ${label}.` },
      ],
    };
  },
  component: MonthPage,
});

function CategoryTable({
  mes,
  grupo,
  title,
}: {
  mes: MonthKey;
  grupo: "entradas" | "essenciais" | "naoEssenciais";
  title: string;
}) {
  const { state, setEstimado } = useFinance();
  const md = state.meses[mes];
  const summary = monthSummary(state, mes);

  const catGroup = grupo === "entradas" ? "entrada" : grupo === "essenciais" ? "essencial" : "nao_essencial";
  const categorias = state.categorias.filter((c) => c.grupo === catGroup);

  if (categorias.length === 0) {
    return (
      <Section title={title}>
        <p className="text-sm text-muted-foreground">
          Cadastre categorias em{" "}
          <Link to="/configuracoes" className="text-primary hover:underline">
            Configurações
          </Link>
          .
        </p>
      </Section>
    );
  }

  const rows = categorias.map((cat) => {
    const est = md[grupo].find((r) => r.categoriaId === cat.id)?.estimado ?? 0;
    const real = summary.realPorCategoria(cat.id);
    return { cat, est, real, diff: grupo === "entradas" ? real - est : est - real };
  });

  const totalEst = rows.reduce((a, b) => a + b.est, 0);
  const totalReal = rows.reduce((a, b) => a + b.real, 0);

  return (
    <Section title={title}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              <th className="pb-2 pr-3 font-medium">Categoria</th>
              <th className="pb-2 pr-3 text-right font-medium">Estimado</th>
              <th className="pb-2 pr-3 text-right font-medium">Real</th>
              <th className="pb-2 text-right font-medium">
                {grupo === "entradas" ? "Diferença" : "Falta"}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map(({ cat, est, real, diff }) => (
              <tr key={cat.id}>
                <td className="py-2 pr-3 text-foreground">{cat.nome}</td>
                <td className="py-1 pr-3 text-right">
                  <Input
                    type="number"
                    step="0.01"
                    value={est || ""}
                    onChange={(e) =>
                      setEstimado(mes, grupo, cat.id, parseFloat(e.target.value) || 0)
                    }
                    className="num h-8 w-28 text-right text-xs"
                    placeholder="0,00"
                  />
                </td>
                <td className="num py-2 pr-3 text-right text-muted-foreground">
                  {formatBRL(real)}
                </td>
                <td
                  className={
                    "num py-2 text-right font-medium " +
                    (diff < 0 ? "text-destructive" : diff > 0 ? "text-[color:var(--color-success)]" : "text-muted-foreground")
                  }
                >
                  {formatBRL(diff)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border">
              <td className="pt-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Total
              </td>
              <td className="num pt-2 pr-3 text-right font-semibold">{formatBRL(totalEst)}</td>
              <td className="num pt-2 pr-3 text-right font-semibold">{formatBRL(totalReal)}</td>
              <td className="num pt-2 text-right font-semibold">
                {formatBRL(grupo === "entradas" ? totalReal - totalEst : totalEst - totalReal)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Section>
  );
}

function CardsPanel({ mes }: { mes: MonthKey }) {
  const { state, setInvoicePago } = useFinance();
  if (state.cartoes.length === 0) {
    return (
      <Section title="Cartões — fatura do mês">
        <p className="text-sm text-muted-foreground">
          Cadastre cartões em{" "}
          <Link to="/configuracoes" className="text-primary hover:underline">
            Configurações
          </Link>
          .
        </p>
      </Section>
    );
  }
  return (
    <Section
      title="Cartões — fatura do mês"
      description="Inicial + compras deste mês formam o valor atual da fatura."
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              <th className="pb-2 pr-3 font-medium">Cartão</th>
              <th className="pb-2 pr-3 text-right font-medium">Inicial</th>
              <th className="pb-2 pr-3 text-right font-medium">Compras</th>
              <th className="pb-2 pr-3 text-right font-medium">Fatura atual</th>
              <th className="pb-2 text-right font-medium">Valor pago</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {state.cartoes.map((card) => {
              const { inicial, novasCompras, total } = cardInvoiceAtual(state, mes, card.id);
              const pago = state.meses[mes].invoices.find((i) => i.cardId === card.id)?.valorPago ?? 0;
              return (
                <tr key={card.id}>
                  <td className="py-2 pr-3 text-foreground">{card.nome}</td>
                  <td className="num py-2 pr-3 text-right text-muted-foreground">
                    {formatBRL(inicial)}
                  </td>
                  <td className="num py-2 pr-3 text-right text-muted-foreground">
                    {formatBRL(novasCompras)}
                  </td>
                  <td className="num py-2 pr-3 text-right font-medium text-foreground">
                    {formatBRL(total)}
                  </td>
                  <td className="py-1 text-right">
                    <Input
                      type="number"
                      step="0.01"
                      value={pago || ""}
                      onChange={(e) =>
                        setInvoicePago(mes, card.id, parseFloat(e.target.value) || 0)
                      }
                      className="num h-8 w-32 text-right text-xs"
                      placeholder="0,00"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function DebtsPanel({ mes }: { mes: MonthKey }) {
  const { state, addDebt, updateDebt, removeDebt } = useFinance();
  const md = state.meses[mes];

  return (
    <Section
      title="Dívidas para pagar este mês"
      action={
        <Button
          size="sm"
          variant="outline"
          onClick={() => addDebt(mes, { nome: "", estimado: 0, valorPago: 0 })}
        >
          <Plus className="size-3.5" /> Adicionar
        </Button>
      }
    >
      {md.debts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sem dívidas registradas.</p>
      ) : (
        <ul className="space-y-2">
          {md.debts.map((d) => (
            <li
              key={d.id}
              className="grid grid-cols-12 items-center gap-2 rounded-md border border-border bg-card p-2"
            >
              <Input
                className="col-span-12 h-8 sm:col-span-5"
                placeholder="Nome"
                value={d.nome}
                onChange={(e) => updateDebt(mes, d.id, { nome: e.target.value })}
              />
              <Input
                type="date"
                className="col-span-6 h-8 sm:col-span-3"
                value={d.data ?? ""}
                onChange={(e) => updateDebt(mes, d.id, { data: e.target.value })}
              />
              <Input
                type="number"
                step="0.01"
                placeholder="Estimado"
                className="num col-span-3 h-8 text-right sm:col-span-2"
                value={d.estimado || ""}
                onChange={(e) =>
                  updateDebt(mes, d.id, { estimado: parseFloat(e.target.value) || 0 })
                }
              />
              <Input
                type="number"
                step="0.01"
                placeholder="Pago"
                className="num col-span-3 h-8 text-right sm:col-span-1"
                value={d.valorPago || ""}
                onChange={(e) =>
                  updateDebt(mes, d.id, { valorPago: parseFloat(e.target.value) || 0 })
                }
              />
              <button
                onClick={() => removeDebt(mes, d.id)}
                className="col-span-12 mx-auto rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:col-span-1"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function ContributionsPanel({ mes }: { mes: MonthKey }) {
  const { state, addContribution, updateContribution, removeContribution } = useFinance();
  const md = state.meses[mes];
  const contribCats = state.categorias.filter((c) => c.grupo === "contribuicao");

  return (
    <Section
      title="Caixinha da contribuição"
      action={
        <Button
          size="sm"
          variant="outline"
          disabled={contribCats.length === 0}
          onClick={() =>
            addContribution(mes, {
              categoriaId: contribCats[0]?.id ?? "",
              nome: "",
              estimado: 0,
              valorPosto: 0,
            })
          }
        >
          <Plus className="size-3.5" /> Adicionar
        </Button>
      }
    >
      {contribCats.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Cadastre categorias de contribuição em Configurações.
        </p>
      ) : md.contributions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sem contribuições neste mês.</p>
      ) : (
        <ul className="space-y-2">
          {md.contributions.map((c) => (
            <li
              key={c.id}
              className="grid grid-cols-12 items-center gap-2 rounded-md border border-border bg-card p-2"
            >
              <Select
                value={c.categoriaId}
                onValueChange={(v) => updateContribution(mes, c.id, { categoriaId: v })}
              >
                <SelectTrigger className="col-span-12 h-8 sm:col-span-4">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {contribCats.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                className="col-span-12 h-8 sm:col-span-4"
                placeholder="Descrição"
                value={c.nome}
                onChange={(e) => updateContribution(mes, c.id, { nome: e.target.value })}
              />
              <Input
                type="number"
                step="0.01"
                placeholder="Estimado"
                className="num col-span-6 h-8 text-right sm:col-span-1.5"
                value={c.estimado || ""}
                onChange={(e) =>
                  updateContribution(mes, c.id, { estimado: parseFloat(e.target.value) || 0 })
                }
              />
              <Input
                type="number"
                step="0.01"
                placeholder="Posto"
                className="num col-span-5 h-8 text-right sm:col-span-1.5"
                value={c.valorPosto || ""}
                onChange={(e) =>
                  updateContribution(mes, c.id, { valorPosto: parseFloat(e.target.value) || 0 })
                }
              />
              <button
                onClick={() => removeContribution(mes, c.id)}
                className="col-span-1 rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

const PAYMENT_FALLBACK = ["Pix", "Dinheiro", "Boleto", "Débito"];

function TransactionDialog({
  mes,
  initial,
  trigger,
  onClose,
}: {
  mes: MonthKey;
  initial?: Transaction;
  trigger: React.ReactNode;
  onClose?: () => void;
}) {
  const { state, addTransaction, updateTransaction } = useFinance();
  const [open, setOpen] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState<Omit<Transaction, "id">>(
    initial ?? {
      data: today,
      tipo: "saida",
      categoriaId: "",
      descricao: "",
      valor: 0,
      formaPagamento: "Pix",
      cardId: undefined,
      parcelas: 1,
      proxMes: false,
    },
  );

  const isEdit = !!initial;
  const availableCats = state.categorias.filter((c) => {
    if (form.tipo === "entrada") return c.grupo === "entrada";
    return c.grupo === "essencial" || c.grupo === "nao_essencial";
  });

  const paymentMethodsFromCats = state.categorias
    .filter((c) => c.grupo === "pagamento")
    .map((c) => c.nome);
  const paymentMethods =
    paymentMethodsFromCats.length > 0 ? paymentMethodsFromCats : PAYMENT_FALLBACK;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) onClose?.();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar movimentação" : "Nova movimentação"}</DialogTitle>
          <DialogDescription>
            Registre uma entrada ou uma saída neste mês.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.categoriaId) {
              toast.error("Selecione uma categoria");
              return;
            }
            if (!form.valor) {
              toast.error("Informe o valor");
              return;
            }
            if (isEdit) {
              updateTransaction(mes, initial!.id, form);
              toast.success("Atualizado");
            } else {
              addTransaction(mes, form);
              toast.success("Lançado");
            }
            setOpen(false);
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1 block text-xs">Tipo</Label>
              <Select
                value={form.tipo}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, tipo: v as "entrada" | "saida", categoriaId: "" }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="entrada">Entrada</SelectItem>
                  <SelectItem value="saida">Saída</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1 block text-xs">Data</Label>
              <Input
                type="date"
                value={form.data}
                onChange={(e) => setForm((f) => ({ ...f, data: e.target.value }))}
              />
            </div>
          </div>

          <div>
            <Label className="mb-1 block text-xs">Categoria</Label>
            <Select
              value={form.categoriaId}
              onValueChange={(v) => setForm((f) => ({ ...f, categoriaId: v }))}
            >
              <SelectTrigger>
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {availableCats.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="mb-1 block text-xs">Descrição</Label>
            <Input
              value={form.descricao}
              onChange={(e) => setForm((f) => ({ ...f, descricao: e.target.value }))}
              placeholder="Opcional"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1 block text-xs">Valor (R$)</Label>
              <Input
                type="number"
                step="0.01"
                value={form.valor || ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, valor: parseFloat(e.target.value) || 0 }))
                }
                className="num text-right"
              />
            </div>
            <div>
              <Label className="mb-1 block text-xs">Forma de pagamento</Label>
              <Select
                value={form.cardId ? `card:${form.cardId}` : `pg:${form.formaPagamento}`}
                onValueChange={(v) => {
                  if (v.startsWith("card:")) {
                    const id = v.slice(5);
                    const card = state.cartoes.find((c) => c.id === id);
                    setForm((f) => ({ ...f, cardId: id, formaPagamento: card?.nome ?? "Cartão" }));
                  } else {
                    setForm((f) => ({ ...f, cardId: undefined, formaPagamento: v.slice(3) }));
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {paymentMethods.map((p) => (
                    <SelectItem key={p} value={`pg:${p}`}>
                      {p}
                    </SelectItem>
                  ))}
                  {state.cartoes.map((c) => (
                    <SelectItem key={c.id} value={`card:${c.id}`}>
                      Cartão · {c.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {form.tipo === "saida" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="mb-1 block text-xs">Nº parcelas</Label>
                <Input
                  type="number"
                  min="1"
                  value={form.parcelas || 1}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, parcelas: parseInt(e.target.value) || 1 }))
                  }
                />
              </div>
              <div className="flex items-end pb-1.5">
                <label className="inline-flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={!!form.proxMes}
                    onChange={(e) => setForm((f) => ({ ...f, proxMes: e.target.checked }))}
                    className="size-4 rounded border-input accent-[color:var(--color-primary)]"
                  />
                  Pagar no próximo mês
                </label>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">{isEdit ? "Salvar" : "Lançar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TransactionsPanel({ mes }: { mes: MonthKey }) {
  const { state, removeTransaction } = useFinance();
  const md = state.meses[mes];
  const catName = (id: string) => state.categorias.find((c) => c.id === id)?.nome ?? "—";

  const sorted = useMemo(
    () => [...md.transactions].sort((a, b) => b.data.localeCompare(a.data)),
    [md.transactions],
  );

  return (
    <Section
      title={`Movimentações do mês (${md.transactions.length})`}
      description="Cada lançamento alimenta automaticamente os totais reais por categoria."
      action={
        <TransactionDialog
          mes={mes}
          trigger={
            <Button size="sm" className="gap-1.5">
              <Plus className="size-4" /> Nova
            </Button>
          }
        />
      }
    >
      {sorted.length === 0 ? (
        <div className="rounded-md border border-dashed border-border bg-surface p-8 text-center text-sm text-muted-foreground">
          Nenhuma movimentação. Clique em <span className="font-medium">Nova</span> para começar.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                <th className="pb-2 pr-3 font-medium">Data</th>
                <th className="pb-2 pr-3 font-medium">Tipo</th>
                <th className="pb-2 pr-3 font-medium">Categoria</th>
                <th className="pb-2 pr-3 font-medium">Descrição</th>
                <th className="pb-2 pr-3 font-medium">Pgto</th>
                <th className="pb-2 pr-3 text-right font-medium">Valor</th>
                <th className="pb-2 font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sorted.map((t) => (
                <tr key={t.id} className="hover:bg-surface">
                  <td className="num py-2 pr-3 text-xs text-muted-foreground">
                    {new Date(t.data).toLocaleDateString("pt-BR")}
                  </td>
                  <td className="py-2 pr-3">
                    {t.tipo === "entrada" ? (
                      <span className="inline-flex items-center gap-1 text-[color:var(--color-success)]">
                        <ArrowUpCircle className="size-3.5" /> Entrada
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <ArrowDownCircle className="size-3.5" /> Saída
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3">{catName(t.categoriaId)}</td>
                  <td className="py-2 pr-3 text-muted-foreground">{t.descricao || "—"}</td>
                  <td className="py-2 pr-3 text-xs">
                    <span className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      {t.cardId
                        ? `Cartão · ${state.cartoes.find((c) => c.id === t.cardId)?.nome ?? ""}`
                        : t.formaPagamento}
                    </span>
                    {t.proxMes && (
                      <span className="ml-1 rounded-sm border border-warning/40 bg-warning/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[color:var(--color-warning)]">
                        próx mês
                      </span>
                    )}
                  </td>
                  <td
                    className={
                      "num py-2 pr-3 text-right font-medium " +
                      (t.tipo === "entrada"
                        ? "text-[color:var(--color-success)]"
                        : "text-foreground")
                    }
                  >
                    {t.tipo === "entrada" ? "+" : "−"}
                    {formatBRL(t.valor)}
                  </td>
                  <td className="py-2 text-right">
                    <div className="flex justify-end gap-1">
                      <TransactionDialog
                        mes={mes}
                        initial={t}
                        trigger={
                          <button className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground">
                            <Pencil className="size-4" />
                          </button>
                        }
                      />
                      <button
                        onClick={() => {
                          removeTransaction(mes, t.id);
                          toast.success("Removido");
                        }}
                        className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function MonthPage() {
  const { mes } = Route.useParams();
  const { state } = useFinance();
  const s = monthSummary(state, mes);
  const label = MONTHS.find((m) => m.key === mes)?.label ?? mes;

  const idx = MONTH_KEYS.indexOf(mes);
  const prev = MONTH_KEYS[(idx + 11) % 12];
  const next = MONTH_KEYS[(idx + 1) % 12];

  return (
    <AppShell>
      <PageHeader
        eyebrow={`Mês · ${state.ano}`}
        title={label}
        description="Estimado vs real, cartões, dívidas e contribuições. Tudo calculado a partir das movimentações."
        action={
          <div className="flex gap-1.5">
            <Link
              to="/mes/$mes"
              params={{ mes: prev }}
              className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2.5 py-2 text-xs font-medium hover:bg-accent"
            >
              <ChevronLeft className="size-3.5" />
              {MONTHS.find((m) => m.key === prev)?.short}
            </Link>
            <Link
              to="/mes/$mes"
              params={{ mes: next }}
              className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2.5 py-2 text-xs font-medium hover:bg-accent"
            >
              {MONTHS.find((m) => m.key === next)?.short}
              <ChevronRight className="size-3.5" />
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label="Entrada"
          value={s.entradaReal}
          hint={`Estimado ${formatBRL(s.entradaEstimada)}`}
          tone="primary"
        />
        <Stat
          label="Saída"
          value={s.saidaRealTotal}
          hint={`Estimado ${formatBRL(s.saidaEstimadaTotal)}`}
        />
        <Stat
          label="Saldo"
          value={s.saldoReal}
          hint={`Estimado ${formatBRL(s.saldoEstimado)}`}
          tone={s.saldoReal >= 0 ? "positive" : "negative"}
        />
        <Stat
          label="Dívidas pagas"
          value={s.dividasPagas}
          hint={`Estimado ${formatBRL(s.dividasEstimado)}`}
        />
      </div>

      <div className="mt-6">
        <TransactionsPanel mes={mes} />
      </div>

      <div className="mt-6">
        <Tabs defaultValue="entradas">
          <TabsList>
            <TabsTrigger value="entradas">Entradas</TabsTrigger>
            <TabsTrigger value="essenciais">Essenciais</TabsTrigger>
            <TabsTrigger value="nao_essenciais">Não essenciais</TabsTrigger>
            <TabsTrigger value="cartoes">Cartões</TabsTrigger>
            <TabsTrigger value="dividas">Dívidas</TabsTrigger>
            <TabsTrigger value="contribuicoes">Contribuições</TabsTrigger>
          </TabsList>
          <TabsContent value="entradas" className="mt-4">
            <CategoryTable mes={mes} grupo="entradas" title="Entradas" />
          </TabsContent>
          <TabsContent value="essenciais" className="mt-4">
            <CategoryTable mes={mes} grupo="essenciais" title="Gastos essenciais" />
          </TabsContent>
          <TabsContent value="nao_essenciais" className="mt-4">
            <CategoryTable mes={mes} grupo="naoEssenciais" title="Gastos não essenciais" />
          </TabsContent>
          <TabsContent value="cartoes" className="mt-4">
            <CardsPanel mes={mes} />
          </TabsContent>
          <TabsContent value="dividas" className="mt-4">
            <DebtsPanel mes={mes} />
          </TabsContent>
          <TabsContent value="contribuicoes" className="mt-4">
            <ContributionsPanel mes={mes} />
          </TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}

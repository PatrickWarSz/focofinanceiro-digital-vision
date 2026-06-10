import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader, Section } from "@/components/ui-extra/Section";
import { useFinance } from "@/lib/finance/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatBRL } from "@/lib/finance/format";
import { Plus, Trash2, Repeat, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { toast } from "sonner";
import { CategoryDot } from "@/components/finance/ColorPicker";

export const Route = createFileRoute("/recorrencias")({
  head: () => ({
    meta: [
      { title: "Recorrências · FocoFinanceiro" },
      { name: "description", content: "Configure lançamentos que se repetem todo mês." },
    ],
  }),
  component: RecPage,
});

function RecPage() {
  const { state, addRecurrence, updateRecurrence, removeRecurrence } = useFinance();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({
    tipo: "saida" as "entrada" | "saida",
    categoriaId: "",
    descricao: "",
    valor: 0,
    diaDoMes: 5,
    formaPagamento: "Pix",
    cardId: "",
  });

  const catsAvailable = state.categorias.filter((c) =>
    draft.tipo === "entrada" ? c.grupo === "entrada" : ["essencial", "nao_essencial"].includes(c.grupo),
  );

  const formasFixas = ["Pix", "Dinheiro", "Boleto", "Débito"];

  return (
    <AppShell>
      <PageHeader
        eyebrow="Automação"
        title="Recorrências"
        description="Cadastre uma vez e aplique todo mês com um clique. Aluguel, salário, internet, streaming…"
        action={
          <Button onClick={() => setOpen(true)} className="gap-1.5" disabled={state.categorias.length === 0}>
            <Plus className="size-4" /> Nova recorrência
          </Button>
        }
      />

      {open && (
        <Section title="Nova recorrência" className="mb-6">
          <form
            className="grid gap-3 md:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.descricao.trim()) return toast.error("Descrição obrigatória");
              if (!draft.categoriaId) return toast.error("Escolha uma categoria");
              if (!draft.valor) return toast.error("Defina o valor");
              addRecurrence({
                ativo: true,
                tipo: draft.tipo,
                categoriaId: draft.categoriaId,
                descricao: draft.descricao.trim(),
                valor: draft.valor,
                diaDoMes: draft.diaDoMes,
                formaPagamento: draft.cardId
                  ? state.cartoes.find((c) => c.id === draft.cardId)?.nome || "Cartão"
                  : draft.formaPagamento,
                cardId: draft.cardId || undefined,
              });
              setDraft({ tipo: "saida", categoriaId: "", descricao: "", valor: 0, diaDoMes: 5, formaPagamento: "Pix", cardId: "" });
              setOpen(false);
              toast.success("Recorrência criada");
            }}
          >
            <div>
              <Label className="mb-1.5 block text-xs">Tipo</Label>
              <div className="grid grid-cols-2 gap-1.5 rounded-md border border-input bg-background p-1">
                {(["entrada", "saida"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDraft({ ...draft, tipo: t, categoriaId: "" })}
                    className={
                      "flex items-center justify-center gap-1.5 rounded-sm py-1.5 text-sm font-medium transition-colors " +
                      (draft.tipo === t
                        ? t === "entrada"
                          ? "bg-[color:var(--color-success)]/15 text-[color:var(--color-success)]"
                          : "bg-destructive/15 text-destructive"
                        : "text-muted-foreground hover:bg-accent")
                    }
                  >
                    {t === "entrada" ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />}
                    {t === "entrada" ? "Entrada" : "Saída"}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Dia do mês (1-28)</Label>
              <Input
                type="number"
                min={1}
                max={28}
                value={draft.diaDoMes}
                onChange={(e) => setDraft({ ...draft, diaDoMes: parseInt(e.target.value) || 1 })}
              />
            </div>
            <div className="md:col-span-2">
              <Label className="mb-1.5 block text-xs">Descrição</Label>
              <Input
                value={draft.descricao}
                onChange={(e) => setDraft({ ...draft, descricao: e.target.value })}
                placeholder="Ex.: Aluguel, Salário, Netflix"
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Categoria</Label>
              <Select value={draft.categoriaId} onValueChange={(v) => setDraft({ ...draft, categoriaId: v })}>
                <SelectTrigger><SelectValue placeholder="Selecione…" /></SelectTrigger>
                <SelectContent>
                  {catsAvailable.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Valor (R$)</Label>
              <Input
                type="number"
                step="0.01"
                value={draft.valor || ""}
                onChange={(e) => setDraft({ ...draft, valor: parseFloat(e.target.value) || 0 })}
                placeholder="0,00"
                className="num"
              />
            </div>
            {draft.tipo === "saida" && (
              <div className="md:col-span-2">
                <Label className="mb-1.5 block text-xs">Forma de pagamento</Label>
                <Select
                  value={draft.cardId || draft.formaPagamento}
                  onValueChange={(v) => {
                    if (v.startsWith("card:")) setDraft({ ...draft, cardId: v.slice(5), formaPagamento: "Cartão" });
                    else setDraft({ ...draft, cardId: "", formaPagamento: v });
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {formasFixas.map((f) => (
                      <SelectItem key={f} value={f}>{f}</SelectItem>
                    ))}
                    {state.cartoes.map((c) => (
                      <SelectItem key={c.id} value={`card:${c.id}`}>Cartão · {c.nome}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="flex gap-2 md:col-span-2">
              <Button type="submit">Criar</Button>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            </div>
          </form>
        </Section>
      )}

      {state.recorrencias.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card p-12 text-center">
          <div className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
            <Repeat className="size-6" />
          </div>
          <h3 className="font-display text-lg font-semibold">Cadastre lançamentos que se repetem</h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Aluguel, salário, internet, streaming. Depois é só abrir o mês e clicar em
            <strong> Aplicar recorrências</strong> — não precisa mais digitar.
          </p>
        </div>
      ) : (
        <Section title="Suas recorrências" description={`${state.recorrencias.length} regras cadastradas`}>
          <table className="w-full">
            <thead>
              <tr className="border-b border-border text-left text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                <th className="px-2 py-2">Ativo</th>
                <th className="px-2 py-2">Descrição</th>
                <th className="px-2 py-2">Categoria</th>
                <th className="px-2 py-2 text-right">Dia</th>
                <th className="px-2 py-2 text-right">Valor</th>
                <th className="px-2 py-2">Forma</th>
                <th className="px-2 py-2 text-right">Aplicada em</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {state.recorrencias.map((r) => {
                const cat = state.categorias.find((c) => c.id === r.categoriaId);
                return (
                  <tr key={r.id}>
                    <td className="px-2 py-2">
                      <Switch
                        checked={r.ativo}
                        onCheckedChange={(v) => updateRecurrence(r.id, { ativo: v })}
                      />
                    </td>
                    <td className="px-2 py-2 text-sm">
                      <div className="flex items-center gap-1.5">
                        {r.tipo === "entrada" ? (
                          <ArrowUpRight className="size-3.5 text-[color:var(--color-success)]" />
                        ) : (
                          <ArrowDownRight className="size-3.5 text-destructive" />
                        )}
                        <span className="font-medium">{r.descricao}</span>
                      </div>
                    </td>
                    <td className="px-2 py-2 text-sm">
                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <CategoryDot cor={cat?.cor} />
                        {cat?.nome || "—"}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right text-sm tabular-nums">{r.diaDoMes}</td>
                    <td className="num px-2 py-2 text-right font-medium">{formatBRL(r.valor)}</td>
                    <td className="px-2 py-2 text-xs text-muted-foreground">{r.formaPagamento}</td>
                    <td className="px-2 py-2 text-right text-xs text-muted-foreground">
                      {r.aplicadoEm.length === 0 ? "—" : `${r.aplicadoEm.length} ${r.aplicadoEm.length === 1 ? "mês" : "meses"}`}
                    </td>
                    <td className="w-9 px-1">
                      <button
                        onClick={() => {
                          if (confirm("Remover esta recorrência? As transações já criadas serão removidas também.")) {
                            removeRecurrence(r.id);
                            toast.success("Recorrência removida");
                          }
                        }}
                        className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-4 text-xs text-muted-foreground">
            Abra qualquer mês e clique em <strong>Aplicar recorrências</strong> para gerar as transações.
            Cada regra só roda uma vez por mês.
          </p>
        </Section>
      )}
    </AppShell>
  );
}

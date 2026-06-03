import { createFileRoute, notFound, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { Section, PageHeader } from "@/components/ui-extra/Section";
import { KpiCard } from "@/components/ui-extra/KpiCard";
import { QuickAddBar } from "@/components/finance/QuickAddBar";
import { DailyChart } from "@/components/finance/DailyChart";
import { useFinance, monthSummary, cardInvoiceAtual } from "@/lib/finance/store";
import { MONTHS, type MonthKey, type Transaction } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatBRL } from "@/lib/finance/format";
import {
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  ArrowDownRight,
} from "lucide-react";
import { toast } from "sonner";

const MONTH_KEYS: MonthKey[] = MONTHS.map((m) => m.key);
const PAYMENT_FALLBACK = ["Pix", "Dinheiro", "Boleto", "Débito"];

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

/* ---------- Pequenos componentes utilitários ---------- */

function HeadCell({ children, align = "left" }: { children: React.ReactNode; align?: "left" | "right" }) {
  return (
    <th
      className={
        "px-2 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground " +
        (align === "right" ? "text-right" : "text-left")
      }
    >
      {children}
    </th>
  );
}

function NumberCell({
  value,
  onChange,
  placeholder = "0,00",
}: {
  value: number;
  onChange: (n: number) => void;
  placeholder?: string;
}) {
  return (
    <Input
      type="number"
      step="0.01"
      value={value || ""}
      onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
      className="num h-8 w-full border-transparent bg-transparent text-right text-sm shadow-none focus-visible:border-input focus-visible:bg-background"
      placeholder={placeholder}
    />
  );
}

function MoneyText({ value, tone }: { value: number; tone?: "muted" | "good" | "bad" | "strong" }) {
  return (
    <span
      className={
        "num text-sm tabular-nums " +
        (tone === "muted"
          ? "text-muted-foreground"
          : tone === "good"
            ? "text-[color:var(--color-success)] font-medium"
            : tone === "bad"
              ? "text-destructive font-medium"
              : "text-foreground font-medium")
      }
    >
      {formatBRL(value)}
    </span>
  );
}

/* ---------- Blocos ---------- */

function EntradasBlock({ mes }: { mes: MonthKey }) {
  const { state, setEstimado } = useFinance();
  const md = state.meses[mes];
  const s = monthSummary(state, mes);
  const cats = state.categorias.filter((c) => c.grupo === "entrada");

  return (
    <Section title="Entradas" description="Tipo de entrada, estimado e o que efetivamente caiu.">
      {cats.length === 0 ? (
        <EmptyMsg>Cadastre tipos de entrada em <CfgLink />.</EmptyMsg>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="border-b border-border">
              <HeadCell>Tipo</HeadCell>
              <HeadCell align="right">Estimado</HeadCell>
              <HeadCell align="right">Real</HeadCell>
              <HeadCell align="right">Diferença</HeadCell>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {cats.map((c) => {
              const est = md.entradas.find((r) => r.categoriaId === c.id)?.estimado ?? 0;
              const real = s.realPorCategoria(c.id);
              const diff = real - est;
              return (
                <tr key={c.id}>
                  <td className="px-2 py-1 text-sm">{c.nome}</td>
                  <td className="px-1 py-1">
                    <NumberCell value={est} onChange={(n) => setEstimado(mes, "entradas", c.id, n)} />
                  </td>
                  <td className="px-2 py-2 text-right">
                    <MoneyText value={real} tone="muted" />
                  </td>
                  <td className="px-2 py-2 text-right">
                    <MoneyText value={diff} tone={diff >= 0 ? "good" : "bad"} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border">
              <td className="px-2 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Total</td>
              <td className="px-2 py-2 text-right"><MoneyText value={s.entradaEstimada} tone="strong" /></td>
              <td className="px-2 py-2 text-right"><MoneyText value={s.entradaReal} tone="strong" /></td>
              <td className="px-2 py-2 text-right">
                <MoneyText value={s.entradaReal - s.entradaEstimada} tone={s.entradaReal - s.entradaEstimada >= 0 ? "good" : "bad"} />
              </td>
            </tr>
          </tfoot>
        </table>
      )}
    </Section>
  );
}

function GastosBlock({
  mes,
  grupo,
  title,
  description,
}: {
  mes: MonthKey;
  grupo: "essenciais" | "naoEssenciais";
  title: string;
  description?: string;
}) {
  const { state, setEstimado } = useFinance();
  const md = state.meses[mes];
  const s = monthSummary(state, mes);
  const catGroup = grupo === "essenciais" ? "essencial" : "nao_essencial";
  const cats = state.categorias.filter((c) => c.grupo === catGroup);
  const totalEst = grupo === "essenciais" ? s.essencialEstimado : s.naoEssEstimado;
  const totalReal = cats.reduce((a, c) => a + s.realPorCategoria(c.id), 0);

  return (
    <Section title={title} description={description}>
      {cats.length === 0 ? (
        <EmptyMsg>Cadastre categorias em <CfgLink />.</EmptyMsg>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="border-b border-border">
              <HeadCell>Categoria</HeadCell>
              <HeadCell align="right">Estimado</HeadCell>
              <HeadCell align="right">Gasto real</HeadCell>
              <HeadCell align="right">Falta</HeadCell>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {cats.map((c) => {
              const est = md[grupo].find((r) => r.categoriaId === c.id)?.estimado ?? 0;
              const real = s.realPorCategoria(c.id);
              const falta = est - real;
              return (
                <tr key={c.id}>
                  <td className="px-2 py-1 text-sm">{c.nome}</td>
                  <td className="px-1 py-1">
                    <NumberCell value={est} onChange={(n) => setEstimado(mes, grupo, c.id, n)} />
                  </td>
                  <td className="px-2 py-2 text-right">
                    <MoneyText value={real} tone="muted" />
                  </td>
                  <td className="px-2 py-2 text-right">
                    <MoneyText value={falta} tone={falta >= 0 ? "good" : "bad"} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border">
              <td className="px-2 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Total</td>
              <td className="px-2 py-2 text-right"><MoneyText value={totalEst} tone="strong" /></td>
              <td className="px-2 py-2 text-right"><MoneyText value={totalReal} tone="strong" /></td>
              <td className="px-2 py-2 text-right">
                <MoneyText value={totalEst - totalReal} tone={totalEst - totalReal >= 0 ? "good" : "bad"} />
              </td>
            </tr>
          </tfoot>
        </table>
      )}
    </Section>
  );
}

function CartoesBlock({ mes }: { mes: MonthKey }) {
  const { state, setInvoicePago, setFaturaInicial } = useFinance();
  if (state.cartoes.length === 0)
    return (
      <Section title="Controle da fatura dos cartões">
        <EmptyMsg>Cadastre cartões em <CfgLink />.</EmptyMsg>
      </Section>
    );

  return (
    <Section title="Controle da fatura dos cartões" description="Inicial (meses anteriores) + compras do mês = fatura atual.">
      <table className="w-full">
        <thead>
          <tr className="border-b border-border">
            <HeadCell>Cartão</HeadCell>
            <HeadCell align="right">Anteriores</HeadCell>
            <HeadCell align="right">Atual</HeadCell>
            <HeadCell align="right">Pago</HeadCell>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {state.cartoes.map((card) => {
            const { inicial, total } = cardInvoiceAtual(state, mes, card.id);
            const pago = state.meses[mes].invoices.find((i) => i.cardId === card.id)?.valorPago ?? 0;
            return (
              <tr key={card.id}>
                <td className="px-2 py-1 text-sm">{card.nome}</td>
                <td className="px-1 py-1">
                  <NumberCell value={inicial} onChange={(n) => setFaturaInicial(card.id, mes, n)} />
                </td>
                <td className="px-2 py-2 text-right"><MoneyText value={total} /></td>
                <td className="px-1 py-1">
                  <NumberCell value={pago} onChange={(n) => setInvoicePago(mes, card.id, n)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Section>
  );
}

function ContribuicoesBlock({ mes }: { mes: MonthKey }) {
  const { state, addContribution, updateContribution, removeContribution } = useFinance();
  const md = state.meses[mes];
  const cats = state.categorias.filter((c) => c.grupo === "contribuicao");

  return (
    <Section
      title="Caixinha da contribuição"
      description="Reservas e aportes do mês."
      action={
        <Button
          size="sm"
          variant="outline"
          disabled={cats.length === 0}
          onClick={() => addContribution(mes, { categoriaId: cats[0]?.id ?? "", nome: "", estimado: 0, valorPosto: 0 })}
        >
          <Plus className="size-3.5" /> Adicionar
        </Button>
      }
    >
      {cats.length === 0 ? (
        <EmptyMsg>Cadastre categorias de contribuição em <CfgLink />.</EmptyMsg>
      ) : md.contributions.length === 0 ? (
        <EmptyMsg>Sem contribuições registradas.</EmptyMsg>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="border-b border-border">
              <HeadCell>Categoria</HeadCell>
              <HeadCell>Nome</HeadCell>
              <HeadCell align="right">Estimado</HeadCell>
              <HeadCell align="right">Posto</HeadCell>
              <HeadCell> </HeadCell>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {md.contributions.map((c) => (
              <tr key={c.id}>
                <td className="px-1 py-1">
                  <Select value={c.categoriaId} onValueChange={(v) => updateContribution(mes, c.id, { categoriaId: v })}>
                    <SelectTrigger className="h-8 border-transparent bg-transparent text-sm shadow-none">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {cats.map((cat) => (
                        <SelectItem key={cat.id} value={cat.id}>{cat.nome}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </td>
                <td className="px-1 py-1">
                  <Input
                    value={c.nome}
                    onChange={(e) => updateContribution(mes, c.id, { nome: e.target.value })}
                    className="h-8 border-transparent bg-transparent text-sm shadow-none focus-visible:border-input focus-visible:bg-background"
                    placeholder="Descrição"
                  />
                </td>
                <td className="px-1 py-1">
                  <NumberCell value={c.estimado} onChange={(n) => updateContribution(mes, c.id, { estimado: n })} />
                </td>
                <td className="px-1 py-1">
                  <NumberCell value={c.valorPosto} onChange={(n) => updateContribution(mes, c.id, { valorPosto: n })} />
                </td>
                <td className="w-9 px-1">
                  <button
                    onClick={() => removeContribution(mes, c.id)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

function DividasBlock({ mes }: { mes: MonthKey }) {
  const { state, addDebt, updateDebt, removeDebt } = useFinance();
  const md = state.meses[mes];
  return (
    <Section
      title="Dívidas para pagar este mês"
      action={
        <Button size="sm" variant="outline" onClick={() => addDebt(mes, { nome: "", estimado: 0, valorPago: 0 })}>
          <Plus className="size-3.5" /> Adicionar
        </Button>
      }
    >
      {md.debts.length === 0 ? (
        <EmptyMsg>Sem dívidas registradas.</EmptyMsg>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="border-b border-border">
              <HeadCell>Nome</HeadCell>
              <HeadCell>Data</HeadCell>
              <HeadCell align="right">Estimado</HeadCell>
              <HeadCell align="right">Pago</HeadCell>
              <HeadCell> </HeadCell>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {md.debts.map((d) => (
              <tr key={d.id}>
                <td className="px-1 py-1">
                  <Input
                    value={d.nome}
                    onChange={(e) => updateDebt(mes, d.id, { nome: e.target.value })}
                    className="h-8 border-transparent bg-transparent text-sm shadow-none focus-visible:border-input focus-visible:bg-background"
                    placeholder="Descrição"
                  />
                </td>
                <td className="px-1 py-1">
                  <Input
                    type="date"
                    value={d.data ?? ""}
                    onChange={(e) => updateDebt(mes, d.id, { data: e.target.value })}
                    className="h-8 border-transparent bg-transparent text-sm shadow-none focus-visible:border-input focus-visible:bg-background"
                  />
                </td>
                <td className="px-1 py-1">
                  <NumberCell value={d.estimado} onChange={(n) => updateDebt(mes, d.id, { estimado: n })} />
                </td>
                <td className="px-1 py-1">
                  <NumberCell value={d.valorPago} onChange={(n) => updateDebt(mes, d.id, { valorPago: n })} />
                </td>
                <td className="w-9 px-1">
                  <button
                    onClick={() => removeDebt(mes, d.id)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

function SituacaoBlock({ mes }: { mes: MonthKey }) {
  const { state } = useFinance();
  const s = monthSummary(state, mes);
  const rows = [
    { label: "Gasto total", v: s.saidaRealTotal, strong: true },
    { label: "À vista", v: s.pagoAVista },
    { label: "No cartão", v: s.pagoNoCartao },
    { label: "Só no próximo mês", v: s.pagoNoProxMes },
  ];
  return (
    <Section title="Situação da saída do seu dinheiro" description="De onde está saindo o dinheiro este mês.">
      <ul className="divide-y divide-border">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between py-2">
            <span className={"text-sm " + (r.strong ? "font-semibold" : "text-muted-foreground")}>{r.label}</span>
            <MoneyText value={r.v} tone={r.strong ? "strong" : "muted"} />
          </li>
        ))}
      </ul>
      <div className="mt-4 border-t border-border pt-3">
        <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          Gasto por dia
        </div>
        <DailyChart mes={mes} />
      </div>
    </Section>
  );
}

function NotesBlock({ mes }: { mes: MonthKey }) {
  const { state, patchMonth } = useFinance();
  const md = state.meses[mes];
  return (
    <Section title="Recomendações e objetivos para o próximo mês">
      <Textarea
        value={md.notas ?? ""}
        onChange={(e) => patchMonth(mes, { notas: e.target.value })}
        placeholder="Escreva aqui aprendizados, metas, observações…"
        className="min-h-[120px] resize-y"
      />
    </Section>
  );
}

/* ---------- Movimentações: inline-add + lista ---------- */

function MovimentacoesBlock({ mes }: { mes: MonthKey }) {
  const { state, addTransaction, updateTransaction, removeTransaction } = useFinance();
  const md = state.meses[mes];

  const sorted = useMemo(
    () => [...md.transactions].sort((a, b) => b.data.localeCompare(a.data)),
    [md.transactions],
  );

  const catName = (id: string) => state.categorias.find((c) => c.id === id)?.nome ?? "—";
  const pgs = state.categorias.filter((c) => c.grupo === "pagamento").map((c) => c.nome);
  const methods = pgs.length ? pgs : PAYMENT_FALLBACK;

  const today = new Date().toISOString().slice(0, 10);
  const [draft, setDraft] = useState<Omit<Transaction, "id">>({
    data: today,
    tipo: "saida",
    categoriaId: "",
    descricao: "",
    valor: 0,
    formaPagamento: "Pix",
    parcelas: 1,
    proxMes: false,
  });

  const availableCats = state.categorias.filter((c) =>
    draft.tipo === "entrada"
      ? c.grupo === "entrada"
      : c.grupo === "essencial" || c.grupo === "nao_essencial",
  );

  function commitDraft() {
    if (!draft.categoriaId) return toast.error("Selecione a categoria");
    if (!draft.valor) return toast.error("Informe o valor");
    addTransaction(mes, draft);
    toast.success("Lançado");
    setDraft((d) => ({ ...d, descricao: "", valor: 0 }));
  }

  return (
    <Section
      title={`Movimentações do mês (${md.transactions.length})`}
      description="Cada lançamento alimenta automaticamente os totais reais de cada bloco acima."
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px]">
          <thead>
            <tr className="border-b border-border bg-surface">
              <HeadCell>Data</HeadCell>
              <HeadCell>Tipo</HeadCell>
              <HeadCell>Categoria</HeadCell>
              <HeadCell>Descrição</HeadCell>
              <HeadCell align="right">Valor</HeadCell>
              <HeadCell>Pgto</HeadCell>
              <HeadCell>Parc.</HeadCell>
              <HeadCell>Próx.</HeadCell>
              <HeadCell> </HeadCell>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {/* Linha de cadastro inline (igual planilha) */}
            <tr className="bg-primary/[0.03]">
              <td className="px-1 py-1">
                <Input
                  type="date"
                  value={draft.data}
                  onChange={(e) => setDraft((d) => ({ ...d, data: e.target.value }))}
                  className="h-8 w-[130px] border-transparent bg-transparent text-sm shadow-none focus-visible:border-input focus-visible:bg-background"
                />
              </td>
              <td className="px-1 py-1">
                <Select
                  value={draft.tipo}
                  onValueChange={(v) => setDraft((d) => ({ ...d, tipo: v as "entrada" | "saida", categoriaId: "" }))}
                >
                  <SelectTrigger className="h-8 w-[100px] border-transparent bg-transparent text-sm shadow-none">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="entrada">Entrada</SelectItem>
                    <SelectItem value="saida">Saída</SelectItem>
                  </SelectContent>
                </Select>
              </td>
              <td className="px-1 py-1">
                <Select value={draft.categoriaId} onValueChange={(v) => setDraft((d) => ({ ...d, categoriaId: v }))}>
                  <SelectTrigger className="h-8 min-w-[140px] border-transparent bg-transparent text-sm shadow-none">
                    <SelectValue placeholder="—" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableCats.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </td>
              <td className="px-1 py-1">
                <Input
                  value={draft.descricao}
                  onChange={(e) => setDraft((d) => ({ ...d, descricao: e.target.value }))}
                  placeholder="Descrição"
                  onKeyDown={(e) => e.key === "Enter" && commitDraft()}
                  className="h-8 min-w-[160px] border-transparent bg-transparent text-sm shadow-none focus-visible:border-input focus-visible:bg-background"
                />
              </td>
              <td className="px-1 py-1">
                <NumberCell value={draft.valor} onChange={(n) => setDraft((d) => ({ ...d, valor: n }))} />
              </td>
              <td className="px-1 py-1">
                <Select
                  value={draft.cardId ? `card:${draft.cardId}` : `pg:${draft.formaPagamento}`}
                  onValueChange={(v) => {
                    if (v.startsWith("card:")) {
                      const id = v.slice(5);
                      const card = state.cartoes.find((c) => c.id === id);
                      setDraft((d) => ({ ...d, cardId: id, formaPagamento: card?.nome ?? "Cartão" }));
                    } else {
                      setDraft((d) => ({ ...d, cardId: undefined, formaPagamento: v.slice(3) }));
                    }
                  }}
                >
                  <SelectTrigger className="h-8 w-[130px] border-transparent bg-transparent text-sm shadow-none">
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
              </td>
              <td className="px-1 py-1">
                <Input
                  type="number"
                  min={1}
                  value={draft.parcelas || 1}
                  onChange={(e) => setDraft((d) => ({ ...d, parcelas: parseInt(e.target.value) || 1 }))}
                  className="num h-8 w-14 border-transparent bg-transparent text-center text-sm shadow-none focus-visible:border-input focus-visible:bg-background"
                />
              </td>
              <td className="px-1 py-1 text-center">
                <input
                  type="checkbox"
                  checked={!!draft.proxMes}
                  onChange={(e) => setDraft((d) => ({ ...d, proxMes: e.target.checked }))}
                  className="size-4 accent-[color:var(--color-primary)]"
                />
              </td>
              <td className="w-10 px-1 text-right">
                <Button size="sm" className="h-8 w-8 p-0" onClick={commitDraft} aria-label="Lançar">
                  <Plus className="size-4" />
                </Button>
              </td>
            </tr>

            {sorted.map((t) => (
              <tr key={t.id} className="hover:bg-surface">
                <td className="px-1 py-1">
                  <Input
                    type="date"
                    value={t.data}
                    onChange={(e) => updateTransaction(mes, t.id, { data: e.target.value })}
                    className="num h-8 w-[130px] border-transparent bg-transparent text-sm shadow-none focus-visible:border-input focus-visible:bg-background"
                  />
                </td>
                <td className="px-2 py-2">
                  {t.tipo === "entrada" ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[color:var(--color-success)]">
                      <ArrowUpRight className="size-3.5" /> Entrada
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                      <ArrowDownRight className="size-3.5" /> Saída
                    </span>
                  )}
                </td>
                <td className="px-2 py-2 text-sm">{catName(t.categoriaId)}</td>
                <td className="px-1 py-1">
                  <Input
                    value={t.descricao}
                    onChange={(e) => updateTransaction(mes, t.id, { descricao: e.target.value })}
                    className="h-8 border-transparent bg-transparent text-sm shadow-none focus-visible:border-input focus-visible:bg-background"
                  />
                </td>
                <td className="px-1 py-1">
                  <NumberCell value={t.valor} onChange={(n) => updateTransaction(mes, t.id, { valor: n })} />
                </td>
                <td className="px-2 py-2">
                  <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                    {t.cardId
                      ? `Cartão · ${state.cartoes.find((c) => c.id === t.cardId)?.nome ?? ""}`
                      : t.formaPagamento}
                  </span>
                </td>
                <td className="num px-2 py-2 text-center text-sm text-muted-foreground">
                  {t.parcelas ?? 1}
                </td>
                <td className="px-2 py-2 text-center">
                  <input
                    type="checkbox"
                    checked={!!t.proxMes}
                    onChange={(e) => updateTransaction(mes, t.id, { proxMes: e.target.checked })}
                    className="size-4 accent-[color:var(--color-primary)]"
                  />
                </td>
                <td className="w-10 px-1 text-right">
                  <button
                    onClick={() => {
                      removeTransaction(mes, t.id);
                      toast.success("Removido");
                    }}
                    className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/* ---------- Helpers ---------- */

function EmptyMsg({ children }: { children: React.ReactNode }) {
  return <p className="py-4 text-sm text-muted-foreground">{children}</p>;
}
function CfgLink() {
  return (
    <Link to="/configuracoes" className="text-primary hover:underline">
      Configurações
    </Link>
  );
}

/* ---------- Página ---------- */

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
        description="Tudo do mês em uma única tela: KPIs, blocos editáveis e log de movimentações."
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

      {/* KPIs (Estimado vs Real) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <KpiCard label="Entrada" tone="primary" estimado={s.entradaEstimada} real={s.entradaReal} />
        <KpiCard label="Saída" estimado={s.saidaEstimadaTotal} real={s.saidaRealTotal} invert />
        <KpiCard
          label="Saldo restante"
          tone={s.saldoReal >= 0 ? "positive" : "negative"}
          estimado={s.saldoEstimado}
          real={s.saldoReal}
        />
      </div>

      {/* Linha 1: Entradas | Cartões | Contribuições */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <EntradasBlock mes={mes} />
        <CartoesBlock mes={mes} />
        <ContribuicoesBlock mes={mes} />
      </div>

      {/* Linha 2: Essenciais | Dívidas */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <GastosBlock mes={mes} grupo="essenciais" title="Controle de gastos essenciais" />
        <DividasBlock mes={mes} />
      </div>

      {/* Linha 3: Não essenciais | Situação saída + gráfico */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <GastosBlock mes={mes} grupo="naoEssenciais" title="Controle de gastos não essenciais" />
        <SituacaoBlock mes={mes} />
      </div>

      {/* Log de movimentações */}
      <div className="mt-4">
        <MovimentacoesBlock mes={mes} />
      </div>

      {/* Notas */}
      <div className="mt-4">
        <NotesBlock mes={mes} />
      </div>

      {/* Quick add fixo */}
      <QuickAddBar mes={mes} />
    </AppShell>
  );
}

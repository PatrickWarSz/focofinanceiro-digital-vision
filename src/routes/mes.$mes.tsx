import { createFileRoute, notFound, Link, useNavigate } from "@tanstack/react-router";
import { Fragment, useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { Section } from "@/components/ui-extra/Section";
import { LedgerHero } from "@/components/finance/LedgerHero";
import { DailyChart } from "@/components/finance/DailyChart";
import { HealthScoreCard } from "@/components/finance/HealthScoreCard";
import { calcHealthScore } from "@/lib/finance/calculations";

import { TransactionSheet } from "@/components/finance/TransactionSheet";
import { TransferenciaDialog } from "@/components/finance/TransferenciaDialog";
import { SmartAlerts } from "@/components/finance/SmartAlerts";
import { useFinance, monthSummary, cardInvoiceAtual } from "@/lib/finance/store";
import { periodoKey, monthKeyToNumber } from "@/lib/finance/monthMap";
import { contasUsadas, transferenciasDoMes, viaAssistente } from "@/lib/finance/transferencias";
import { MONTHS, type FaturaPagamento, type MonthKey, type Transaction } from "@/lib/finance/types";
import { parcelaDoMes } from "@/lib/finance/debts";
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
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { formatBRL } from "@/lib/finance/format";
import {
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ArrowLeftRight,
  ArrowUpRight,
  ArrowDownRight,
  Pencil,
  Sparkles,
  Target,
  Snowflake,
  ExternalLink,
  Copy,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { adjacentPeriod, periodStatus } from "@/lib/finance/year";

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
        { property: "og:title", content: `${label} · FocoFinanceiro` },
        { property: "og:description", content: `Planejamento e movimentações financeiras de ${label}.` },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
      ],
    };
  },
  component: MonthPage,
});

/* ---------- utilitários ---------- */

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
  placeholder = "R$ 0,00",
  highlight = false,
}: {
  value: number;
  onChange: (n: number) => void;
  placeholder?: string;
  /** Quando true e value=0, o input fica com cor primária para chamar atenção. */
  highlight?: boolean;
}) {
  const empty = !value;
  return (
    <Input
      type="number"
      step="0.01"
      value={value || ""}
      onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
      className={cn(
        "num h-9 w-full text-right text-sm shadow-none",
        empty && highlight
          ? "border-dashed border-primary/40 bg-primary/[0.04] text-primary placeholder:text-primary/60"
          : empty
            ? "border-dashed border-border/80 bg-surface placeholder:text-muted-foreground/60"
            : "border-input bg-background",
      )}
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

function EmptyMsg({ children }: { children: React.ReactNode }) {
  return <p className="py-4 text-sm text-muted-foreground">{children}</p>;
}
function CfgLink() {
  return (
    <Link to="/categorias" className="text-primary hover:underline">
      Categorias
    </Link>
  );
}

/* ---------- Planejamento: estimativas ---------- */

function EntradasBlock({ mes }: { mes: MonthKey }) {
  const { state, setEstimado } = useFinance();
  const md = state.meses[mes];
  const s = monthSummary(state, mes);
  const cats = state.categorias.filter((c) => c.grupo === "entrada");
  return (
    <Section title="Entradas previstas" description="Quanto espera receber este mês.">
      {cats.length === 0 ? (
        <EmptyMsg>Cadastre tipos de entrada em <CfgLink />.</EmptyMsg>
      ) : (
        <>
          {/* Mobile: lista em cards (sem overflow horizontal) */}
          <div className="grid gap-2 md:hidden">
            {cats.map((c) => {
              const est = md.entradas.find((r) => r.categoriaId === c.id)?.estimado ?? 0;
              const real = s.realPorCategoria(c.id);
              return (
                <div key={c.id} className="rounded-lg border border-border/70 bg-surface/50 px-3 py-2.5">
                  <div className="truncate text-sm font-medium text-foreground">{c.nome}</div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    Real: <MoneyText value={real} tone="muted" />
                  </div>
                  <div className="mt-2">
                    <NumberCell value={est} onChange={(n) => setEstimado(mes, "entradas", c.id, n)} highlight />
                  </div>
                </div>
              );
            })}
            <div className="mt-1 flex items-center justify-between border-t-2 border-border px-1 pt-3">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Total</span>
              <div className="flex items-center gap-3">
                <MoneyText value={s.entradaEstimada} tone="strong" />
                <MoneyText value={s.entradaReal} tone="strong" />
              </div>
            </div>
          </div>

          {/* Desktop: tabela original */}
          <div className="hidden md:block">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border">
                  <HeadCell>Tipo</HeadCell>
                  <HeadCell align="right">Estimado</HeadCell>
                  <HeadCell align="right">Real</HeadCell>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {cats.map((c) => {
                  const est = md.entradas.find((r) => r.categoriaId === c.id)?.estimado ?? 0;
                  const real = s.realPorCategoria(c.id);
                  return (
                    <tr key={c.id}>
                      <td className="px-2 py-1 text-sm">{c.nome}</td>
                      <td className="px-1 py-1">
                        <NumberCell value={est} onChange={(n) => setEstimado(mes, "entradas", c.id, n)} highlight />
                      </td>
                      <td className="px-2 py-2 text-right"><MoneyText value={real} tone="muted" /></td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border">
                  <td className="px-2 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Total</td>
                  <td className="px-2 py-2 text-right"><MoneyText value={s.entradaEstimada} tone="strong" /></td>
                  <td className="px-2 py-2 text-right"><MoneyText value={s.entradaReal} tone="strong" /></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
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
  const catsTodas = state.categorias.filter((c) => c.grupo === catGroup);
  const totalEst = grupo === "essenciais" ? s.essencialEstimado : s.naoEssEstimado;
  // Total soma TODAS as categorias do grupo, mesmo as ocultas — só a lista
  // exibida é filtrada, os números nunca escondem gasto real.
  const totalReal = catsTodas.reduce((a, c) => a + s.realPorCategoria(c.id), 0);

  // Despoluição: só aparece quem tem estimado>0, gasto real neste mês, ou foi
  // revelada manualmente nesta sessão. Uma categoria some se você não usa —
  // volta sozinha quando a IA ou o "Copiar plano" define um estimado pra ela.
  const [reveladas, setReveladas] = useState<Set<string>>(new Set());
  const ativa = (c: (typeof catsTodas)[number]) => {
    const est = md[grupo].find((r) => r.categoriaId === c.id)?.estimado ?? 0;
    return est > 0 || s.realPorCategoria(c.id) !== 0 || reveladas.has(c.id);
  };
  const cats = catsTodas.filter(ativa);
  const ocultas = catsTodas.filter((c) => !ativa(c));

  return (
    <Section title={title} description={description}>
      {cats.length === 0 && ocultas.length === 0 ? (
        <EmptyMsg>Cadastre categorias em <CfgLink />.</EmptyMsg>
      ) : (
        <>
          {cats.length === 0 && (
            <p className="mb-3 text-sm text-muted-foreground">
              Nenhuma categoria com gasto planejado ainda. Adicione uma abaixo.
            </p>
          )}
          {/* Mobile: lista em cards (sem overflow horizontal) */}
          <div className="grid gap-2 md:hidden">
            {cats.map((c) => {
              const est = md[grupo].find((r) => r.categoriaId === c.id)?.estimado ?? 0;
              const real = s.realPorCategoria(c.id);
              const falta = est - real;
              return (
                <div key={c.id} className="rounded-lg border border-border/70 bg-surface/50 px-3 py-2.5">
                  <div className="truncate text-sm font-medium text-foreground">{c.nome}</div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Real: <MoneyText value={real} tone="muted" /></span>
                    <span>Falta: <MoneyText value={falta} tone={falta >= 0 ? "good" : "bad"} /></span>
                  </div>
                  <div className="mt-2">
                    <NumberCell value={est} onChange={(n) => setEstimado(mes, grupo, c.id, n)} highlight />
                  </div>
                </div>
              );
            })}
            {cats.length > 0 && (
              <div className="mt-1 flex items-center justify-between border-t-2 border-border px-1 pt-3">
                <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Total</span>
                <div className="flex items-center gap-3">
                  <MoneyText value={totalEst} tone="strong" />
                  <MoneyText value={totalReal} tone="strong" />
                  <MoneyText value={totalEst - totalReal} tone={totalEst - totalReal >= 0 ? "good" : "bad"} />
                </div>
              </div>
            )}
          </div>

          {/* Desktop: tabela original */}
          {cats.length > 0 && (
            <div className="hidden md:block">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border">
                    <HeadCell>Categoria</HeadCell>
                    <HeadCell align="right">Estimado</HeadCell>
                    <HeadCell align="right">Real</HeadCell>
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
                          <NumberCell value={est} onChange={(n) => setEstimado(mes, grupo, c.id, n)} highlight />
                        </td>
                        <td className="px-2 py-2 text-right"><MoneyText value={real} tone="muted" /></td>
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
            </div>
          )}

          {ocultas.length > 0 && (
            <div className="mt-3">
              <Select
                value=""
                onValueChange={(id) => setReveladas((prev) => new Set(prev).add(id))}
              >
                <SelectTrigger className="h-8 w-full max-w-[220px] text-xs text-muted-foreground sm:w-auto">
                  <SelectValue placeholder="+ Adicionar categoria" />
                </SelectTrigger>
                <SelectContent>
                  {ocultas.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

/** Lista dos pagamentos de fatura registrados neste mês (valor, data, de onde veio) com opção de apagar. */
function PagamentosRegistrados({
  pagamentos,
  onApagar,
}: {
  pagamentos: FaturaPagamento[] | undefined;
  onApagar: (id: string) => Promise<boolean>;
}) {
  if (!pagamentos || pagamentos.length === 0) return null;
  return (
    <div className="mt-2 rounded-md border border-dashed border-border/70 bg-background/60 px-2.5 py-2">
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Pagamentos registrados</div>
      <ul className="space-y-1">
        {pagamentos.map((p) => (
          <li key={p.id} className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">{new Date(p.data + "T00:00").toLocaleDateString("pt-BR")}</span>
            <span className="num font-medium tabular-nums">{formatBRL(p.valor)}</span>
            {viaAssistente(p.origem) && <BadgeAssistente />}
            <button
              type="button"
              className="ml-auto rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              aria-label={`Apagar o pagamento de ${formatBRL(p.valor)}`}
              onClick={async () => {
                if (!window.confirm(`Apagar este pagamento de ${formatBRL(p.valor)}? O "Pago" e a saída do mês diminuem nesse valor.`)) return;
                if (await onApagar(p.id)) toast.success("Pagamento apagado");
              }}
            >
              <Trash2 className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CartoesBlock({ mes }: { mes: MonthKey }) {
  const { state, setInvoicePago, setFaturaInicial, removePagamentoFatura } = useFinance();
  if (state.cartoes.length === 0)
    return (
      <Section title="Fatura dos cartões">
        <EmptyMsg><Link to="/cartoes" className="text-primary underline">Cadastrar cartão</Link></EmptyMsg>
      </Section>
    );
  return (
    <Section title="Fatura dos cartões" description="Fatura anterior a pagar e compras realizadas no mês."
      action={<Button variant="outline" size="sm" asChild><Link to="/cartoes">Gerenciar cartões</Link></Button>}>
      {/* Mobile: lista em cards (sem overflow horizontal) */}
      <div className="grid gap-2 md:hidden">
        {state.cartoes.map((card) => {
          const { inicial, novasCompras, pago, calculado } = cardInvoiceAtual(state, mes, card.id);
          const restanteAnterior = Math.max(inicial - pago, 0);
          return (
            <div key={card.id} className="rounded-lg border border-border/70 bg-surface/50 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{card.nome}</span>
                <div className="text-right">
                  <span className="text-[10px] text-muted-foreground block">Compras do mês</span>
                  <MoneyText value={novasCompras} />
                </div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <div className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                    Fatura anterior
                    {calculado && <span className="normal-case text-primary">· auto</span>}
                  </div>
                  {calculado ? (
                    <div className="flex h-9 items-center justify-end rounded-md border border-dashed border-border/80 bg-surface px-2">
                      <MoneyText value={inicial} tone="muted" />
                    </div>
                  ) : (
                    <NumberCell value={inicial} onChange={(n) => setFaturaInicial(card.id, mes, n)} />
                  )}
                  <div className="mt-1 text-[10px] text-muted-foreground">
                    Resta: <MoneyText value={restanteAnterior} tone={restanteAnterior > 0 ? "bad" : "muted"} />
                  </div>
                </div>
                <div>
                  <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Pago</div>
                  <NumberCell value={pago} onChange={(n) => setInvoicePago(mes, card.id, n)} />
                </div>
              </div>
              <PagamentosRegistrados
                pagamentos={state.meses[mes].invoices.find((i) => i.cardId === card.id)?.pagamentos}
                onApagar={(id) => removePagamentoFatura(mes, card.id, id)}
              />
            </div>
          );
        })}
      </div>

      {/* Desktop: tabela original */}
      <div className="hidden md:block">
        <table className="w-full">
          <thead>
            <tr className="border-b border-border">
              <HeadCell>Cartão</HeadCell>
              <HeadCell align="right">Fatura anterior</HeadCell>
              <HeadCell align="right">Pago</HeadCell>
              <HeadCell align="right">Restante anterior</HeadCell>
              <HeadCell align="right">Compras do mês</HeadCell>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {state.cartoes.map((card) => {
              const { inicial, novasCompras, pago, calculado } = cardInvoiceAtual(state, mes, card.id);
              const restanteAnterior = Math.max(inicial - pago, 0);
              return (
                <Fragment key={card.id}>
                <tr>
                  <td className="px-2 py-1 text-sm">{card.nome}</td>
                  <td className="px-1 py-1">
                    {calculado ? (
                      <div className="flex items-center justify-end gap-1 pr-2">
                        <MoneyText value={inicial} tone="muted" />
                        <span className="text-[10px] text-primary">auto</span>
                      </div>
                    ) : (
                      <NumberCell value={inicial} onChange={(n) => setFaturaInicial(card.id, mes, n)} />
                    )}
                  </td>
                  <td className="px-1 py-1">
                    <NumberCell value={pago} onChange={(n) => setInvoicePago(mes, card.id, n)} />
                  </td>
                  <td className="px-2 py-2 text-right">
                    <MoneyText value={restanteAnterior} tone={restanteAnterior > 0 ? "bad" : "muted"} />
                  </td>
                  <td className="px-2 py-2 text-right font-medium">
                    <MoneyText value={novasCompras} />
                  </td>
                </tr>
                {(state.meses[mes].invoices.find((i) => i.cardId === card.id)?.pagamentos?.length ?? 0) > 0 && (
                  <tr>
                    <td colSpan={5} className="px-2 pb-2">
                      <PagamentosRegistrados
                        pagamentos={state.meses[mes].invoices.find((i) => i.cardId === card.id)?.pagamentos}
                        onApagar={(id) => removePagamentoFatura(mes, card.id, id)}
                      />
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}


function ContribuicoesBlock({ mes }: { mes: MonthKey }) {
  const { state, addContribution, updateContribution, removeContribution } = useFinance();
  const md = state.meses[mes];
  const cats = state.categorias.filter((c) => c.grupo === "contribuicao");
  return (
    <Section
      title="Contribuições / metas"
      description="Reservas e aportes."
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
        <>
          {/* Mobile: lista em cards (sem overflow horizontal) */}
          <div className="grid gap-2 md:hidden">
            {md.contributions.map((c) => (
              <div key={c.id} className="rounded-lg border border-border/70 bg-surface/50 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <Input
                    value={c.nome}
                    onChange={(e) => updateContribution(mes, c.id, { nome: e.target.value })}
                    className="h-8 flex-1 border-transparent bg-transparent px-1 text-sm font-medium shadow-none focus-visible:border-input focus-visible:bg-background"
                    placeholder="Ex.: Reserva"
                  />
                  <button
                    onClick={() => removeContribution(mes, c.id)}
                    className="shrink-0 rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <div>
                    <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Estimado</div>
                    <NumberCell value={c.estimado} onChange={(n) => updateContribution(mes, c.id, { estimado: n })} />
                  </div>
                  <div>
                    <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Posto</div>
                    <NumberCell value={c.valorPosto} onChange={(n) => updateContribution(mes, c.id, { valorPosto: n })} />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop: tabela original */}
          <div className="hidden md:block">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border">
                  <HeadCell>Meta</HeadCell>
                  <HeadCell align="right">Estimado</HeadCell>
                  <HeadCell align="right">Posto</HeadCell>
                  <HeadCell> </HeadCell>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {md.contributions.map((c) => (
                  <tr key={c.id}>
                    <td className="px-1 py-1">
                      <Input
                        value={c.nome}
                        onChange={(e) => updateContribution(mes, c.id, { nome: e.target.value })}
                        className="h-8 border-transparent bg-transparent text-sm shadow-none focus-visible:border-input focus-visible:bg-background"
                        placeholder="Ex.: Reserva"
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
          </div>
        </>
      )}
    </Section>
  );
}

function DividasBlock({ mes }: { mes: MonthKey }) {
  const { state, addSnowball, registrarLancamentoDivida } = useFinance();
  const periodo = periodoKey(state.ano, mes);
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [quickNome, setQuickNome] = useState("");
  const [quickValor, setQuickValor] = useState("");

  // Quanto já foi pago desta dívida neste mês, somando o razão de lançamentos
  // (pode ser mais de um pagamento no mesmo mês — parcial + reforço, etc).
  const pagoNoPeriodo = (d: (typeof state.snowball)[number]) =>
    d.lancamentos
      .filter((l) => l.tipo === "pagamento" && l.dataLancamento.slice(0, 7) === periodo)
      .reduce((a, l) => a + l.valor, 0);

  // Puxado da Bola de Neve. A parcela do mês vem da mesma regra da API (debts.ts):
  // só conta parcela com vencimento neste mês; sem parcela no mês mostra R$ 0.
  const snowballRows = state.snowball
    .filter((d) => d.valorAtual > 0 || pagoNoPeriodo(d) > 0)
    .sort((a, b) => a.valorAtual - b.valorAtual)
    .map((d) => ({
      debt: d,
      parcela: parcelaDoMes(d, state.ano, mes),
      pago: pagoNoPeriodo(d),
    }));


  const totalLinhas = snowballRows.length;

  const handleQuickAdd = () => {
    const valor = parseFloat(quickValor.replace(",", "."));
    if (!quickNome.trim() || !valor || valor <= 0) {
      toast.error("Informe nome e valor aproximado da dívida.");
      return;
    }
    addSnowball({
      nome: quickNome.trim(),
      valorInicial: valor,
      valorAtual: valor,
      prazoMeses: null,
      minMensal: null,
      aOrganizar: true,
    });
    setQuickNome("");
    setQuickValor("");
    setShowQuickAdd(false);
    toast.success("Dívida registrada — complete os detalhes quando puder na Bola de Neve.");
  };

  return (
    <Section
      title="Dívidas a pagar"
      description="Apenas dívidas com parcela com vencimento neste mês afetam o saldo estimado. Dívidas a organizar continuam acompanhadas na Bola de Neve."
      action={
        <Button size="sm" variant="outline" onClick={() => setShowQuickAdd((v) => !v)}>
          <Plus className="size-3.5" /> Cadastro rápido
        </Button>
      }
    >
      {showQuickAdd && (
        <div className="mb-3 flex flex-col gap-2 rounded-lg border border-dashed border-primary/40 bg-primary/[0.03] p-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">
              Nome da dívida
            </div>
            <Input
              value={quickNome}
              onChange={(e) => setQuickNome(e.target.value)}
              placeholder="Ex.: Cartão que esqueci o nome"
              className="h-9"
            />
          </div>
          <div className="w-full sm:w-40">
            <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">
              Valor aproximado
            </div>
            <Input
              value={quickValor}
              onChange={(e) => setQuickValor(e.target.value)}
              placeholder="0,00"
              className="num h-9"
              inputMode="decimal"
            />
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={handleQuickAdd}>
              Salvar
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowQuickAdd(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      {totalLinhas === 0 ? (
        <EmptyMsg>
          Sem dívidas neste mês.{" "}
          <Link to="/dividas" className="text-primary hover:underline">
            Cadastre na Bola de Neve
          </Link>
          .
        </EmptyMsg>
      ) : (
        <>
          {/* Mobile: lista em cards (sem overflow horizontal) */}
          <div className="grid gap-2 md:hidden">
            {snowballRows.map(({ debt, parcela, pago }) => (
              <div key={`sb-${debt.id}`} className="rounded-lg border border-border/70 bg-surface/50 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Snowflake className="size-3.5 shrink-0 text-primary" />
                    <span className="truncate text-sm font-medium text-foreground">{debt.nome}</span>
                    {debt.aOrganizar && (
                      <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-amber-600 dark:text-amber-400">
                        A organizar
                      </span>
                    )}
                  </div>
                  <Link to="/dividas" className="shrink-0 text-muted-foreground hover:text-primary" title="Ver na Bola de Neve">
                    <ExternalLink className="size-3.5" />
                  </Link>
                </div>
                {debt.credor && (
                  <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{debt.credor}</div>
                )}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    Parcela: <MoneyText value={parcela} tone="muted" />
                  </span>
                  {pago > 0 ? (
                    <div className="num flex h-8 shrink-0 items-center justify-end rounded-md border border-[color:var(--color-success)]/40 bg-[color:var(--color-success)]/10 px-3 text-xs font-medium text-[color:var(--color-success)]">
                      {formatBRL(pago)}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => registrarLancamentoDivida({ dividaId: debt.id, tipo: "pagamento", valor: parcela, data: `${periodo}-01` })}
                      disabled={parcela <= 0}
                      title={parcela <= 0 ? "Sem parcela com vencimento neste mês" : undefined}
                      className="num h-8 shrink-0 disabled:cursor-not-allowed disabled:opacity-50 rounded-md border border-dashed border-border/80 bg-surface px-3 text-right text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                    >
                      marcar pago
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop: tabela original */}
          <div className="hidden md:block">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border">
                  <HeadCell>Descrição</HeadCell>
                  <HeadCell align="right">Estimado</HeadCell>
                  <HeadCell align="right">Pago</HeadCell>
                  <HeadCell> </HeadCell>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {snowballRows.map(({ debt, parcela, pago }) => (
                  <tr key={`sb-${debt.id}`}>
                    <td className="px-1 py-1">
                      <div className="flex items-center gap-1.5 px-2 text-sm">
                        <Snowflake className="size-3.5 shrink-0 text-primary" />
                        <span className="truncate">{debt.nome}</span>
                        {debt.credor && (
                          <span className="shrink-0 truncate text-xs text-muted-foreground">· {debt.credor}</span>
                        )}
                        {debt.aOrganizar && (
                          <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-amber-600 dark:text-amber-400">
                            A organizar
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-1 py-1 text-right">
                      <MoneyText value={parcela} tone="muted" />
                    </td>
                    <td className="px-1 py-1">
                      {pago > 0 ? (
                        <div className="num flex h-9 w-full items-center justify-end rounded-md border border-[color:var(--color-success)]/40 bg-[color:var(--color-success)]/10 px-2 text-sm font-medium text-[color:var(--color-success)]">
                          {formatBRL(pago)}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => registrarLancamentoDivida({ dividaId: debt.id, tipo: "pagamento", valor: parcela, data: `${periodo}-01` })}
                          disabled={parcela <= 0}
                          title={parcela <= 0 ? "Sem parcela com vencimento neste mês" : undefined}
                          className="num h-9 w-full disabled:cursor-not-allowed disabled:opacity-50 rounded-md border border-dashed border-border/80 bg-surface px-2 text-right text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                        >
                          marcar pago
                        </button>
                      )}
                    </td>
                    <td className="w-9 px-1 text-center">
                      <Link
                        to="/dividas"
                        className="text-muted-foreground hover:text-primary"
                        title="Ver na Bola de Neve"
                      >
                        <ExternalLink className="mx-auto size-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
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
    <Section title="Para onde foi o dinheiro" description="Distribuição da saída deste mês.">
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
    <Section title="Observações e objetivos do próximo mês">
      <Textarea
        value={md.notas ?? ""}
        onChange={(e) => patchMonth(mes, { notas: e.target.value })}
        placeholder="Escreva aqui aprendizados, metas, observações…"
        className="min-h-[120px] resize-y"
      />
    </Section>
  );
}

/** Selo discreto nos lançamentos e transferências criados pelo assistente conectado. */
function BadgeAssistente() {
  return (
    <span
      className="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary"
      title="Lançado pelo seu assistente"
    >
      <Sparkles className="size-3" aria-hidden /> via assistente
    </span>
  );
}

/* ---------- Movimentações (lista clean + filtro) ---------- */

function MovimentacoesBlock({
  mes,
  onAdd,
  onEdit,
}: {
  mes: MonthKey;
  onAdd: () => void;
  onEdit: (t: Transaction) => void;
}) {
  const { state, removeTransaction, addTransferencia, removeTransferencia } = useFinance();
  const md = state.meses[mes];
  const [filtro, setFiltro] = useState<"todos" | "entrada" | "saida">("todos");
  const [busca, setBusca] = useState("");
  const [catFiltro, setCatFiltro] = useState<string>("todas");
  const [transferirAberto, setTransferirAberto] = useState(false);

  const sorted = useMemo(() => {
    return [...md.transactions]
      .filter((t) => filtro === "todos" || t.tipo === filtro)
      .filter((t) => catFiltro === "todas" || t.categoriaId === catFiltro)
      .filter((t) =>
        busca.trim()
          ? t.descricao.toLowerCase().includes(busca.toLowerCase())
          : true,
      )
      .sort((a, b) => b.data.localeCompare(a.data));
  }, [md.transactions, filtro, catFiltro, busca]);

  // Transferências entre contas próprias: neutras, só aparecem na lista (nunca nos totais).
  // Somem quando o filtro é de entradas, de saídas ou de uma categoria, porque não são nada disso.
  const transferenciasMes = useMemo(() => transferenciasDoMes(state, mes), [state.transferencias, state.ano, mes]);
  const transferenciasVisiveis = useMemo(() => {
    if (filtro !== "todos" || catFiltro !== "todas") return [];
    const q = busca.trim().toLowerCase();
    return transferenciasMes.filter(
      (x) => !q || `${x.descricao ?? ""} ${x.contaOrigem} ${x.contaDestino} transferência`.toLowerCase().includes(q),
    );
  }, [transferenciasMes, filtro, catFiltro, busca]);
  const itens = useMemo(() => {
    const todos: Array<{ tipo: "tx"; t: Transaction } | { tipo: "tr"; x: (typeof transferenciasMes)[number] }> = [
      ...sorted.map((t) => ({ tipo: "tx" as const, t })),
      ...transferenciasVisiveis.map((x) => ({ tipo: "tr" as const, x })),
    ];
    return todos.sort((a, b) => (b.tipo === "tx" ? b.t.data : b.x.data).localeCompare(a.tipo === "tx" ? a.t.data : a.x.data));
  }, [sorted, transferenciasVisiveis]);

  const catName = (id: string) => state.categorias.find((c) => c.id === id)?.nome ?? "—";

  return (
    <Section
      title={`Movimentações (${md.transactions.length})`}
      description="Cada lançamento alimenta automaticamente os totais dos blocos de planejamento."
      action={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setTransferirAberto(true)} className="gap-1.5">
            <ArrowLeftRight className="size-4" /> Transferência
          </Button>
          <Button onClick={onAdd} className="gap-1.5">
            <Plus className="size-4" /> Novo lançamento
          </Button>
        </div>
      }
    >
      <TransferenciaDialog
        open={transferirAberto}
        onOpenChange={setTransferirAberto}
        ano={state.ano}
        mesNumero={monthKeyToNumber(mes)}
        contasSugeridas={contasUsadas(state.transferencias)}
        onSalvar={async (dados) => {
          const ok = await addTransferencia(dados);
          if (ok) toast.success("Transferência registrada. Ela não muda entradas, saídas nem o saldo do mês.");
          return ok;
        }}
      />
      {/* Filtros */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
          {(["todos", "entrada", "saida"] as const).map((opt) => (
            <button
              key={opt}
              onClick={() => setFiltro(opt)}
              className={cn(
                "rounded px-3 py-1 text-xs font-medium capitalize transition-colors",
                filtro === opt
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {opt === "todos" ? "Todos" : opt === "entrada" ? "Entradas" : "Saídas"}
            </button>
          ))}
        </div>
        <Select value={catFiltro} onValueChange={setCatFiltro}>
          <SelectTrigger className="h-8 w-[180px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas categorias</SelectItem>
            {state.categorias
              .filter((c) => c.grupo !== "pagamento")
              .map((c) => (
                <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>
              ))}
          </SelectContent>
        </Select>
        <Input
          placeholder="Buscar descrição…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="h-8 max-w-[220px] text-xs"
        />
      </div>

      {md.transactions.length === 0 && transferenciasMes.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-border bg-surface px-4 py-10 text-center">
          <div className="mb-2 grid size-10 place-items-center rounded-full bg-primary/10 text-primary">
            <Sparkles className="size-5" />
          </div>
          <h3 className="text-sm font-semibold">Nenhuma movimentação ainda</h3>
          <p className="mt-1 max-w-xs text-xs text-muted-foreground">
            Clique em <strong>Novo lançamento</strong> para registrar a primeira entrada ou saída deste mês.
          </p>
          <Button onClick={onAdd} className="mt-4 gap-1.5">
            <Plus className="size-4" /> Novo lançamento
          </Button>
        </div>
      ) : itens.length === 0 ? (
        <EmptyMsg>Nenhum resultado para o filtro atual.</EmptyMsg>
      ) : (
        <ul className="divide-y divide-border">
          {itens.map((item) => {
            if (item.tipo === "tr") {
              const x = item.x;
              return (
                <li key={`tr-${x.id}`} className="group flex items-center gap-3 py-2.5 transition-colors hover:bg-surface/60">
                  <div className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                    <ArrowLeftRight className="size-4" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium">{x.descricao || "Transferência entre contas"}</span>
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Transferência
                      </span>
                      {viaAssistente(x.origem) && <BadgeAssistente />}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                      <span>{new Date(x.data + "T00:00").toLocaleDateString("pt-BR")}</span>
                      <span aria-hidden>·</span>
                      <span>
                        {x.contaOrigem} → {x.contaDestino}
                      </span>
                    </div>
                  </div>
                  <div
                    className="num shrink-0 text-right text-sm font-semibold tabular-nums text-muted-foreground"
                    title="Transferência: não entra em entradas nem saídas"
                  >
                    {formatBRL(x.valor)}
                  </div>
                  <div className="ml-1 flex shrink-0 gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                    <button
                      onClick={async () => {
                        if (await removeTransferencia(x.id)) toast.success("Transferência removida");
                      }}
                      className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      aria-label="Remover transferência"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </li>
              );
            }
            const t = item.t;
            const isEntrada = t.tipo === "entrada";
            return (
              <li
                key={t.id}
                className="group flex items-center gap-3 py-2.5 transition-colors hover:bg-surface/60"
              >
                {/* indicador de tipo */}
                <div
                  className={cn(
                    "grid size-9 shrink-0 place-items-center rounded-full",
                    isEntrada
                      ? "bg-[color:var(--color-success)]/10 text-[color:var(--color-success)]"
                      : "bg-destructive/10 text-destructive",
                  )}
                >
                  {isEntrada ? (
                    <ArrowUpRight className="size-4" />
                  ) : (
                    <ArrowDownRight className="size-4" />
                  )}
                </div>

                {/* descrição + meta */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">
                      {t.descricao || catName(t.categoriaId)}
                    </span>
                    {t.proxMes && (
                      <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[color:var(--color-warning)]">
                        Próx. mês
                      </span>
                    )}
                    {viaAssistente(t.origem) && <BadgeAssistente />}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                    <span>{new Date(t.data + "T00:00").toLocaleDateString("pt-BR")}</span>
                    <span aria-hidden>·</span>
                    <span>{catName(t.categoriaId)}</span>
                    <span aria-hidden>·</span>
                    <span>
                      {t.cardId
                        ? `Cartão · ${state.cartoes.find((c) => c.id === t.cardId)?.nome ?? ""}`
                        : t.formaPagamento}
                    </span>
                    {(t.parcelas ?? 1) > 1 && (
                      <>
                        <span aria-hidden>·</span>
                        <span>{t.parcelas}x</span>
                      </>
                    )}
                  </div>
                </div>

                {/* valor */}
                <div
                  className={cn(
                    "num shrink-0 text-right text-sm font-semibold tabular-nums",
                    isEntrada ? "text-[color:var(--color-success)]" : "text-foreground",
                  )}
                >
                  {isEntrada ? "+" : "−"} {formatBRL(t.valor)}
                </div>

                {/* ações */}
                <div className="ml-1 flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                  <button
                    onClick={() => onEdit(t)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                    aria-label="Editar"
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      removeTransaction(mes, t.id);
                      toast.success("Movimentação removida");
                    }}
                    className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    aria-label="Remover"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

/* ---------- Onboarding (quando não tem categorias) ---------- */

function OnboardingCard() {
  return (
    <div className="rounded-xl border border-dashed border-primary/40 bg-primary/[0.04] p-5">
      <div className="flex items-start gap-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
          <Sparkles className="size-4" />
        </div>
        <div className="flex-1">
          <h3 className="text-sm font-semibold">Bem-vindo ao FocoFinanceiro</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Para começar, ajuste as categorias em <CfgLink /> e os <Link to="/cartoes" className="text-primary hover:underline">cartões</Link>. Depois, volte aqui e
            clique em <strong>Novo lançamento</strong>.
          </p>
        </div>
        <Link
          to="/configuracoes"
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          Configurar
        </Link>
      </div>
    </div>
  );
}

/* ---------- Página ---------- */

function MonthPage() {
  const { mes } = Route.useParams() as { mes: MonthKey };
  const { state, selectYear, copyPlanFromPreviousMonth } = useFinance();
  const navigate = useNavigate();
  const s = monthSummary(state, mes);
  const md = state.meses[mes];
  const label = MONTHS.find((m) => m.key === mes)?.label ?? mes;

  const previousPeriod = adjacentPeriod(state.ano, mes, -1);
  const nextPeriod = adjacentPeriod(state.ano, mes, 1);
  const prev = previousPeriod.month;
  const next = nextPeriod.month;
  async function movePeriod(direction: -1 | 1) {
    const target = adjacentPeriod(state.ano, mes, direction);
    await selectYear(target.year);
    await navigate({ to: "/mes/$mes", params: { mes: target.month } });
  }

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [planOpen, setPlanOpen] = useState(true);
  const [copyingPlan, setCopyingPlan] = useState(false);

  const hasNoCats = state.categorias.length === 0;
  const hasNoActivity = md.transactions.length === 0 && state.cartoes.length === 0;

  const mesAtualKey = MONTH_KEYS[new Date().getMonth()];
  const status = periodStatus(state.ano, mes);
  const isMesAtual = status === "atual";

  return (
    <AppShell>
      {/* Cabeçalho do mês — foco em qual mês está aberto */}
      <div className="mb-6 rounded-xl border border-border bg-card p-4 md:p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              onClick={() => void movePeriod(-1)}
              className="grid size-10 shrink-0 place-items-center rounded-md border border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
              aria-label="Mês anterior"
              title={`Ir para ${MONTHS.find((m) => m.key === prev)?.label} de ${previousPeriod.year}`}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <select
                  value={mes}
                  onChange={(e) => { void navigate({ to: "/mes/$mes", params: { mes: e.target.value as MonthKey } }); }}
                  className="cursor-pointer rounded-md border-0 bg-transparent p-0 pr-6 font-display text-xl font-semibold tracking-tight text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 md:text-3xl"
                  aria-label="Selecionar mês"
                >
                  {MONTHS.map((m) => (
                    <option key={m.key} value={m.key}>{m.label}</option>
                  ))}
                </select>
                <span className="font-display text-xl font-semibold text-muted-foreground md:text-3xl">
                  {state.ano}
                </span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em]",
                    status === "atual" && "bg-primary/15 text-primary",
                    status === "passado" && "bg-muted text-muted-foreground",
                    status === "futuro" && "bg-amber-500/15 text-amber-700 dark:text-amber-400",
                  )}
                >
                  {status === "atual" ? "Mês atual" : status === "passado" ? "Passado" : "Futuro"}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {status === "atual"
                  ? "Você está registrando o mês corrente."
                  : status === "passado"
                    ? "Você está vendo um mês já encerrado."
                    : "Planejamento antecipado — este mês ainda não chegou."}
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => void movePeriod(1)}
              className="grid size-10 shrink-0 place-items-center rounded-md border border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
              aria-label="Próximo mês"
              title={`Ir para ${MONTHS.find((m) => m.key === next)?.label} de ${nextPeriod.year}`}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!isMesAtual && (
              <Button
                variant="ghost"
                onClick={async () => {
                  await selectYear(new Date().getFullYear());
                  await navigate({ to: "/mes/$mes", params: { mes: mesAtualKey } });
                }}
                className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2.5 py-2 text-xs font-medium text-primary hover:bg-primary/20"
              >
                Voltar pro mês atual
              </Button>
            )}
            <Button onClick={() => { setEditing(null); setSheetOpen(true); }} className="ml-1 gap-1.5">
              <Plus className="size-4" /> Novo lançamento
            </Button>
          </div>
        </div>
      </div>

      {/* Alertas inteligentes + sugestões */}
      <div className="mb-6">
        <SmartAlerts mes={mes} />
      </div>

    
      {hasNoCats && (
        <div className="mb-4">
          <OnboardingCard />
        </div>
      )}

      {/* Herói do mês — tratado como o topo de um extrato */}
      <LedgerHero
        label={label}
        entradaEstimada={s.entradaEstimada}
        entradaReal={s.entradaReal}
        saidaEstimada={s.saidaEstimadaTotal}
        saidaReal={s.saidaRealTotal}
        saldoEstimado={s.saldoEstimado}
        saldoReal={s.saldoReal}
        saldoInicial={s.saldoInicial}
        saldoFinalReal={s.saldoFinalReal}
      />

      <SaldoInicialCard mes={mes} summary={s} />

      <div className="mt-4">
        <HealthScoreCard score={calcHealthScore(state, mes)} />
      </div>

      {/* Checklist de primeiros passos — some quando o mês tem atividade */}
      {!hasNoCats && s.entradaEstimada === 0 && md.transactions.length === 0 && (
        <div className="mt-6 rounded-xl border border-primary/25 bg-gradient-to-br from-primary/[0.06] to-primary/[0.02] p-5">
          <div className="mb-3 flex items-center gap-2">
            <div className="grid size-8 place-items-center rounded-md bg-primary text-primary-foreground">
              <Sparkles className="size-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Comece por aqui — {label}</h2>
              <p className="text-xs text-muted-foreground">
                3 passos rápidos pra ter controle total deste mês.
              </p>
            </div>
          </div>
          <ol className="grid gap-2 text-sm lg:grid-cols-3">
            <li className="flex items-start gap-3 rounded-md border border-border bg-card p-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">1</span>
              <div className="flex-1">
                <div className="font-medium">Preencha o que espera receber</div>
                <div className="text-xs text-muted-foreground">Salário, extras, freelas — role até <strong>Planejamento do mês → Entradas previstas</strong>.</div>
              </div>
              <a href="#planejamento" className="rounded bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90">Ir</a>
            </li>
            <li className="flex items-start gap-3 rounded-md border border-border bg-card p-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/80 text-xs font-semibold text-primary-foreground">2</span>
              <div className="flex-1">
                <div className="font-medium">Estime seus gastos essenciais</div>
                <div className="text-xs text-muted-foreground">Aluguel, mercado, contas — assim os KPIs mostram se você está dentro ou fora do orçamento.</div>
              </div>
              <a href="#planejamento" className="rounded bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90">Ir</a>
            </li>
            <li className="flex items-start gap-3 rounded-md border border-border bg-card p-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/60 text-xs font-semibold text-primary-foreground">3</span>
              <div className="flex-1">
                <div className="font-medium">Lance sua primeira movimentação</div>
                <div className="text-xs text-muted-foreground">Cada lançamento atualiza os KPIs em tempo real. Aportes viram progresso em metas.</div>
              </div>
              <button
                onClick={() => { setEditing(null); setSheetOpen(true); }}
                className="rounded bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                Novo
              </button>
            </li>
          </ol>
        </div>
      )}

      {/* Aviso quando não há estimativas — só quando o mês já tem movimento */}
      {!hasNoCats &&
        md.transactions.length > 0 &&
        s.entradaEstimada === 0 &&
        s.essencialEstimado === 0 &&
        s.naoEssEstimado === 0 && (

          <div className="mt-4 flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/[0.05] p-4">
            <div className="grid size-9 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground">
              <Target className="size-4" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-semibold">Defina seu plano do mês</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Preencha quanto você <strong>espera receber e gastar</strong> em cada categoria
                abaixo. As barras dos KPIs e as colunas "Falta" só funcionam quando há estimativas.
              </p>
            </div>
            <a
              href="#planejamento"
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              Ir para Planejamento
            </a>
          </div>
        )}

      {/* Planejamento — sempre visível, divisor claro */}
      <div id="planejamento" className="mt-6">
        <div className="mb-3 flex items-center justify-between gap-3 border-b border-border pb-2">
          <div className="flex items-center gap-2">
            <div className="grid size-7 place-items-center rounded-md bg-primary/10 text-primary">
              <Target className="size-3.5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight">Planejamento do mês</h2>
              <p className="text-[11px] text-muted-foreground">
                Quanto você espera de cada categoria. Compare com o real ao longo do mês.
              </p>
            </div>
          </div>
                    <div className="flex items-center gap-2">
            <button
              disabled={copyingPlan}
              onClick={async () => {
                try {
                  setCopyingPlan(true);
                  const count = await copyPlanFromPreviousMonth(mes);
                  if (count > 0) {
                    toast.success(`${count} estimativa(s) copiada(s) do mês anterior!`);
                  } else {
                    toast.info("Nenhuma estimativa encontrada no mês anterior.");
                  }
                } catch {
                  toast.error("Erro ao copiar estimativas do mês anterior.");
                } finally {
                  setCopyingPlan(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-accent disabled:opacity-50"
            >
              <Copy className="size-3.5 text-muted-foreground" />
              {copyingPlan ? "Copiando..." : "Copiar mês anterior"}
            </button>

            <button
              onClick={() => setPlanOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-accent"
            >
              {planOpen ? "Recolher" : "Expandir"}
              <ChevronDown className={cn("size-3.5 transition-transform", planOpen && "rotate-180")} />
            </button>
          </div>

        </div>
        <Collapsible open={planOpen} onOpenChange={setPlanOpen}>
          <CollapsibleContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <EntradasBlock mes={mes} />
              <CartoesBlock mes={mes} />
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <GastosBlock mes={mes} grupo="essenciais" title="Gastos essenciais" description="Aluguel, contas, mercado…" />
              <GastosBlock mes={mes} grupo="naoEssenciais" title="Gastos não essenciais" description="Lazer, delivery, supérfluos." />
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <DividasBlock mes={mes} />
              <ContribuicoesBlock mes={mes} />
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>

      {/* Movimentações — registro do dia a dia */}
      <div className="mt-6">
        <div className="mb-3 flex items-center gap-2 border-b border-border pb-2">
          <div className="grid size-7 place-items-center rounded-md bg-foreground/5 text-foreground">
            <ArrowDownRight className="size-3.5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold tracking-tight">Movimentações do mês</h2>
            <p className="text-[11px] text-muted-foreground">
              Cada lançamento atualiza os KPIs e os totais "Real" do Planejamento.
            </p>
          </div>
        </div>
        <MovimentacoesBlock
          mes={mes}
          onAdd={() => { setEditing(null); setSheetOpen(true); }}
          onEdit={(t) => { setEditing(t); setSheetOpen(true); }}
        />
      </div>

      {/* Resumo final + notas */}
      <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SituacaoBlock mes={mes} />
        <NotesBlock mes={mes} />
      </div>

      <TransactionSheet
        mes={mes}
        open={sheetOpen}
        onOpenChange={(o) => {
          setSheetOpen(o);
          if (!o) setEditing(null);
        }}
        editing={editing as (Transaction & { id: string }) | null}
      />

      {/* FAB mobile — respeita a barra de navegação e a safe-area do celular */}
      <button
        onClick={() => { setEditing(null); setSheetOpen(true); }}
        className="fixed right-4 z-30 grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 transition-transform hover:scale-105 md:hidden"
        style={{ bottom: "calc(5rem + env(safe-area-inset-bottom))" }}
        aria-label="Novo lançamento"
      >
        <Plus className="size-6" />
      </button>

      {/* nota local no rodapé */}
      {hasNoActivity && !hasNoCats && (
        <p className="mt-8 text-center text-xs text-muted-foreground">
          Dica: comece definindo o <strong>estimado</strong> de cada categoria no Planejamento e
          depois lance suas movimentações conforme acontecem.
        </p>
      )}
    </AppShell>
  );
}

function SaldoInicialCard({
  mes,
  summary,
}: {
  mes: MonthKey;
  summary: ReturnType<typeof monthSummary>;
}) {
  const { state, patchMonth } = useFinance();
  const md = state.meses[mes];
  const [editando, setEditando] = useState(false);
  const [valorTexto, setValorTexto] = useState("");

  const anoAtual = state.ano;
  const prevPeriod = adjacentPeriod(anoAtual, mes, -1);
  const prevMonthData = prevPeriod.year === anoAtual ? state.meses[prevPeriod.month] : null;
  const prevSummary = prevMonthData ? monthSummary(state, prevPeriod.month) : null;
  const prevSaldoFinal = prevSummary != null
    ? (prevMonthData?.saldoInicial ?? 0) + prevSummary.saldoReal
    : null;

  const salvar = () => {
  const raw = valorTexto.trim().replace(/\./g, "").replace(",", ".");
  const num = Number(raw);
  const val = Number.isFinite(num) ? Math.round(num * 100) / 100 : null;
  patchMonth(mes, { saldoInicial: val != null && val > 0 ? val : null });
  setEditando(false);
};

  const usarAnterior = () => {
    if (prevSaldoFinal !== null) {
      patchMonth(mes, { saldoInicial: prevSaldoFinal });
      toast.success(`Saldo de ${formatBRL(prevSaldoFinal)} transportado de ${prevPeriod.month}!`);
    }
  };

  const limpar = () => {
    patchMonth(mes, { saldoInicial: null });
    setEditando(false);
  };

  const informado = md.saldoInicial != null;

  return (
    <div id="saldo-inicial" className="mt-4 rounded-xl border border-border bg-card p-3.5 text-xs shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-foreground">Saldo inicial do mês:</span>
          {informado ? (
            <span className="font-mono text-sm font-semibold text-primary">
              {formatBRL(md.saldoInicial ?? 0)}
            </span>
          ) : (
            <span className="text-muted-foreground">Não informado</span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {prevSaldoFinal !== null && !informado && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={usarAnterior}
            >
              Trazer saldo final de {prevPeriod.month} ({formatBRL(prevSaldoFinal)})
            </Button>
          )}

          {!editando && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => {
                setValorTexto(md.saldoInicial != null ? String(md.saldoInicial).replace(".", ",") : "");
                setEditando(true);
              }}
            >
              {informado ? "Alterar" : "Informar saldo"}
            </Button>
          )}
        </div>
      </div>

      {editando && (
        <div className="mt-2.5 flex items-center gap-2 border-t border-border pt-2.5">
          <Input
            type="text"
            placeholder="0,00"
            value={valorTexto}
            onChange={(e) => setValorTexto(e.target.value)}
            className="h-7 w-36 text-xs font-mono"
            autoFocus
          />
          <Button size="sm" className="h-7 text-xs" onClick={salvar}>
            Salvar
          </Button>
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={limpar}>
            Limpar
          </Button>
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setEditando(false)}>
            Cancelar
          </Button>
        </div>
      )}

      {/* Ponte explícita: Saldo Inicial + Entradas − Saídas Reais = Saldo Final */}
      {informado && (
        <div className="mt-2.5 border-t border-dashed border-border pt-2 text-muted-foreground font-mono text-[11px] flex flex-wrap items-center gap-1.5">
          <span>Ponte do caixa:</span>
          <span className="text-foreground">{formatBRL(md.saldoInicial ?? 0)}</span>
          <span>(inicial) +</span>
          <span className="text-[color:var(--color-success)]">{formatBRL(summary.entradaReal)}</span>
          <span>(entradas) −</span>
          <span className="text-destructive">{formatBRL(summary.saidaRealTotal)}</span>
          <span>(saídas) =</span>
          <span className="font-semibold text-foreground underline decoration-primary/40">
            {formatBRL((md.saldoInicial ?? 0) + summary.saldoReal)} (saldo em caixa)
          </span>
        </div>
      )}
    </div>
  );
}
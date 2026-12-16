import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  AlertTriangle,
  Calendar as CalIcon,
  Snowflake,
  Repeat,
  ArrowDownLeft,
  ArrowUpRight,
  Loader2,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useFinance } from "@/lib/finance/store";
import { MONTHS } from "@/lib/finance/types";
import { parcelaDoMes } from "@/lib/finance/debts";
import { formatBRL, uid } from "@/lib/finance/format";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { loadCalendarCommitments } from "@/lib/finance/calendar-api";
import { calendarTotals, isCalendarOverdue, type CalendarBill as Bill } from "@/lib/finance/calendar";

export const Route = createFileRoute("/calendario")({
  head: () => ({
    meta: [
      { property: "og:title", content: "Calendário de Contas · FocoFinanceiro" },
      { property: "og:description", content: "Acompanhe vencimentos e pagamentos no seu calendário financeiro." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Calendário de Contas — FocoFinanceiro" },
      {
        name: "description",
        content:
          "Acompanhe compromissos previstos, entradas, saídas, recorrências e dívidas do mês no FocoFinanceiro.",
      },
    ],
  }),
  component: CalendarioPage,
});

function CalendarioPage() {
  const { state, setState, registrarLancamentoDivida, removerLancamentoDivida } = useFinance();
  const today = new Date();
  const [monthIdx, setMonthIdx] = useState(today.getMonth());
  const [userId, setUserId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) setUserId(data.session?.user.id ?? null);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setUserId((previous) => {
        const next = session?.user.id ?? null;
        if (previous !== next) queryClient.removeQueries({ queryKey: ["calendar-commitments"] });
        return next;
      });
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, [queryClient]);

  const mesKey = MONTHS[monthIdx].key;
  const monthLabel = MONTHS[monthIdx].label;
  const ano = state.ano;
  const mm = String(monthIdx + 1).padStart(2, "0");
  const periodo = `${ano}-${mm}`;
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const commitments = useQuery({
    queryKey: ["calendar-commitments", userId, ano, monthIdx],
    queryFn: () => {
      if (!userId) throw new Error("Faça login para consultar os compromissos.");
      return loadCalendarCommitments(userId, ano, monthIdx);
    },
    enabled: Boolean(userId),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const daysInMonth = new Date(ano, monthIdx + 1, 0).getDate();
  const firstDow = new Date(ano, monthIdx, 1).getDay();
  const isCurrentMonth =
    monthIdx === today.getMonth() && ano === today.getFullYear();

  const bills = useMemo<Bill[]>(() => {
    const out: Bill[] = [];
    for (const r of state.recorrencias) {
      if (!r.ativo || r.tipo !== "saida") continue;
      const dia = Math.min(Math.max(r.diaDoMes || 1, 1), daysInMonth);
      const cat = state.categorias.find((c) => c.id === r.categoriaId)?.nome;
      out.push({
        id: `rec-${r.id}`,
        source: "recorrencia",
        sourceId: r.id,
        nome: r.descricao || cat || "Recorrência",
        valor: r.valor,
        dia,
        pago: r.aplicadoEm.includes(mesKey),
        categoria: cat,
      });
    }
    for (const d of state.snowball) {
      if (d.valorInicial <= 0) continue;
      const pagoNoPeriodo = d.lancamentos
        .filter((l) => l.tipo === "pagamento" && l.dataLancamento.slice(0, 7) === periodo)
        .reduce((a, l) => a + l.valor, 0);
      const pago = pagoNoPeriodo > 0;
      // Se não tem mais saldo e nunca foi pago neste mês, oculta
      if (d.valorAtual <= 0 && !pago) continue;
      const dia = d.dataInicio
        ? Math.min(Math.max(new Date(d.dataInicio).getDate(), 1), daysInMonth)
        : 10;
      // Parcela com vencimento neste mês (regra única em debts.ts). Sem parcela no mês
      // e sem pagamento registrado: não aparece, para não somar R$ 0 nem o saldo da dívida.
      const parcela = parcelaDoMes(d, ano, mesKey);
      if (!pago && parcela <= 0) continue;
      out.push({
        id: `snow-${d.id}`,
        source: "snowball",
        sourceId: d.id,
        nome: d.nome,
        valor: pago ? pagoNoPeriodo : parcela,
        dia,
        pago,
      });
    }
    return [...out, ...(commitments.data ?? [])];
  }, [state, mesKey, periodo, daysInMonth, commitments.data]);

  const billsByDay = useMemo(() => {
    const map = new Map<number, Bill[]>();
    for (const b of bills) {
      const arr = map.get(b.dia) ?? [];
      arr.push(b);
      map.set(b.dia, arr);
    }
    return map;
  }, [bills]);

  const saidas = calendarTotals(bills, "saida");
  const entradas = calendarTotals(bills, "entrada");
  const atrasadas = bills.filter(
    (b) => isCalendarOverdue(b, periodo, todayIso),
  );

  function payBill(b: Bill) {
    if (b.source === "compromisso") return;
    if (b.source === "snowball") {
      const debt = state.snowball.find((d) => d.id === b.sourceId);
      if (!debt) return;
      const parcela = parcelaDoMes(debt, ano, mesKey);
      if (parcela <= 0) return;
      registrarLancamentoDivida({ dividaId: debt.id, tipo: "pagamento", valor: parcela, data: `${periodo}-01` });
    } else {
      setState((s) => {
        const r = s.recorrencias.find((x) => x.id === b.sourceId);
        if (!r || r.aplicadoEm.includes(mesKey)) return s;
        const dia = Math.min(Math.max(r.diaDoMes || 1, 1), 28);
        const dd = String(dia).padStart(2, "0");
        const md = s.meses[mesKey];
        const tx = {
          id: uid(),
          data: `${s.ano}-${mm}-${dd}`,
          tipo: r.tipo,
          categoriaId: r.categoriaId,
          descricao: r.descricao,
          valor: r.valor,
          formaPagamento: r.formaPagamento,
          cardId: r.cardId,
          recurrenceId: r.id,
        };
        return {
          ...s,
          recorrencias: s.recorrencias.map((x) =>
            x.id === r.id
              ? { ...x, aplicadoEm: [...x.aplicadoEm, mesKey] }
              : x,
          ),
          meses: {
            ...s.meses,
            [mesKey]: { ...md, transactions: [tx, ...md.transactions] },
          },
        };
      });
    }
  }

  function unpayBill(b: Bill) {
    if (b.source === "compromisso") return;
    if (b.source === "snowball") {
      const debt = state.snowball.find((d) => d.id === b.sourceId);
      if (!debt) return;
      const doPeriodo = debt.lancamentos.filter(
        (l) => l.tipo === "pagamento" && l.dataLancamento.slice(0, 7) === periodo,
      );
      for (const l of doPeriodo) removerLancamentoDivida(l.id);
    } else {
      setState((s) => {
        const md = s.meses[mesKey];
        return {
          ...s,
          recorrencias: s.recorrencias.map((r) =>
            r.id === b.sourceId
              ? { ...r, aplicadoEm: r.aplicadoEm.filter((m) => m !== mesKey) }
              : r,
          ),
          meses: {
            ...s.meses,
            [mesKey]: {
              ...md,
              transactions: md.transactions.filter(
                (t) =>
                  !(
                    t.recurrenceId === b.sourceId &&
                    t.data.startsWith(periodo)
                  ),
              ),
            },
          },
        };
      });
    }
  }

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  return (
    <AppShell>
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Vencimentos
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              Calendário de Contas
            </h1>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Compromissos, recorrências e parcelas de dívidas do mês.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-md border border-border bg-card p-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMonthIdx((i) => Math.max(0, i - 1))}
              disabled={monthIdx === 0}
              aria-label="Mês anterior"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <div className="min-w-[140px] px-3 text-center text-sm font-medium tabular-nums">
              {monthLabel}{" "}
              <span className="text-muted-foreground">{ano}</span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMonthIdx((i) => Math.min(11, i + 1))}
              disabled={monthIdx === 11}
              aria-label="Próximo mês"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section aria-label="Totais de saídas" className="space-y-2">
            <h2 className="text-sm font-semibold text-destructive">Saídas</h2>
            <div className="grid grid-cols-3 gap-2">
              <Kpi label="Total a pagar" value={formatBRL(saidas.total)} />
              <Kpi label="Pago" value={formatBRL(saidas.pago)} tone="success" />
              <Kpi label="Restante" value={formatBRL(saidas.restante)} tone="warning" />
            </div>
          </section>
          <section aria-label="Totais de entradas" className="space-y-2">
            <h2 className="text-sm font-semibold text-success">Entradas</h2>
            <div className="grid grid-cols-3 gap-2">
              <Kpi label="Total a receber" value={formatBRL(entradas.total)} />
              <Kpi label="Recebido" value={formatBRL(entradas.pago)} tone="success" />
              <Kpi label="Restante" value={formatBRL(entradas.restante)} tone="success" />
            </div>
          </section>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span className="text-destructive">● Saída prevista</span>
          <span className="text-success">● Entrada prevista</span>
          <span className="text-destructive">▲ Atrasado</span>
          <span className="line-through">Pago / cancelado</span>
        </div>
        {commitments.isFetching && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Carregando compromissos…</p>}
        {commitments.isError && <div role="alert" className="flex flex-wrap items-center gap-3 border-l-2 border-destructive p-3 text-sm text-destructive">
          <span>Não foi possível carregar os compromissos; os totais podem estar incompletos.</span>
          <Button variant="outline" size="sm" onClick={() => void commitments.refetch()}>Tentar novamente</Button>
        </div>}
        {atrasadas.length > 0 && <div className="max-w-sm">
          <Kpi
            label="Atrasadas"
            value={String(atrasadas.length)}
            sub={
              atrasadas.length > 0
                ? formatBRL(atrasadas.reduce((s, b) => s + b.valor, 0))
                : "tudo em dia"
            }
            tone={atrasadas.length > 0 ? "danger" : "success"}
          />
        </div>}

        {bills.length === 0 ? (
          <div className="rounded-md border border-dashed border-border bg-card p-10 text-center">
            <CalIcon className="mx-auto mb-3 size-8 text-muted-foreground" />
            <p className="text-sm font-medium">Nada agendado nesse mês</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Nenhum compromisso, recorrência ou parcela neste período.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-md border border-border bg-card">
            <div className="grid grid-cols-7 border-b border-border bg-muted/30 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((d) => (
                <div key={d} className="px-2 py-2 text-center">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {cells.map((day, i) => {
                if (day === null) {
                  return (
                    <div
                      key={`b-${i}`}
                      className="min-h-[110px] border-b border-r border-border/40 bg-muted/10"
                    />
                  );
                }
                const dayBills = billsByDay.get(day) ?? [];
                const isToday = isCurrentMonth && day === today.getDate();
                return (
                  <div
                    key={day}
                    className={cn(
                      "min-h-[110px] border-b border-r border-border/40 p-1.5",
                      isToday &&
                        "bg-primary/[0.05] ring-1 ring-inset ring-primary/30",
                    )}
                  >
                    <div
                      className={cn(
                        "mb-1 flex items-center justify-between px-1",
                        isToday && "font-semibold text-primary",
                      )}
                    >
                      <span className="text-xs tabular-nums">{day}</span>
                      {dayBills.length > 0 && (
                        <span className="rounded-full bg-muted px-1.5 text-[9px] tabular-nums text-muted-foreground">
                          {dayBills.length}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1">
                      {dayBills.slice(0, 3).map((b) => {
                        const overdue = isCalendarOverdue(b, periodo, todayIso);
                        const closed = b.pago || b.status === "cancelado";
                        return (
                          <Popover key={b.id}>
                            <PopoverTrigger asChild>
                              <Button variant="ghost"
                                className={cn(
                                  "h-auto min-h-8 w-full flex-col items-start gap-0.5 overflow-hidden whitespace-normal rounded px-1.5 py-1 text-left text-[10.5px] transition-colors",
                                  closed
                                    ? "bg-muted/50 text-muted-foreground opacity-60 line-through"
                                    : overdue
                                      ? "border border-destructive bg-destructive/15 text-destructive hover:bg-destructive/20"
                                      : b.source === "compromisso"
                                        ? b.tipo === "entrada" ? "bg-success/10 text-success hover:bg-success/20" : "bg-destructive/10 text-destructive hover:bg-destructive/20"
                                        : "bg-muted text-foreground hover:bg-muted/80",
                                )}
                                title={`${b.nome} • ${formatBRL(b.valor)}`}
                              >
                                <span className="flex w-full min-w-0 items-center gap-1">
                                {b.source === "compromisso" ? (b.tipo === "entrada" ? <ArrowDownLeft className="size-2.5 shrink-0" /> : <ArrowUpRight className="size-2.5 shrink-0" />) : b.source === "snowball" ? (
                                  <Snowflake className="size-2.5 shrink-0" />
                                ) : (
                                  <Repeat className="size-2.5 shrink-0" />
                                )}
                                <span className="truncate">{b.nome}</span>
                                </span>
                                <span className="w-full break-words text-[10px] tabular-nums">{formatBRL(b.valor)}</span>
                                {overdue && <span className="font-semibold">Atrasado</span>}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-64 p-3" align="start">
                              <BillDetail
                                bill={b}
                                onPay={() => payBill(b)}
                                onUnpay={() => unpayBill(b)}
                                overdue={overdue}
                              />
                            </PopoverContent>
                          </Popover>
                        );
                      })}
                      {dayBills.length > 3 && (
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button variant="ghost" className="h-auto w-full justify-start rounded px-1.5 py-0.5 text-left text-[10px] text-muted-foreground hover:bg-muted">
                              + {dayBills.length - 3} mais
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-72 p-2" align="start">
                            <div className="mb-2 px-1 text-xs font-semibold text-muted-foreground">
                              Dia {day}
                            </div>
                            <div className="space-y-1.5">
                              {dayBills.map((b) => (
                                <div
                                  key={b.id}
                                  className="rounded border border-border p-2"
                                >
                                  <BillDetail
                                    bill={b}
                                    onPay={() => payBill(b)}
                                    onUnpay={() => unpayBill(b)}
                                    overdue={
                                      isCalendarOverdue(b, periodo, todayIso)
                                    }
                                    compact
                                  />
                                </div>
                              ))}
                            </div>
                          </PopoverContent>
                        </Popover>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {atrasadas.length > 0 && (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 p-4">
            <div className="mb-2 flex items-center gap-2 text-sm font-medium text-destructive">
              <AlertTriangle className="size-4" />
              {atrasadas.length} conta(s) atrasada(s)
            </div>
            <ul className="space-y-1 text-xs">
              {atrasadas.map((b) => (
                <li key={b.id} className="flex justify-between">
                  <span>
                    Dia {b.dia} · {b.tipo === "entrada" ? "Entrada" : "Saída"} · {b.nome}
                  </span>
                  <span className="font-medium tabular-nums">
                    {formatBRL(b.valor)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </AppShell>
  );
}

function Kpi({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "success" | "warning" | "danger" | "muted";
}) {
  const toneCls =
    tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning-foreground"
        : tone === "danger"
          ? "text-destructive"
          : "text-foreground";
  return (
    <div className="rounded-md border border-border bg-card p-3">
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
        {label}
      </div>
      <div
        className={cn(
          "mt-1 break-words text-base font-semibold tabular-nums lg:text-xl",
          toneCls,
        )}
      >
        {value}
      </div>
      {sub && (
        <div className="mt-0.5 text-[11px] text-muted-foreground">{sub}</div>
      )}
    </div>
  );
}

function BillDetail({
  bill,
  onPay,
  onUnpay,
  overdue,
  compact,
}: {
  bill: Bill;
  onPay: () => void;
  onUnpay: () => void;
  overdue: boolean;
  compact?: boolean;
}) {
  return (
    <div className="space-y-2">
      {!compact && (
        <div>
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
            {bill.source === "compromisso" ? <CalIcon className="size-3" /> : bill.source === "snowball" ? (
              <Snowflake className="size-3" />
            ) : (
              <Repeat className="size-3" />
            )}
            {bill.source === "compromisso" ? `Compromisso · ${bill.tipo === "entrada" ? "Entrada" : "Saída"}` : bill.source === "snowball" ? "Bola de Neve" : "Recorrência"}
            {bill.categoria && <span>· {bill.categoria}</span>}
          </div>
          <div className="mt-0.5 text-sm font-medium">{bill.nome}</div>
        </div>
      )}
      {compact && <div className="text-xs font-medium">{bill.nome}</div>}
      <div className="flex items-baseline justify-between">
        <span className="text-[10px] text-muted-foreground">Valor</span>
        <span className="text-base font-semibold tabular-nums">
          {formatBRL(bill.valor)}
        </span>
      </div>
      <div className="text-[10px] text-muted-foreground">
        {bill.data ? `Data: ${bill.data.split("-").reverse().join("/")}` : `Vence dia ${bill.dia}`}
        {bill.pago && " · pago"}
        {bill.status === "cancelado" && " · cancelado"}
        {bill.status === "previsto" && !overdue && " · previsto"}
        {!bill.pago && overdue && " · atrasada"}
      </div>
      {bill.source === "compromisso" && <div className="text-xs"><span className="text-muted-foreground">Observação: </span>{bill.observacao || "Sem observação"}</div>}
      {bill.source !== "compromisso" && (bill.pago ? (
        <Button
          size="sm"
          variant="outline"
          className="w-full"
          onClick={onUnpay}
        >
          Desmarcar
        </Button>
      ) : (
        <Button size="sm" className="w-full gap-1.5" onClick={onPay}>
          <Check className="size-3.5" /> Marcar como pago
        </Button>
      ))}
    </div>
  );
}

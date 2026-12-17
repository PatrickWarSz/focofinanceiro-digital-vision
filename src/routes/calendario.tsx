import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  AlertTriangle,
  Calendar as CalIcon,
  Snowflake,
  Repeat,
  CalendarClock,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useFinance } from "@/lib/finance/store";
import { MONTHS, parcelaOf } from "@/lib/finance/types";
import { formatBRL, uid } from "@/lib/finance/format";
import {
  compromissosDoMes,
  estaAtrasada,
  hojeLocalISO,
  type Compromisso,
} from "@/lib/finance/compromissos";
import { listarCompromissosDoMes } from "@/lib/finance/compromissos-api";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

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
          "Veja os vencimentos do mês — recorrências e parcelas de dívidas — e marque como pago em um clique.",
      },
    ],
  }),
  component: CalendarioPage,
});

interface Bill {
  id: string;
  source: "recorrencia" | "snowball" | "compromisso";
  sourceId: string;
  nome: string;
  valor: number;
  dia: number;
  pago: boolean;
  categoria?: string;
  /** Só compromissos: entrada prevista (não conta como conta a pagar). */
  tipo?: "entrada" | "saida";
  /** Só compromissos: previsto com vencimento passado (vale também em meses anteriores). */
  atrasado?: boolean;
  observacao?: string | null;
}

function CalendarioPage() {
  const { state, setState, registrarLancamentoDivida, removerLancamentoDivida } = useFinance();
  const today = new Date();
  const [monthIdx, setMonthIdx] = useState(today.getMonth());

  const mesKey = MONTHS[monthIdx].key;
  const monthLabel = MONTHS[monthIdx].label;
  const ano = state.ano;
  const mm = String(monthIdx + 1).padStart(2, "0");
  const periodo = `${ano}-${mm}`;

  const daysInMonth = new Date(ano, monthIdx + 1, 0).getDate();
  const firstDow = new Date(ano, monthIdx, 1).getDay();
  const isCurrentMonth =
    monthIdx === today.getMonth() && ano === today.getFullYear();

  // Compromissos previstos (cheques, boletos, entradas combinadas): vêm da
  // tabela finan_compromissos e são somente leitura aqui — a baixa é feita
  // quando o pagamento/recebimento é lançado (pelo assistente ou à mão).
  const [compromissos, setCompromissos] = useState<Compromisso[]>([]);
  useEffect(() => {
    let vivo = true;
    listarCompromissosDoMes(periodo).then((lista) => {
      if (vivo) setCompromissos(lista);
    });
    return () => {
      vivo = false;
    };
  }, [periodo]);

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
      const parcela = parcelaOf(d);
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
    for (const c of compromissosDoMes(compromissos, periodo, hojeLocalISO())) {
      out.push({
        id: c.id,
        source: "compromisso",
        sourceId: c.sourceId,
        nome: c.nome,
        valor: c.valor,
        dia: Math.min(Math.max(c.dia, 1), daysInMonth),
        pago: c.pago,
        tipo: c.tipo,
        atrasado: c.atrasado,
        observacao: c.observacao,
      });
    }
    return out;
  }, [state, mesKey, periodo, daysInMonth, compromissos]);

  const billsByDay = useMemo(() => {
    const map = new Map<number, Bill[]>();
    for (const b of bills) {
      const arr = map.get(b.dia) ?? [];
      arr.push(b);
      map.set(b.dia, arr);
    }
    return map;
  }, [bills]);

  // Entradas previstas aparecem no calendário, mas não entram nos totais de contas.
  const contas = bills.filter((b) => b.tipo !== "entrada");
  const totalMes = contas.reduce((s, b) => s + b.valor, 0);
  const totalPago = contas.filter((b) => b.pago).reduce((s, b) => s + b.valor, 0);
  const totalPendente = Math.max(0, totalMes - totalPago);
  const atrasadas = contas.filter((b) => estaAtrasada(b, isCurrentMonth, today.getDate()));

  function payBill(b: Bill) {
    if (b.source === "compromisso") return;
    if (b.source === "snowball") {
      const debt = state.snowball.find((d) => d.id === b.sourceId);
      if (!debt) return;
      const parcela = parcelaOf(debt);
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
              Tudo que vence no mês — recorrências, parcelas de dívidas e compromissos
              previstos (cheques, boletos). Clique numa conta pra marcar como paga.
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

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi label="Total do mês" value={formatBRL(totalMes)} />
          <Kpi label="Pago" value={formatBRL(totalPago)} tone="success" />
          <Kpi
            label="A pagar"
            value={formatBRL(totalPendente)}
            tone={totalPendente > 0 ? "warning" : "muted"}
          />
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
        </div>

        {bills.length === 0 ? (
          <div className="rounded-md border border-dashed border-border bg-card p-10 text-center">
            <CalIcon className="mx-auto mb-3 size-8 text-muted-foreground" />
            <p className="text-sm font-medium">Nada agendado nesse mês</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Cadastre uma recorrência ou uma dívida na Bola de Neve (ou peça ao
              seu assistente um compromisso) pra aparecer aqui.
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
                        const overdue = estaAtrasada(b, isCurrentMonth, today.getDate());
                        return (
                          <Popover key={b.id}>
                            <PopoverTrigger asChild>
                              <button
                                className={cn(
                                  "flex w-full items-center gap-1 truncate rounded px-1.5 py-1 text-left text-[10.5px] transition-colors",
                                  b.pago
                                    ? "bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400"
                                    : overdue
                                      ? "bg-destructive/10 text-destructive hover:bg-destructive/15"
                                      : b.tipo === "entrada"
                                        ? "bg-sky-500/10 text-sky-700 hover:bg-sky-500/15 dark:text-sky-400"
                                        : "bg-muted text-foreground hover:bg-muted/80",
                                )}
                                title={`${b.nome} • ${formatBRL(b.valor)}`}
                              >
                                {b.source === "snowball" ? (
                                  <Snowflake className="size-2.5 shrink-0" />
                                ) : b.source === "compromisso" ? (
                                  <CalendarClock className="size-2.5 shrink-0" />
                                ) : (
                                  <Repeat className="size-2.5 shrink-0" />
                                )}
                                <span className="truncate">{b.nome}</span>
                              </button>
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
                            <button className="w-full rounded px-1.5 py-0.5 text-left text-[10px] text-muted-foreground hover:bg-muted">
                              + {dayBills.length - 3} mais
                            </button>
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
                                    overdue={estaAtrasada(b, isCurrentMonth, today.getDate())}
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
                    Dia {b.dia} · {b.nome}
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
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "warning"
        ? "text-amber-600 dark:text-amber-400"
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
          "mt-1 text-xl font-semibold tabular-nums tracking-tight",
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
            {bill.source === "snowball" ? (
              <Snowflake className="size-3" />
            ) : bill.source === "compromisso" ? (
              <CalendarClock className="size-3" />
            ) : (
              <Repeat className="size-3" />
            )}
            {bill.source === "snowball"
              ? "Bola de Neve"
              : bill.source === "compromisso"
                ? bill.tipo === "entrada"
                  ? "Entrada prevista"
                  : "Compromisso previsto"
                : "Recorrência"}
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
        {bill.tipo === "entrada" ? "Previsto para o dia" : "Vence dia"} {bill.dia}
        {bill.pago && (bill.tipo === "entrada" ? " · recebido" : " · pago")}
        {!bill.pago && overdue && " · atrasada"}
      </div>
      {bill.source === "compromisso" ? (
        <p className="rounded bg-muted/50 p-2 text-[10px] leading-snug text-muted-foreground">
          {bill.observacao ? `${bill.observacao}. ` : ""}
          {bill.pago
            ? "Já virou lançamento no mês."
            : "Só vira lançamento quando for pago. Avise seu assistente ou lance o pagamento no mês."}
        </p>
      ) : bill.pago ? (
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
      )}
    </div>
  );
}

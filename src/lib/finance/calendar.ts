export interface Compromisso {
  id: string;
  workspace_id: string;
  tipo: "entrada" | "saida";
  nome: string;
  valor: number | string;
  data: string;
  status: "previsto" | "pago" | "cancelado";
  observacao: string | null;
}

export interface CalendarBill {
  id: string;
  source: "recorrencia" | "snowball" | "compromisso";
  sourceId: string;
  nome: string;
  valor: number;
  dia: number;
  pago: boolean;
  categoria?: string;
  tipo?: "entrada" | "saida";
  data?: string;
  status?: Compromisso["status"];
  observacao?: string | null;
}

export function calendarMonthRange(year: number, monthIndex: number) {
  const start = `${year}-${String(monthIndex + 1).padStart(2, "0")}-01`;
  const nextYear = monthIndex === 11 ? year + 1 : year;
  const nextMonth = monthIndex === 11 ? 1 : monthIndex + 2;
  return { start, end: `${nextYear}-${String(nextMonth).padStart(2, "0")}-01` };
}

export function commitmentBills(rows: Compromisso[], workspaceId: string, year: number, monthIndex: number): CalendarBill[] {
  const { start, end } = calendarMonthRange(year, monthIndex);
  return rows
    .filter((row) => row.workspace_id === workspaceId && row.data >= start && row.data < end)
    .map((row) => ({
      id: `comp-${row.id}`, source: "compromisso", sourceId: row.id,
      nome: row.nome, valor: Number(row.valor), dia: Number(row.data.slice(8, 10)),
      pago: row.status === "pago", tipo: row.tipo, data: row.data,
      status: row.status, observacao: row.observacao,
    }));
}

export function isCalendarOverdue(bill: CalendarBill, period: string, today: string) {
  if (bill.pago || bill.status === "cancelado") return false;
  const date = bill.data ?? `${period}-${String(bill.dia).padStart(2, "0")}`;
  return date < today;
}

export function calendarTotals(bills: CalendarBill[], tipo: "entrada" | "saida") {
  // Compromissos encerrados são apenas históricos: não somam novamente os lançamentos reais.
  const included = bills.filter((bill) => (bill.tipo ?? "saida") === tipo &&
    (bill.source !== "compromisso" || bill.status === "previsto"));
  const sum = (items: CalendarBill[]) => items.reduce((total, bill) => total + Math.round(bill.valor * 100), 0) / 100;
  return { total: sum(included), pago: sum(included.filter((bill) => bill.pago)), restante: sum(included.filter((bill) => !bill.pago)) };
}
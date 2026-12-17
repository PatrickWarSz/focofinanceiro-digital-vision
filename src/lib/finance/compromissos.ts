// Compromissos previstos (cheques, boletos, entradas combinadas) vistos pelo
// calendário. Funções puras: sem React e sem Supabase.

export interface Compromisso {
  id: string;
  tipo: "entrada" | "saida";
  nome: string;
  valor: number;
  data: string; // AAAA-MM-DD
  status: "previsto" | "pago" | "cancelado";
  observacao: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

export const mapCompromisso = (r: Row): Compromisso => ({
  id: r.id,
  tipo: r.tipo === "entrada" ? "entrada" : "saida",
  nome: r.nome,
  valor: Number(r.valor),
  data: String(r.data).slice(0, 10),
  status: r.status === "pago" ? "pago" : r.status === "cancelado" ? "cancelado" : "previsto",
  observacao: r.observacao ?? null,
});

/** Item pronto para o calendário (mesmo formato das demais contas). */
export interface CompromissoNoCalendario {
  id: string;
  source: "compromisso";
  sourceId: string;
  nome: string;
  valor: number;
  dia: number;
  pago: boolean;
  tipo: "entrada" | "saida";
  /** Previsto com vencimento passado (só vale para saídas). */
  atrasado: boolean;
  observacao: string | null;
}

/**
 * Compromissos de um mês (periodo = "AAAA-MM") no formato do calendário.
 * Cancelados não aparecem. `hoje` = "AAAA-MM-DD" (horário local do usuário).
 */
export function compromissosDoMes(
  lista: Compromisso[],
  periodo: string,
  hoje: string,
): CompromissoNoCalendario[] {
  return lista
    .filter((c) => c.status !== "cancelado" && c.data.slice(0, 7) === periodo)
    .map((c) => ({
      id: `cmp-${c.id}`,
      source: "compromisso" as const,
      sourceId: c.id,
      nome: c.nome,
      valor: c.valor,
      dia: Number(c.data.slice(8, 10)),
      pago: c.status === "pago",
      tipo: c.tipo,
      atrasado: c.status === "previsto" && c.tipo === "saida" && c.data < hoje,
      observacao: c.observacao,
    }))
    .sort((a, b) => a.dia - b.dia || a.nome.localeCompare(b.nome));
}

/** Primeiro dia do mês seguinte ("AAAA-MM" → "AAAA-MM-01"), com virada de ano. */
export function inicioDoProximoMes(periodo: string): string {
  const [a, m] = periodo.split("-").map(Number);
  return m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, "0")}-01`;
}

/** Hoje como "AAAA-MM-DD" no fuso do aparelho. */
export function hojeLocalISO(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** O mínimo que o calendário precisa saber de uma conta para decidir se está atrasada. */
export interface ContaDoCalendario {
  pago: boolean;
  dia: number;
  tipo?: "entrada" | "saida";
  atrasado?: boolean;
}

/**
 * Atrasada: compromisso previsto vencido (vale em qualquer mês, já calculado em
 * `atrasado`) ou, nas demais contas, vencida dentro do mês corrente.
 * Entrada prevista nunca é "atrasada".
 */
export function estaAtrasada(b: ContaDoCalendario, isCurrentMonth: boolean, diaHoje: number): boolean {
  if (b.pago) return false;
  if (b.tipo === "entrada") return false;
  if (b.atrasado !== undefined) return b.atrasado;
  return isCurrentMonth && b.dia < diaHoje;
}

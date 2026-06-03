export type MonthKey =
  | "JAN" | "FEV" | "MAR" | "ABR" | "MAI" | "JUN"
  | "JUL" | "AGO" | "SET" | "OUT" | "NOV" | "DEZ";

export const MONTHS: { key: MonthKey; label: string; short: string }[] = [
  { key: "JAN", label: "Janeiro", short: "Jan" },
  { key: "FEV", label: "Fevereiro", short: "Fev" },
  { key: "MAR", label: "Março", short: "Mar" },
  { key: "ABR", label: "Abril", short: "Abr" },
  { key: "MAI", label: "Maio", short: "Mai" },
  { key: "JUN", label: "Junho", short: "Jun" },
  { key: "JUL", label: "Julho", short: "Jul" },
  { key: "AGO", label: "Agosto", short: "Ago" },
  { key: "SET", label: "Setembro", short: "Set" },
  { key: "OUT", label: "Outubro", short: "Out" },
  { key: "NOV", label: "Novembro", short: "Nov" },
  { key: "DEZ", label: "Dezembro", short: "Dez" },
];

export type CategoryGroup =
  | "entrada"
  | "essencial"
  | "nao_essencial"
  | "pagamento"
  | "contribuicao";

export interface Category {
  id: string;
  nome: string;
  grupo: CategoryGroup;
}

export interface Card {
  id: string;
  nome: string;
  /** Saldo inicial da fatura por mês (compras anteriores). */
  faturaInicial: Partial<Record<MonthKey, number>>;
}

export interface EstimateRow {
  categoriaId: string;
  estimado: number;
}

export interface CardInvoice {
  cardId: string;
  valorPago: number;
}

export interface Debt {
  id: string;
  nome: string;
  data?: string;
  estimado: number;
  valorPago: number;
}

export interface Contribution {
  id: string;
  categoriaId: string;
  nome: string;
  estimado: number;
  valorPosto: number;
}

export interface Transaction {
  id: string;
  data: string; // ISO yyyy-mm-dd
  tipo: "entrada" | "saida";
  categoriaId: string;
  descricao: string;
  valor: number;
  formaPagamento: string; // "Pix" | "Dinheiro" | "Boleto" | "Débito" | cardId
  cardId?: string; // se forma = cartão
  parcelas?: number;
  proxMes?: boolean;
}

export interface MonthData {
  entradas: EstimateRow[]; // categorias de entrada com estimado
  essenciais: EstimateRow[];
  naoEssenciais: EstimateRow[];
  invoices: CardInvoice[]; // valorPago por cartão neste mês
  debts: Debt[];
  contributions: Contribution[];
  transactions: Transaction[];
  notas?: string;
}

export interface FinanceState {
  categorias: Category[];
  cartoes: Card[];
  ano: number;
  meses: Record<MonthKey, MonthData>;
}

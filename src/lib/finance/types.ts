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

/** Paleta de cores para categorias (pré-definida). */
export const CATEGORY_COLORS = [
  "#2563EB", // azul
  "#10B981", // verde
  "#F59E0B", // âmbar
  "#EF4444", // vermelho
  "#8B5CF6", // roxo
  "#EC4899", // rosa
  "#14B8A6", // teal
  "#F97316", // laranja
  "#64748B", // slate
  "#0EA5E9", // sky
] as const;

/**
 * Categorias padrão sugeridas ao usuário (podem ser removidas/editadas).
 * Base: material "Exemplos de Gastos" + práticas comuns de educação
 * financeira (orçamento 50/30/20, custo fixo x variável).
 */
export const DEFAULT_ESSENCIAIS: string[] = [
  // Moradia
  "Aluguel",
  "Prestação da casa (financiamento)",
  "Condomínio",
  "IPTU",
  "Luz",
  "Água",
  "Gás",
  "Internet",
  "Telefone / Celular",
  "Manutenção da casa",
  // Alimentação e cuidados
  "Alimentação",
  "Mercado",
  "Higiene e limpeza",
  // Saúde
  "Plano de saúde",
  "Saúde (exames, medicamentos, consultas)",
  "Odontologia",
  // Transporte
  "Seguro carro",
  "IPVA / Licenciamento",
  "Transporte",
  "Gasolina",
  // Educação
  "Faculdade",
  "Escola",
  // Família e obrigações
  "Pensão / Ajuda familiar",
  "Creche / Babá",
  "Impostos e taxas",
  "Seguro de vida",
  "Previdência / INSS",
  "Parcelas de dívidas e empréstimos",
];

export const DEFAULT_NAO_ESSENCIAIS: string[] = [
  "Lazer (cinema, restaurante)",
  "iFood / Delivery",
  "Streaming (Netflix, Spotify)",
  "Assinaturas e apps",
  "Roupas",
  "Calçados",
  "Maquiagens",
  "Acessórios",
  "Livros",
  "Presentes",
  "Cursos",
  "Manutenção do carro",
  "Doações",
  "Eletrônicos",
  "Decoração pra casa",
  "Uber / Táxi",
  "Ingressos para eventos",
  "Compras em aplicativos",
  "Pessoal (salão, manicure, skin care)",
  "Academia / Esportes",
  "Viagens e passeios",
  "Bares e happy hour",
  "Cafeteria / Lanches fora",
  "Jogos e hobbies",
  "Pets (petiscos, banho e tosa)",
  "Bebidas e cigarro",
  "Festas e comemorações",
  "Compras por impulso",
];

export interface Category {
  id: string;
  nome: string;
  grupo: CategoryGroup;
  cor?: string;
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
  formaPagamento: string;
  cardId?: string;
  /** Se for uma saída de aporte, aponta pra meta que recebeu o valor. */
  goalId?: string;
  /** Se for uma saída de pagamento, aponta pra dívida da Bola de Neve. */
  snowballDebtId?: string;
  parcelas?: number;
  proxMes?: boolean;
  /** Gerada por recorrência (id da regra). */
  recurrenceId?: string;
}

/** Regra de lançamento recorrente — repete todo mês. */
export interface Recurrence {
  id: string;
  ativo: boolean;
  tipo: "entrada" | "saida";
  categoriaId: string;
  descricao: string;
  valor: number;
  diaDoMes: number; // 1-28
  formaPagamento: string;
  cardId?: string;
  /** Lista de meses em que já foi aplicada. */
  aplicadoEm: MonthKey[];
}

/** Meta de longo prazo (independente do mês). */
export interface Goal {
  id: string;
  nome: string;
  alvo: number;
  guardado: number;
  prazo?: string;
  cor?: string;
  descricao?: string;
  /** Quanto pretende guardar por mês — usado pra projetar em quantos meses bate a meta. */
  contribuicaoMensal?: number;
}

export interface MonthData {
  entradas: EstimateRow[];
  essenciais: EstimateRow[];
  naoEssenciais: EstimateRow[];
  invoices: CardInvoice[];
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
  recorrencias: Recurrence[];
  metas: Goal[];
  snowball: SnowballDebt[];
}

/**
 * Um movimento no livro-razão da dívida. Pagamento reduz, ajuste_aumento
 * soma (juros, atraso, nova compra), ajuste_reducao soma a favor (acordo,
 * desconto). Nada é sobrescrito: o histórico é imutável.
 */
export type DebtLedgerKind = "pagamento" | "ajuste_aumento" | "ajuste_reducao";

export interface DebtLedgerEntry {
  id: string;
  dividaId: string;
  tipo: DebtLedgerKind;
  valor: number;
  /** Parcela esperada no momento do lançamento (estimado vs. real). */
  valorEsperado?: number;
  data: string; // ISO yyyy-mm-dd
  observacao?: string;
  /** Saída correspondente em finan_transacoes — o dinheiro real. */
  transacaoId?: string;
  origem?: string;
}

/**
 * Dívida no método "Bola de Neve" — entidade global (não por mês).
 * `valorAtual` é cache derivado dos lançamentos (calculado no banco).
 */
export interface SnowballDebt {
  id: string;
  nome: string;
  valorInicial: number;
  valorAtual: number;
  /** Prazo total em meses (referência da planilha: "por quantos meses vai pagar"). */
  prazoMeses: number;
  /** Parcela mínima mensal (fallback quando não há prazo). */
  minMensal: number;
  dataInicio?: string; // ISO yyyy-mm-dd
  /** Derivado dos lançamentos: chave "YYYY-MM" → total pago no mês. */
  pagamentos: Record<string, number>;
  /** Livro-razão completo da dívida. */
  lancamentos: DebtLedgerEntry[];
  cor?: string;
  notas?: string;
}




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

/**
 * Painel de Decisão: itens que competem pelo dinheiro do mês — necessidades,
 * necessidades preventivas (evitam um problema maior se resolvidas logo, ex.:
 * manutenção de carro) e desejos. Ajuda a decidir prioridade sem o app decidir
 * pela pessoa: mostra custo + risco de adiar lado a lado.
 */
export type TipoItemDecisao = "necessidade" | "necessidade_preventiva" | "desejo";
export type RiscoDeAdiar = "baixo" | "medio" | "alto";

export const TIPO_ITEM_DECISAO_LABEL: Record<TipoItemDecisao, string> = {
  necessidade: "Necessidade",
  necessidade_preventiva: "Necessidade preventiva",
  desejo: "Desejo",
};

export const RISCO_DE_ADIAR_LABEL: Record<RiscoDeAdiar, string> = {
  baixo: "Baixo",
  medio: "Médio",
  alto: "Alto",
};

export interface ItemDecisao {
  id: string;
  titulo: string;
  tipo: TipoItemDecisao;
  custoEstimado: number;
  riscoDeAdiar: RiscoDeAdiar;
  /** Liga este item a uma dívida específica da Bola de Neve, se fizer sentido. */
  dividaId?: string;
  notas?: string;
  resolvido: boolean;
  resolvidoEm?: string;
  criadoEm: string;
  atualizadoEm: string;
}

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
  diaFechamento?: number | null;
  diaVencimento?: number | null;
  limite?: number | null;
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
  /** Status da transação: 'realizado' ou 'previsto' (parcela futura) */
  status?: "realizado" | "previsto";
  /** Vínculo entre todas as parcelas do mesmo grupo */
  grupoParcelamentoId?: string;
  parcelaAtual?: number;
  totalParcelas?: number;
  valorTotalParcelamento?: number;
  /** Gerada por recorrência (id da regra). */
  recurrenceId?: string;
  /** Observação livre (preenchida por integrações; a tela ainda não edita). */
  observacao?: string;
  /** Origem do lançamento: manual, agente, importação… */
  origem?: string;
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
  contributions: Contribution[];
  transactions: Transaction[];
  notas?: string;
  saldoInicial?: number | null;
}


/**
 * Transferência entre contas do próprio usuário (ex.: Asaas -> Itaú). É NEUTRA: fica numa
 * tabela separada dos lançamentos e nenhum cálculo (entradas, saídas, donut, saldo, fatura)
 * a enxerga. Só aparece na lista de movimentações do mês.
 */
export interface Transferencia {
  id: string;
  data: string; // AAAA-MM-DD
  valor: number;
  contaOrigem: string;
  contaDestino: string;
  descricao?: string;
  observacao?: string;
  /** "manual" (tela) ou "agente" (assistente). */
  origem?: string;
}

export interface FinanceState {
  categorias: Category[];
  cartoes: Card[];
  ano: number;
  meses: Record<MonthKey, MonthData>;
  recorrencias: Recurrence[];
  metas: Goal[];
  snowball: SnowballDebt[];
  /** Opcional: estados antigos (cópia offline, testes) não têm este campo. */
  transferencias?: Transferencia[];
}

/**
 * Lançamento no livro-razão da dívida (Bola de Neve). Cada pagamento, cada
 * aumento por juros/atraso e cada redução negociada vira um evento — nunca
 * um número sobrescrito. "pagamento" também gera uma transação real em
 * finan_transacoes (transacaoId), então entra no fluxo de caixa do mês.
 */
export interface DividaLancamento {
  id: string;
  dividaId: string;
  tipo: "pagamento" | "ajuste_aumento" | "ajuste_reducao";
  valor: number;
  /** Parcela estimada no momento do lançamento — pra comparar Estimado x Real. */
  valorEsperado?: number;
  dataLancamento: string; // ISO yyyy-mm-dd
  observacao?: string;
  transacaoId?: string;
  criadoEm: string;
}

/**
 * Dívida no método "Bola de Neve" — entidade global (não por mês).
 * O saldo (valorAtual) é derivado do livro-razão de lançamentos, não editado
 * diretamente pelo cliente.
 */
export type TipoCredor = "cartao" | "emprestimo" | "financiamento" | "pessoa" | "loja";

export const TIPO_CREDOR_LABEL: Record<TipoCredor, string> = {
  cartao: "Cartão de crédito",
  emprestimo: "Empréstimo",
  financiamento: "Financiamento",
  pessoa: "Pessoa física",
  loja: "Loja / crediário",
};

export interface SnowballDebt {
  id: string;
  nome: string;
  valorInicial: number;
  valorAtual: number;
  /** Prazo total em meses (referência da planilha: "por quantos meses vai pagar").
   * Pode ficar vazio no cadastro rápido — ver `aOrganizar`. */
  prazoMeses: number | null;
  /** Parcela mínima mensal (fallback quando não há prazo). */
  minMensal: number | null;
  dataInicio?: string; // ISO yyyy-mm-dd
  /** Histórico de pagamentos e ajustes — fonte da verdade do saldo. */
  lancamentos: DividaLancamento[];
  /** @deprecated legado do modelo anterior (JSONB "YYYY-MM" → valor). Mantido só
   * pra não quebrar leituras antigas; novas escritas usam `lancamentos`. */
  pagamentos: Record<string, number>;
  cor?: string;
  notas?: string;

  /** Banco, loja ou pessoa a quem se deve — ex.: "Nubank", "Zé (pessoa física)". */
  credor?: string;
  tipoCredor?: TipoCredor;
  /** Juros ao mês (%), opcional — habilita o comparador de estratégia (avalanche). */
  taxaJurosMensal?: number;
  /** Está no CPF negativado (Serasa/SPC). */
  negativada?: boolean;
  /** Há um acordo em andamento (desconto tipo Serasa Limpa Nome). */
  emNegociacao?: boolean;
  /** Valor combinado no acordo, quando menor que valorAtual. */
  valorNegociado?: number;
  /** Prazo pra não perder o desconto do acordo. */
  dataLimiteAcordo?: string; // ISO yyyy-mm-dd
  /** Cadastro rápido: só nome+valor foram informados, resto pendente. */
  aOrganizar?: boolean;
}

/**
 * Valor da parcela do PLANO de uma dívida da Bola de Neve (não diz em que mês ela vence):
 * - Só gera valor se houver prazo/parcelamento formal OU valor mínimo mensal acordado explicitamente.
 * - NUNCA usa o saldo total da dívida como parcela padrão.
 * Para saber quanto entra no estimado de um mês, use `parcelaDoMes` (debts.ts).
 */
export function parcelaOf(d: Pick<SnowballDebt, "valorInicial" | "prazoMeses" | "minMensal" | "aOrganizar">): number {
  if (d.aOrganizar) return 0;
  if (d.prazoMeses && d.prazoMeses > 0) return d.valorInicial / d.prazoMeses;
  if (d.minMensal && d.minMensal > 0) return d.minMensal;
  return 0;
}



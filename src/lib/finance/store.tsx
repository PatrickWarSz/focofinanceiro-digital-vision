import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { parcelaOf } from "./types";
import type {
  Category,
  Card,
  FinanceState,
  MonthData,
  MonthKey,
  Transaction,
  Transferencia,
  Contribution,
  Recurrence,
  Goal,
  SnowballDebt,
  DividaLancamento,
} from "./types";
import { planejarNovoTotalPago, possiveisPagamentosJaLancados } from "./faturas";
import { formatBRL } from "./format";
import { MONTHS } from "./types";
import { TAMANHO_SEMENTE_ANTIGA_DO_BANCO, sementeFaltante } from "./categorias-padrao";
import { periodoKey, numberToMonthKey } from "./monthMap";
import { monthSummary, cardInvoiceAtual } from "./summary";
import {
  getMyWorkspaceId,
  ensureCategoriasSeeded,
  loadFinanceState,
  loadMonthEstimates,
  dividaLancamentosApi,
  transferenciasApi,
  pagamentosFaturaApi,
  categoriasTelaApi,
  resetAllCloud,
  type DividaLancamentoRow,
} from "./api";
// As gravações passam pela fila offline: mesma assinatura das funções da API,
// mas o que volta é uma operação serializável que o outbox envia quando dá.
import {
  qCategorias as categoriasApi,
  qCartoes as cartoesApi,
  qMes as mesApi,
  qTransacoes as transacoesApi,
  qContribuicoes as contribuicoesApi,
  qRecorrencias as recorrenciasApi,
  qMetas as metasApi,
  qSnowball as snowballApi,
  enqueueOp,
  isQueuedOp,
  startOutbox,
  hasPendingOps,
  drainOutbox,
} from "@/lib/offline/outbox";
import { loadSnapshot, saveSnapshot } from "@/lib/offline/snapshot";
import { adjacentPeriod, validFinanceYear } from "./year";
import { buildCopiedPlan, type EstimateGroups } from "./copyPlan";
import { generateInstallments } from "./installments";


/** Converte a linha crua do razão (snake_case do banco) no modelo do app. */
function toLancamento(row: DividaLancamentoRow): DividaLancamento {
  return {
    id: row.id,
    dividaId: row.divida_id,
    tipo: row.tipo as DividaLancamento["tipo"],
    valor: Number(row.valor),
    valorEsperado: row.valor_esperado != null ? Number(row.valor_esperado) : undefined,
    dataLancamento: row.data_lancamento,
    observacao: row.observacao ?? undefined,
    transacaoId: row.transacao_id ?? undefined,
    criadoEm: row.criado_em,
  };
}

/** Espelha a fórmula usada nas RPCs finan_registrar_lancamento_divida / finan_remover_lancamento_divida. */
function recomputeSnowballSaldo(
  d: SnowballDebt,
  lancamentos: DividaLancamento[],
): Pick<SnowballDebt, "lancamentos" | "valorAtual"> {
  const totalPago = lancamentos
    .filter((l) => l.tipo === "pagamento")
    .reduce((a, l) => a + l.valor, 0);
  const totalAumento = lancamentos
    .filter((l) => l.tipo === "ajuste_aumento")
    .reduce((a, l) => a + l.valor, 0);
  const totalReducao = lancamentos
    .filter((l) => l.tipo === "ajuste_reducao")
    .reduce((a, l) => a + l.valor, 0);
  return {
    lancamentos,
    valorAtual: Math.max(0, d.valorInicial - totalPago + totalAumento - totalReducao),
  };
}

function emptyMonth(): MonthData {
  return {
    entradas: [],
    essenciais: [],
    naoEssenciais: [],
    invoices: [],
    contributions: [],
    transactions: [],
    notas: "",
    saldoInicial: null,
  };
}


function skeletonState(ano = new Date().getFullYear()): FinanceState {
  const meses = {} as Record<MonthKey, MonthData>;
  for (const m of MONTHS) meses[m.key] = emptyMonth();
  return {
    categorias: [],
    cartoes: [],
    ano,
    meses,
    recorrencias: [],
    metas: [],
    snowball: [],
  };
}

/**
 * Completa a semente enxuta (essenciais e não essenciais) só em conta NOVA: a função do banco
 * (finan_seed_categorias_padrao) já cria a base e aqui entra o que faltar, comparando pelo
 * nome-base (sem acento, caixa nem texto entre parênteses, a mesma chave de duplicidade da API).
 * Roda uma vez por workspace e dispositivo (flag em localStorage), então exclusões feitas pelo
 * usuário depois são respeitadas. Conta que já tem mais categorias do que a semente antiga do
 * banco criava é considerada personalizada e NÃO recebe nada (nem em outro dispositivo).
 */
async function seedDefaultCategoriasIfNeeded(
  workspaceId: string,
  loaded: FinanceState,
): Promise<Category[]> {
  const extras: Category[] = [];
  if (loaded.categorias.length > TAMANHO_SEMENTE_ANTIGA_DO_BANCO) return extras;
  const groups: { grupo: Category["grupo"]; flag: string }[] = [
    { grupo: "essencial", flag: `finan_seed_essenciais_v2_${workspaceId}` },
    { grupo: "nao_essencial", flag: `finan_seed_nao_essenciais_v2_${workspaceId}` },
  ];
  for (const g of groups) {
    if (typeof localStorage !== "undefined" && localStorage.getItem(g.flag)) continue;
    for (const nome of sementeFaltante(g.grupo, [...loaded.categorias, ...extras])) {
      const id = crypto.randomUUID();
      extras.push({ id, nome, grupo: g.grupo });
      sync(categoriasApi.insert(id, nome, g.grupo), "seedDefault");
    }
    try {
      localStorage.setItem(g.flag, "1");
    } catch {
      /* noop */
    }
  }
  return extras;
}

/** Roda uma escrita no Supabase em background; nunca deixa a UI travada ou quebrada. */
function sync(promise: PromiseLike<{ error: unknown } | unknown> | unknown, label: string) {
  // Operação da fila offline: guarda no aparelho e envia quando houver rede.
  if (isQueuedOp(promise)) {
    enqueueOp(promise, label);
    return;
  }
  Promise.resolve(promise as PromiseLike<unknown>)
    .then((res) => {
      const err = (res as { error?: unknown })?.error;
      if (err) {
        console.error(`[finance/sync] ${label}`, err);
        toast.error("Não foi possível salvar. Verifique sua conexão.");
      }
    })
    .catch((err) => {
      console.error(`[finance/sync] ${label}`, err);
      toast.error("Não foi possível salvar. Verifique sua conexão.");
    });
}

export type ResultadoAcaoCategoria = { ok: true } | { ok: false; mensagem: string };
export interface UsoCategoria {
  lancamentos: number;
  compromissos: number;
  recorrencias: number;
}

interface Ctx {
  state: FinanceState;
  setState: (updater: (s: FinanceState) => FinanceState) => void;
  loading: boolean;
  selectYear: (ano: number) => Promise<void>;

  // Categorias
  addCategoria: (nome: string, grupo: Category["grupo"]) => void;
  /** Retorna o id da categoria com esse nome (cria se não existir). */
  ensureCategoria: (nome: string, grupo: Category["grupo"]) => string;

  updateCategoria: (id: string, patch: Partial<Category>) => void;
  removeCategoria: (id: string) => void;
  /** Criar, renomear e apagar categoria com as regras da integração (mesma mensagem de recusa). */
  criarCategoria: (nome: string, grupo: Category["grupo"]) => Promise<ResultadoAcaoCategoria>;
  renomearCategoria: (id: string, nome: string) => Promise<ResultadoAcaoCategoria>;
  /** Quanto a categoria é usada (null se o banco ainda não tem a função: migração não rodada). */
  usoDaCategoria: (id: string) => Promise<UsoCategoria | null>;
  apagarCategoria: (id: string, destinoId?: string | null) => Promise<ResultadoAcaoCategoria>;

  // Cartões
  addCartao: (
    nome: string,
    opts?: { diaFechamento?: number | null; diaVencimento?: number | null; limite?: number | null },
  ) => void;
  updateCartao: (id: string, patch: Partial<Card>) => void;
  removeCartao: (id: string) => void;
  setFaturaInicial: (cardId: string, mes: MonthKey, valor: number) => void;

  // Mês
  patchMonth: (mes: MonthKey, patch: Partial<MonthData>) => void;
  setEstimado: (
    mes: MonthKey,
    grupo: "entradas" | "essenciais" | "naoEssenciais",
    categoriaId: string,
    estimado: number,
  ) => void;
  /** Digita o NOVO TOTAL pago da fatura do mês (soma de tudo: valor antigo + pagamentos registrados). */
  setInvoicePago: (mes: MonthKey, cardId: string, valor: number) => void;
  /** Apaga um pagamento de fatura registrado (desfaz o "pago" e a saída do mês). */
  removePagamentoFatura: (mes: MonthKey, cardId: string, pagamentoId: string) => Promise<boolean>;

  // Transações
  addTransaction: (mes: MonthKey, t: Omit<Transaction, "id">) => void;
  updateTransaction: (mes: MonthKey, id: string, patch: Partial<Transaction>) => void;
  removeTransaction: (mes: MonthKey, id: string, modo?: "apenasEsta" | "todasFuturas") => void;

  // Transferências entre contas próprias (neutras). Devolvem false se não conseguiu salvar.
  addTransferencia: (t: Omit<Transferencia, "id" | "origem">) => Promise<boolean>;
  removeTransferencia: (id: string) => Promise<boolean>;

  // Contribuições
  addContribution: (mes: MonthKey, c: Omit<Contribution, "id">) => void;
  updateContribution: (mes: MonthKey, id: string, patch: Partial<Contribution>) => void;
  removeContribution: (mes: MonthKey, id: string) => void;

  // Recorrências
  addRecurrence: (r: Omit<Recurrence, "id" | "aplicadoEm">) => void;
  updateRecurrence: (id: string, patch: Partial<Recurrence>) => void;
  removeRecurrence: (id: string) => void;
  applyRecurrences: (mes: MonthKey) => number;

  // Metas
  addGoal: (g: Omit<Goal, "id">) => void;
  updateGoal: (id: string, patch: Partial<Goal>) => void;
  removeGoal: (id: string) => void;

  // Bola de Neve (Snowball)
  addSnowball: (d: Omit<SnowballDebt, "id" | "pagamentos" | "lancamentos">) => void;
  updateSnowball: (id: string, patch: Partial<SnowballDebt>) => void;
  removeSnowball: (id: string) => void;
  /** Registra pagamento (gera transação real) ou ajuste (aumento/redução) no livro-razão da dívida. */
  registrarLancamentoDivida: (params: {
    dividaId: string;
    tipo: "pagamento" | "ajuste_aumento" | "ajuste_reducao";
    valor: number;
    data?: string;
    observacao?: string;
  }) => Promise<void>;
  /** Registra pagamento/ajuste no razão da dívida (opcionalmente criando a saída
   * real no extrato quando `categoriaId` é informado). Retorna true se salvou. */
  addDebtLedger: (params: {
    dividaId: string;
    tipo: "pagamento" | "ajuste_aumento" | "ajuste_reducao";
    valor: number;
    data?: string;
    observacao?: string;
    valorEsperado?: number;
    categoriaId?: string;
    formaPagamento?: string;
  }) => Promise<boolean>;
  /** Estorna um lançamento (e a transação vinculada, se houver). */
  removerLancamentoDivida: (lancamentoId: string) => Promise<void>;

  // Plano
  /** Copia apenas estimativas; retorna quantas categorias vieram com valor. */
  copyPlanFromPreviousMonth: (mes: MonthKey) => Promise<number>;

  resetAll: () => void;
  exportJSON: () => string;
  importJSON: (raw: string) => boolean;
}

const FinanceContext = createContext<Ctx | null>(null);

export function FinanceProvider({ children }: { children: ReactNode }) {
  const [state, _setState] = useState<FinanceState>(() => skeletonState());
  const [loading, setLoading] = useState(true);
  const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear());
  const [yearReady, setYearReady] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    try {
      const stored = Number(sessionStorage.getItem(`focofinanceiro:ano:${new Date().getFullYear()}`));
      if (validFinanceYear(stored)) {
        setSelectedYear(stored);
        _setState(skeletonState(stored));
      }
    } catch { /* Storage can be unavailable in private browsing. */ }
    setYearReady(true);
  }, []);

  const selectYear = useCallback(async (ano: number) => {
    if (!validFinanceYear(ano) || ano === stateRef.current.ano) return;
    setLoading(true);
    await saveSnapshot(stateRef.current);
    try {
      sessionStorage.setItem(`focofinanceiro:ano:${new Date().getFullYear()}`, String(ano));
    } catch { /* The selected year still works without storage. */ }
    _setState(skeletonState(ano));
    setSelectedYear(ano);
  }, []);

  // Offline-first: mostra o snapshot local na hora e só depois tenta a nuvem.
  useEffect(() => {
    if (!yearReady) return;
    let cancelled = false;
    startOutbox();

    (async () => {
      const ano = selectedYear;

      const snap = await loadSnapshot(ano);
      if (snap && !cancelled) {
        _setState(snap);
        setLoading(false);
      }

      try {
        const workspaceId = await getMyWorkspaceId();
        if (!workspaceId) {
          // Sem workspace = sem assinatura do módulo (RLS bloqueia tudo).
          // A tela de bloqueio/onboarding é responsabilidade do AuthGuard do SSO.
          if (!cancelled) setLoading(false);
          return;
        }

        // Manda o que ficou pendente antes de reler — senão a nuvem devolveria
        // uma versão sem as alterações feitas offline.
        await drainOutbox();
        if (await hasPendingOps()) {
          if (!cancelled) setLoading(false);
          return;
        }

        await ensureCategoriasSeeded(workspaceId);
        const loaded = await loadFinanceState(ano);
        const extras = await seedDefaultCategoriasIfNeeded(workspaceId, loaded);
        if (extras.length) loaded.categorias = [...loaded.categorias, ...extras];
        if (!cancelled) {
          _setState(loaded);
          setLoading(false);
        }
      } catch (err) {
        // Sem internet: seguimos com o snapshot local (se houver).
        console.warn("[finance] carga da nuvem falhou, usando dados locais", err);
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedYear, yearReady]);

  // Persiste o snapshot local a cada mudança (debounce curto).
  useEffect(() => {
    if (loading) return;
    const t = setTimeout(() => void saveSnapshot(state), 400);
    return () => clearTimeout(t);
  }, [state, loading]);

  const setState: Ctx["setState"] = useCallback((updater) => {
    _setState((s) => updater(s));
  }, []);

  const patchMonth: Ctx["patchMonth"] = useCallback(
    (mes, patch) => {
      _setState((s) => ({
        ...s,
        meses: { ...s.meses, [mes]: { ...s.meses[mes], ...patch } },
      }));
      if ("notas" in patch)
        sync(mesApi.setNotas(state.ano, mes, patch.notas ?? ""), "patchMonth.notas");
      if ("saldoInicial" in patch)
        sync(mesApi.setSaldoInicial(state.ano, mes, patch.saldoInicial ?? null), "patchMonth.saldoInicial");
    },
    [state.ano],
  );


  const addDebtLedger: Ctx["addDebtLedger"] = useCallback(
    async ({
      dividaId,
      tipo,
      valor,
      data,
      observacao,
      valorEsperado,
      categoriaId,
      formaPagamento,
    }) => {
      const { data: res, error } = await dividaLancamentosApi.registrar({
        dividaId,
        tipo,
        valor,
        data,
        observacao,
        valorEsperado,
        categoriaId,
        formaPagamento,
      });
      if (error || !res?.lancamento) {
        toast.error(error?.message ?? "Não foi possível registrar o lançamento.");
        return false;
      }
      const lancamento = toLancamento(res.lancamento);
      _setState((s) => {
        const next: FinanceState = {
          ...s,
          snowball: s.snowball.map((d) =>
            d.id === dividaId
              ? { ...d, ...recomputeSnowballSaldo(d, [...d.lancamentos, lancamento]) }
              : d,
          ),
        };
        // Quando o banco criou a saída real no extrato, espelha localmente
        // pra o mês já refletir o pagamento sem recarregar tudo.
        if (lancamento.transacaoId && categoriaId) {
          const mesKey = numberToMonthKey(Number(lancamento.dataLancamento.slice(5, 7)));
          const md = next.meses[mesKey];
          if (md) {
            const nome = s.snowball.find((d) => d.id === dividaId)?.nome ?? "dívida";
            const tx: Transaction = {
              id: lancamento.transacaoId,
              data: lancamento.dataLancamento,
              tipo: "saida",
              categoriaId,
              descricao: `Pagamento — ${nome}`,
              valor: lancamento.valor,
              formaPagamento: formaPagamento ?? "Pix",
              snowballDebtId: dividaId,
            };
            next.meses = {
              ...next.meses,
              [mesKey]: { ...md, transactions: [tx, ...md.transactions] },
            };
          }
        }
        return next;
      });
      return true;
    },
    [],
  );

  const value: Ctx = useMemo(
    () => ({
      state,
      setState,
      loading,
      selectYear,

      // ---------------- Categorias ----------------
      addCategoria: (nome, grupo) => {
        const id = crypto.randomUUID();
        _setState((s) => ({ ...s, categorias: [...s.categorias, { id, nome, grupo }] }));
        sync(categoriasApi.insert(id, nome, grupo), "addCategoria");
      },
      ensureCategoria: (nome, grupo) => {
        const alvo = nome.trim().toLowerCase();
        const existente = stateRef.current.categorias.find(
          (c) => c.nome.trim().toLowerCase() === alvo,
        );
        if (existente) return existente.id;
        const id = crypto.randomUUID();
        const nova: Category = { id, nome: nome.trim(), grupo };
        stateRef.current = {
          ...stateRef.current,
          categorias: [...stateRef.current.categorias, nova],
        };
        _setState((s) => ({ ...s, categorias: [...s.categorias, nova] }));
        sync(categoriasApi.insert(id, nova.nome, grupo), "ensureCategoria");
        return id;
      },

      updateCategoria: (id, patch) => {
        _setState((s) => ({
          ...s,
          categorias: s.categorias.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        }));
        sync(categoriasApi.update(id, patch), "updateCategoria");
      },
      // ---- Categorias com as regras da integração (db/20261223_categorias_tela_semente.sql) ----
      // Se o banco ainda não tem as funções novas, cai no jeito antigo (sem as regras novas).
      criarCategoria: async (nome, grupo) => {
        try {
          const r = await categoriasTelaApi.criar(nome, grupo);
          if (r.kind === "indisponivel") {
            const id = crypto.randomUUID();
            _setState((s) => ({ ...s, categorias: [...s.categorias, { id, nome: nome.trim(), grupo }] }));
            sync(categoriasApi.insert(id, nome.trim(), grupo), "criarCategoria.legado");
            return { ok: true };
          }
          if (r.kind === "recusa") return { ok: false, mensagem: r.mensagem };
          const c = r.dados.categoria as { id: string; nome: string; grupo: Category["grupo"] };
          _setState((s) => ({ ...s, categorias: [...s.categorias, { id: c.id, nome: c.nome, grupo: c.grupo }] }));
          return { ok: true };
        } catch (e) {
          console.error("[finance/store] criarCategoria", e);
          return { ok: false, mensagem: "Não consegui salvar a categoria. Confira a internet e tente de novo." };
        }
      },
      renomearCategoria: async (id, nome) => {
        try {
          const r = await categoriasTelaApi.renomear(id, nome);
          if (r.kind === "indisponivel") {
            _setState((s) => ({ ...s, categorias: s.categorias.map((c) => (c.id === id ? { ...c, nome: nome.trim() } : c)) }));
            sync(categoriasApi.update(id, { nome: nome.trim() }), "renomearCategoria.legado");
            return { ok: true };
          }
          if (r.kind === "recusa") return { ok: false, mensagem: r.mensagem };
          const c = r.dados.categoria as { nome: string };
          _setState((s) => ({ ...s, categorias: s.categorias.map((x) => (x.id === id ? { ...x, nome: c.nome } : x)) }));
          return { ok: true };
        } catch (e) {
          console.error("[finance/store] renomearCategoria", e);
          return { ok: false, mensagem: "Não consegui salvar o novo nome. Confira a internet e tente de novo." };
        }
      },
      usoDaCategoria: async (id) => {
        try {
          const r = await categoriasTelaApi.uso(id);
          if (r.kind !== "ok") return null;
          return {
            lancamentos: Number(r.dados.lancamentos ?? 0),
            compromissos: Number(r.dados.compromissos ?? 0),
            recorrencias: Number(r.dados.recorrencias ?? 0),
          };
        } catch (e) {
          console.error("[finance/store] usoDaCategoria", e);
          return null;
        }
      },
      apagarCategoria: async (id, destinoId) => {
        try {
          const r = await categoriasTelaApi.apagar(id, destinoId);
          if (r.kind === "indisponivel") {
            _setState((s) => ({ ...s, categorias: s.categorias.filter((c) => c.id !== id) }));
            sync(categoriasApi.remove(id), "apagarCategoria.legado");
            return { ok: true };
          }
          if (r.kind === "recusa") return { ok: false, mensagem: r.mensagem };
          // Lançamentos, recorrências e planejamento mudaram de categoria no servidor: recarrega o ano.
          if (Number(r.dados.lancamentos_movidos ?? 0) > 0 || r.dados.destino) {
            try {
              const novo = await loadFinanceState(state.ano);
              _setState(() => novo);
              return { ok: true };
            } catch {
              /* sem rede para recarregar: pelo menos tira a categoria da lista */
            }
          }
          _setState((s) => ({ ...s, categorias: s.categorias.filter((c) => c.id !== id) }));
          return { ok: true };
        } catch (e) {
          console.error("[finance/store] apagarCategoria", e);
          return { ok: false, mensagem: "Não consegui apagar a categoria. Confira a internet e tente de novo." };
        }
      },
      removeCategoria: (id) => {
        _setState((s) => ({ ...s, categorias: s.categorias.filter((c) => c.id !== id) }));
        sync(categoriasApi.remove(id), "removeCategoria");
      },

      // ---------------- Cartões ----------------
      addCartao: (nome, opts) => {
        const id = crypto.randomUUID();
        const card: Card = {
          id,
          nome,
          diaFechamento: opts?.diaFechamento ?? null,
          diaVencimento: opts?.diaVencimento ?? null,
          limite: opts?.limite ?? null,
          faturaInicial: {},
        };
        _setState((s) => ({ ...s, cartoes: [...s.cartoes, card] }));
        sync(cartoesApi.insert(id, card), "addCartao");
      },
      updateCartao: (id, patch) => {
        _setState((s) => ({
          ...s,
          cartoes: s.cartoes.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        }));
        const payload: Record<string, unknown> = {};
        if (patch.nome !== undefined) payload.nome = patch.nome;
        if (patch.diaFechamento !== undefined) payload.dia_fechamento = patch.diaFechamento;
        if (patch.diaVencimento !== undefined) payload.dia_vencimento = patch.diaVencimento;
        if (patch.limite !== undefined) payload.limite = patch.limite;
        if (Object.keys(payload).length > 0)
          sync(cartoesApi.update(id, payload), "updateCartao");
      },
      removeCartao: (id) => {
        _setState((s) => ({ ...s, cartoes: s.cartoes.filter((c) => c.id !== id) }));
        sync(cartoesApi.remove(id), "removeCartao");
      },
      setFaturaInicial: (cardId, mes, valor) => {
        _setState((s) => ({
          ...s,
          cartoes: s.cartoes.map((c) =>
            c.id === cardId ? { ...c, faturaInicial: { ...c.faturaInicial, [mes]: valor } } : c,
          ),
        }));
        sync(cartoesApi.setFaturaInicial(cardId, state.ano, mes, valor), "setFaturaInicial");
      },

      // ---------------- Mês ----------------
      patchMonth,
      setEstimado: (mes, grupo, categoriaId, estimado) => {
        _setState((s) => {
          const md = s.meses[mes];
          const list = md[grupo];
          const exists = list.some((r) => r.categoriaId === categoriaId);
          const next = exists
            ? list.map((r) => (r.categoriaId === categoriaId ? { ...r, estimado } : r))
            : [...list, { categoriaId, estimado }];
          return { ...s, meses: { ...s.meses, [mes]: { ...md, [grupo]: next } } };
        });
        sync(mesApi.setEstimado(state.ano, mes, grupo, categoriaId, estimado), "setEstimado");
      },
      setInvoicePago: (mes, cardId, valor) => {
        // O valor digitado é o TOTAL pago. Os pagamentos registrados um a um já fazem parte dele;
        // só a parte "sem registro individual" (valorBase) é ajustada. Assim nunca soma em dobro.
        const atual = state.meses[mes].invoices.find((i) => i.cardId === cardId);
        const plano = planejarNovoTotalPago(atual, valor);
        if (!plano.ok) {
          toast.error(plano.mensagem);
          return;
        }
        const aumento = valor - (atual?.valorPago ?? 0);
        if (aumento > 0.005 && typeof window !== "undefined") {
          // Se já existe um lançamento comum que parece ser este pagamento, conta duas vezes: pergunta antes.
          const parecidos = possiveisPagamentosJaLancados(state, mes, cardId, aumento);
          if (parecidos.length > 0) {
            const l = parecidos[0];
            const quando = `${l.data.slice(8, 10)}/${l.data.slice(5, 7)}`;
            const seguir = window.confirm(
              `Já existe o lançamento "${l.descricao}" de ${formatBRL(l.valor)} em ${quando}, que parece ser este mesmo pagamento. ` +
                "Se você registrar o pagamento aqui também, ele será contado duas vezes nas saídas.\n\nRegistrar mesmo assim?",
            );
            if (!seguir) return;
          }
        }
        _setState((s) => {
          const md = s.meses[mes];
          const exists = md.invoices.some((i) => i.cardId === cardId);
          const invoices = exists
            ? md.invoices.map((i) => (i.cardId === cardId ? { ...i, valorPago: valor, valorBase: plano.valorBase } : i))
            : [...md.invoices, { cardId, valorPago: valor, valorBase: plano.valorBase }];
          return { ...s, meses: { ...s.meses, [mes]: { ...md, invoices } } };
        });
        sync(mesApi.setInvoicePago(state.ano, mes, cardId, plano.valorBase), "setInvoicePago");
      },
      removePagamentoFatura: async (mes, cardId, pagamentoId) => {
        const inv = state.meses[mes].invoices.find((i) => i.cardId === cardId);
        const pagamento = inv?.pagamentos?.find((p) => p.id === pagamentoId);
        if (!inv || !pagamento) return false;
        const desfazer = (s: FinanceState): FinanceState => {
          const md = s.meses[mes];
          const invoices = md.invoices.map((i) =>
            i.cardId === cardId
              ? {
                  ...i,
                  pagamentos: (i.pagamentos ?? []).filter((p) => p.id !== pagamentoId),
                  valorPago: Math.round((i.valorPago - pagamento.valor) * 100) / 100,
                }
              : i,
          );
          return { ...s, meses: { ...s.meses, [mes]: { ...md, invoices } } };
        };
        _setState(desfazer);
        try {
          const { error } = await pagamentosFaturaApi.remove(pagamentoId);
          if (error) throw error;
          return true;
        } catch (e) {
          console.error("[finance/store] removePagamentoFatura", e);
          _setState((s) => {
            const md = s.meses[mes];
            const invoices = md.invoices.map((i) =>
              i.cardId === cardId
                ? { ...i, pagamentos: [...(i.pagamentos ?? []), pagamento], valorPago: Math.round((i.valorPago + pagamento.valor) * 100) / 100 }
                : i,
            );
            return { ...s, meses: { ...s.meses, [mes]: { ...md, invoices } } };
          });
          toast.error("Não consegui apagar o pagamento. Confira a internet e tente de novo.");
          return false;
        }
      },

          // ---------------- Transações ----------------
      addTransaction: (mes, t) => {
        const count = t.parcelas && t.parcelas > 1 ? t.parcelas : 1;

        if (count > 1) {
          const items = generateInstallments({
            currentYear: state.ano,
            currentMonth: mes,
            baseTransaction: t,
            totalParcelas: count,
            startNextMonth: t.proxMes,
          });

          _setState((s) => {
            const nextMeses = { ...s.meses };
            for (const item of items) {
              if (item.year === s.ano && nextMeses[item.month]) {
                nextMeses[item.month] = {
                  ...nextMeses[item.month],
                  transactions: [item.transaction, ...nextMeses[item.month].transactions],
                };
              }
            }
            return { ...s, meses: nextMeses };
          });

          for (const item of items) {
            sync(transacoesApi.insert(item.id, item.month, item.year, item.transaction), "addTransaction.parcela");
          }

          toast.success(`${count} parcelas geradas nos meses correspondentes! 📅`);
          return;
        }

        const id = crypto.randomUUID();
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: { ...md, transactions: [{ ...t, id }, ...md.transactions] },
            },
          };
        });
        sync(transacoesApi.insert(id, mes, state.ano, t), "addTransaction");

        // Aporte em meta → soma no guardado
        if (t.goalId && t.tipo === "saida") {
          const g = state.metas.find((m) => m.id === t.goalId);
          if (g) {
            const novo = g.guardado + t.valor;
            _setState((s) => ({
              ...s,
              metas: s.metas.map((m) => (m.id === g.id ? { ...m, guardado: novo } : m)),
            }));
            sync(metasApi.update(g.id, { guardado: novo }), "addTransaction.goalGuardado");
          }
        }
        // Pagamento de dívida
        if (t.snowballDebtId && t.tipo === "saida") {
          const debt = state.snowball.find((d) => d.id === t.snowballDebtId);
          if (debt) {
            dividaLancamentosApi
              .registrar({
                dividaId: debt.id,
                tipo: "pagamento",
                valor: t.valor,
                data: t.data ?? `${periodoKey(state.ano, mes)}-01`,
                observacao: t.descricao,
                transacaoId: id,
              })
             .then(({ data: res, error }) => {
                if (error || !res?.lancamento) {
                  if (error) toast.error(error.message ?? "Não foi possível registrar o pagamento da dívida.");
                  return;
                }
                const lancamentoCriado = toLancamento(res.lancamento);
                _setState((s) => ({
                  ...s,
                  snowball: s.snowball.map((d) =>
                    d.id === debt.id
                      ? {
                          ...d,
                          valorAtual: Math.max(d.valorAtual - t.valor, 0),
                          lancamentos: [...d.lancamentos, lancamentoCriado],
                        }
                      : d,
                  ),
                }));
              });
          }
        }
      },

      updateTransaction: (mes, id, patch) => {
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: {
                ...md,
                transactions: md.transactions.map((t) => (t.id === id ? { ...t, ...patch } : t)),
              },
            },
          };
        });
        const dbPatch: Record<string, unknown> = {};
        if (patch.tipo !== undefined) dbPatch.tipo = patch.tipo;
        if (patch.categoriaId !== undefined) dbPatch.categoria_id = patch.categoriaId;
        if (patch.descricao !== undefined) dbPatch.descricao = patch.descricao;
        if (patch.valor !== undefined) dbPatch.valor = patch.valor;
        if (patch.formaPagamento !== undefined) dbPatch.forma_pagamento = patch.formaPagamento;
        if (patch.cardId !== undefined) dbPatch.card_id = patch.cardId;
        if (patch.parcelas !== undefined) dbPatch.parcelas = patch.parcelas;
        if (patch.proxMes !== undefined) dbPatch.prox_mes = patch.proxMes;
        if (patch.data !== undefined) dbPatch.data = patch.data;
        sync(transacoesApi.update(id, dbPatch), "updateTransaction");
      },
            removeTransaction: (mes, id, modo) => {
        const antiga = state.meses[mes].transactions.find((t) => t.id === id);
        if (!antiga) return;

        if (modo === "todasFuturas" && antiga.grupoParcelamentoId) {
          const groupId = antiga.grupoParcelamentoId;
          _setState((s) => {
            const nextMeses = { ...s.meses };
            for (const m of MONTHS) {
              nextMeses[m.key] = {
                ...nextMeses[m.key],
                transactions: nextMeses[m.key].transactions.filter(
                  (t) => !(t.id === id || (t.grupoParcelamentoId === groupId && t.status === "previsto")),
                ),
              };
            }
            return { ...s, meses: nextMeses };
          });
          sync(transacoesApi.removeGroupFuturas(groupId, id), "removeTransaction.grupo");
          return;
        }

        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: { ...md, transactions: md.transactions.filter((t) => t.id !== id) },
            },
          };
        });
        sync(transacoesApi.remove(id), "removeTransaction");
      },

      // ---------------- Transferências entre contas ----------------
      // Gravadas direto (sem fila offline): a pessoa precisa saber na hora se salvou.
      addTransferencia: async (t) => {
        const nova: Transferencia = { ...t, id: crypto.randomUUID(), origem: "manual" };
        _setState((s) => ({ ...s, transferencias: [...(s.transferencias ?? []), nova] }));
        try {
          const { error } = await transferenciasApi.insert(nova);
          if (error) throw error;
          return true;
        } catch (e) {
          console.error("[finance/store] addTransferencia", e);
          _setState((s) => ({ ...s, transferencias: (s.transferencias ?? []).filter((x) => x.id !== nova.id) }));
          toast.error("Não consegui salvar a transferência. Confira a internet e tente de novo.");
          return false;
        }
      },
      removeTransferencia: async (id) => {
        const antiga = (state.transferencias ?? []).find((x) => x.id === id);
        if (!antiga) return false;
        _setState((s) => ({ ...s, transferencias: (s.transferencias ?? []).filter((x) => x.id !== id) }));
        try {
          const { error } = await transferenciasApi.remove(id);
          if (error) throw error;
          return true;
        } catch (e) {
          console.error("[finance/store] removeTransferencia", e);
          _setState((s) => ({ ...s, transferencias: [...(s.transferencias ?? []), antiga] }));
          toast.error("Não consegui remover a transferência. Confira a internet e tente de novo.");
          return false;
        }
      },

      // ---------------- Contribuições ----------------
      addContribution: (mes, c) => {
        const id = crypto.randomUUID();
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: { ...md, contributions: [...md.contributions, { ...c, id }] },
            },
          };
        });
        sync(contribuicoesApi.insert(id, state.ano, mes, c), "addContribution");
      },
      updateContribution: (mes, id, patch) => {
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: {
                ...md,
                contributions: md.contributions.map((c) => (c.id === id ? { ...c, ...patch } : c)),
              },
            },
          };
        });
        const dbPatch: Record<string, unknown> = {};
        if (patch.categoriaId !== undefined) dbPatch.categoria_id = patch.categoriaId;
        if (patch.nome !== undefined) dbPatch.nome = patch.nome;
        if (patch.estimado !== undefined) dbPatch.estimado = patch.estimado;
        if (patch.valorPosto !== undefined) dbPatch.valor_posto = patch.valorPosto;
        sync(contribuicoesApi.update(id, dbPatch), "updateContribution");
      },
      removeContribution: (mes, id) => {
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: { ...md, contributions: md.contributions.filter((c) => c.id !== id) },
            },
          };
        });
        sync(contribuicoesApi.remove(id), "removeContribution");
      },

      // ---------------- Recorrências ----------------
      addRecurrence: (r) => {
        const id = crypto.randomUUID();
        _setState((s) => ({
          ...s,
          recorrencias: [...s.recorrencias, { ...r, id, aplicadoEm: [] }],
        }));
        sync(recorrenciasApi.insert(id, r), "addRecurrence");
      },
      updateRecurrence: (id, patch) => {
        _setState((s) => ({
          ...s,
          recorrencias: s.recorrencias.map((r) => (r.id === id ? { ...r, ...patch } : r)),
        }));
        const dbPatch: Record<string, unknown> = {};
        if (patch.ativo !== undefined) dbPatch.ativo = patch.ativo;
        if (patch.tipo !== undefined) dbPatch.tipo = patch.tipo;
        if (patch.categoriaId !== undefined) dbPatch.categoria_id = patch.categoriaId;
        if (patch.descricao !== undefined) dbPatch.descricao = patch.descricao;
        if (patch.valor !== undefined) dbPatch.valor = patch.valor;
        if (patch.diaDoMes !== undefined) dbPatch.dia_do_mes = patch.diaDoMes;
        if (patch.formaPagamento !== undefined) dbPatch.forma_pagamento = patch.formaPagamento;
        if (patch.cardId !== undefined) dbPatch.card_id = patch.cardId;
        sync(recorrenciasApi.update(id, dbPatch), "updateRecurrence");
      },
      removeRecurrence: (id) => {
        _setState((s) => ({
          ...s,
          recorrencias: s.recorrencias.filter((r) => r.id !== id),
          meses: Object.fromEntries(
            Object.entries(s.meses).map(([k, md]) => [
              k,
              { ...md, transactions: md.transactions.filter((t) => t.recurrenceId !== id) },
            ]),
          ) as Record<MonthKey, MonthData>,
        }));
        // ON DELETE SET NULL cuida das transações no banco; aqui só removemos a regra.
        sync(recorrenciasApi.remove(id), "removeRecurrence");
      },
      applyRecurrences: (mes) => {
        let count = 0;
        _setState((s) => {
          const monthIdx = MONTHS.findIndex((m) => m.key === mes);
          const mm = String(monthIdx + 1).padStart(2, "0");
          const md = s.meses[mes];
          const novas: Transaction[] = [];
          const updatedRec = s.recorrencias.map((r) => {
            if (!r.ativo) return r;
            if (r.aplicadoEm.includes(mes)) return r;
            const dia = Math.min(Math.max(r.diaDoMes || 1, 1), 28);
            const dd = String(dia).padStart(2, "0");
            const novaTransacao: Transaction = {
              id: crypto.randomUUID(),
              data: `${s.ano}-${mm}-${dd}`,
              tipo: r.tipo,
              categoriaId: r.categoriaId,
              descricao: r.descricao,
              valor: r.valor,
              formaPagamento: r.formaPagamento,
              cardId: r.cardId,
              recurrenceId: r.id,
            };
            novas.push(novaTransacao);
            count++;
            const novoAplicadoEm = [...r.aplicadoEm, mes];
            sync(
              transacoesApi.insert(novaTransacao.id, mes, s.ano, novaTransacao),
              "applyRecurrences.insert",
            );
            sync(
              recorrenciasApi.markApplied(
                r.id,
                novoAplicadoEm.map((m) => periodoKey(s.ano, m)),
              ),
              "applyRecurrences.markApplied",
            );
            return { ...r, aplicadoEm: novoAplicadoEm };
          });
          if (count === 0) return s;
          return {
            ...s,
            recorrencias: updatedRec,
            meses: { ...s.meses, [mes]: { ...md, transactions: [...novas, ...md.transactions] } },
          };
        });
        return count;
      },

      // ---------------- Metas ----------------
      addGoal: (g) => {
        const id = crypto.randomUUID();
        _setState((s) => ({ ...s, metas: [...s.metas, { ...g, id }] }));
        sync(metasApi.insert(id, g), "addGoal");
      },
      updateGoal: (id, patch) => {
        _setState((s) => ({
          ...s,
          metas: s.metas.map((g) => (g.id === id ? { ...g, ...patch } : g)),
        }));
        const dbPatch: Record<string, unknown> = {};
        if (patch.nome !== undefined) dbPatch.nome = patch.nome;
        if (patch.alvo !== undefined) dbPatch.alvo = patch.alvo;
        if (patch.guardado !== undefined) dbPatch.guardado = patch.guardado;
        if (patch.prazo !== undefined) dbPatch.prazo = patch.prazo;
        if (patch.cor !== undefined) dbPatch.cor = patch.cor;
        if (patch.descricao !== undefined) dbPatch.descricao = patch.descricao;
        if (patch.contribuicaoMensal !== undefined)
          dbPatch.contribuicao_mensal = patch.contribuicaoMensal;
        sync(metasApi.update(id, dbPatch), "updateGoal");
      },
      removeGoal: (id) => {
        _setState((s) => ({ ...s, metas: s.metas.filter((g) => g.id !== id) }));
        sync(metasApi.remove(id), "removeGoal");
      },

      // ---------------- Bola de Neve ----------------
      addSnowball: (d) => {
        const id = crypto.randomUUID();
        _setState((s) => ({
          ...s,
          snowball: [...s.snowball, { ...d, id, pagamentos: {}, lancamentos: [] }],
        }));
        sync(snowballApi.insert(id, d), "addSnowball");
      },
      updateSnowball: (id, patch) => {
        _setState((s) => ({
          ...s,
          snowball: s.snowball.map((d) => (d.id === id ? { ...d, ...patch } : d)),
        }));
        const dbPatch: Record<string, unknown> = {};
        if (patch.nome !== undefined) dbPatch.nome = patch.nome;
        if (patch.valorInicial !== undefined) dbPatch.valor_inicial = patch.valorInicial;
        if (patch.valorAtual !== undefined) dbPatch.valor_atual = patch.valorAtual;
        if (patch.prazoMeses !== undefined) dbPatch.prazo_meses = patch.prazoMeses;
        if (patch.minMensal !== undefined) dbPatch.min_mensal = patch.minMensal;
        if (patch.dataInicio !== undefined) dbPatch.data_inicio = patch.dataInicio;
        if (patch.cor !== undefined) dbPatch.cor = patch.cor;
        if (patch.notas !== undefined) dbPatch.notas = patch.notas;
        if (patch.credor !== undefined) dbPatch.credor = patch.credor;
        if (patch.tipoCredor !== undefined) dbPatch.tipo_credor = patch.tipoCredor;
        if (patch.taxaJurosMensal !== undefined) dbPatch.taxa_juros_mensal = patch.taxaJurosMensal;
        if (patch.negativada !== undefined) dbPatch.negativada = patch.negativada;
        if (patch.emNegociacao !== undefined) dbPatch.em_negociacao = patch.emNegociacao;
        if (patch.valorNegociado !== undefined) dbPatch.valor_negociado = patch.valorNegociado;
        if (patch.dataLimiteAcordo !== undefined) dbPatch.data_limite_acordo = patch.dataLimiteAcordo;
        if (patch.aOrganizar !== undefined) dbPatch.a_organizar = patch.aOrganizar;
        sync(snowballApi.update(id, dbPatch), "updateSnowball");
      },
      removeSnowball: (id) => {
        _setState((s) => ({ ...s, snowball: s.snowball.filter((d) => d.id !== id) }));
        sync(snowballApi.remove(id), "removeSnowball");
      },
      // Recalcula o saldo local com a mesma fórmula usada nas RPCs do banco —
      // mantém client e servidor consistentes sem round-trip extra de leitura.
      registrarLancamentoDivida: async (params) => {
        await addDebtLedger(params);
      },
      addDebtLedger,
      removerLancamentoDivida: async (lancamentoId) => {
        const debt = state.snowball.find((d) => d.lancamentos.some((l) => l.id === lancamentoId));
        if (!debt) return;
        const { error } = await dividaLancamentosApi.remover(lancamentoId);
        if (error) {
          toast.error(error.message ?? "Não foi possível remover o lançamento.");
          return;
        }
        _setState((s) => ({
          ...s,
          snowball: s.snowball.map((d) =>
            d.id === debt.id
              ? {
                  ...d,
                  ...recomputeSnowballSaldo(
                    d,
                    d.lancamentos.filter((l) => l.id !== lancamentoId),
                  ),
                }
              : d,
          ),
        }));
        toast.success("Lançamento removido.");
      },

          // ---------------- Plano ----------------
      copyPlanFromPreviousMonth: async (mes) => {
        const prevPeriod = adjacentPeriod(state.ano, mes, -1);
        let prevEstimates: EstimateGroups;

        if (prevPeriod.year === state.ano) {
          prevEstimates = state.meses[prevPeriod.month];
        } else {
          prevEstimates = await loadMonthEstimates(prevPeriod.year, prevPeriod.month);
        }

        const currentMd = state.meses[mes];
        const { month, changes, copiedCount } = buildCopiedPlan(
          currentMd,
          prevEstimates,
          state.categorias,
        );

        _setState((s) => ({
          ...s,
          meses: {
            ...s.meses,
            [mes]: month,
          },
        }));

        for (const change of changes) {
          sync(
            mesApi.setEstimado(state.ano, mes, change.grupo, change.categoriaId, change.estimado),
            "copyPlanFromPreviousMonth",
          );
        }

        return copiedCount;
      },

      resetAll: () => {
        _setState(skeletonState(state.ano));
        setLoading(true);
        resetAllCloud()
          .then(() => loadFinanceState(state.ano))
          .then((loaded) => {
            _setState(loaded);
            setLoading(false);
          })
          .catch((err) => {
            console.error("[finance] resetAll", err);
            toast.error("Falha ao resetar os dados.");
            setLoading(false);
          });
      },

      exportJSON: () => JSON.stringify(state, null, 2),

      importJSON: (raw) => {
        try {
          const parsed = JSON.parse(raw) as FinanceState;
          if (!parsed.categorias || !parsed.meses) return false;
          _setState(parsed);
          // Best-effort: reenvia tudo pro Supabase em background.
          void (async () => {
            for (const c of parsed.categorias)
              sync(categoriasApi.insert(c.id, c.nome, c.grupo), "importJSON.categoria");
            for (const c of parsed.cartoes) {
              sync(cartoesApi.insert(c.id, c.nome), "importJSON.cartao");
              for (const [mes, valor] of Object.entries(c.faturaInicial ?? {})) {
                sync(
                  cartoesApi.setFaturaInicial(c.id, parsed.ano, mes as MonthKey, valor as number),
                  "importJSON.faturaInicial",
                );
              }
            }
            for (const [mes, md] of Object.entries(parsed.meses) as [MonthKey, MonthData][]) {
              for (const grupo of ["entradas", "essenciais", "naoEssenciais"] as const) {
                for (const row of md[grupo])
                  sync(
                    mesApi.setEstimado(parsed.ano, mes, grupo, row.categoriaId, row.estimado),
                    "importJSON.estimado",
                  );
              }
              for (const inv of md.invoices) {
                // Grava só a parte "sem registro individual": os pagamentos registrados voltam um a um
                // logo abaixo. Gravar o total aqui contaria esses pagamentos duas vezes.
                sync(
                  mesApi.setInvoicePago(parsed.ano, mes, inv.cardId, inv.valorBase ?? inv.valorPago),
                  "importJSON.invoice",
                );
                for (const p of inv.pagamentos ?? [])
                  sync(
                    pagamentosFaturaApi.insert({ id: p.id, cardId: inv.cardId, ano: parsed.ano, mes, data: p.data, valor: p.valor }),
                    "importJSON.pagamentoFatura",
                  );
              }
              for (const t of md.transactions)
                sync(transacoesApi.insert(t.id, mes, parsed.ano, t), "importJSON.transacao");
              for (const c of md.contributions)
                sync(contribuicoesApi.insert(c.id, parsed.ano, mes, c), "importJSON.contribuicao");
              if (md.notas) sync(mesApi.setNotas(parsed.ano, mes, md.notas), "importJSON.notas");
            }
            for (const r of parsed.recorrencias)
              sync(recorrenciasApi.insert(r.id, r), "importJSON.recorrencia");
            for (const g of parsed.metas) sync(metasApi.insert(g.id, g), "importJSON.meta");
            for (const d of parsed.snowball)
              sync(snowballApi.insert(d.id, d), "importJSON.snowball");
          })();
          return true;
        } catch {
          return false;
        }
      },
    }),
    [state, setState, patchMonth, loading, addDebtLedger, selectYear],
  );

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance(): Ctx {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error("useFinance must be used within FinanceProvider");
  return ctx;
}

// === Selectors / derivações: movidos para ./summary (puros, sem React) ===
export { monthSummary, cardInvoiceAtual };

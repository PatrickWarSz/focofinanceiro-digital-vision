import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type {
  Category,
  Card,
  FinanceState,
  MonthData,
  MonthKey,
  Transaction,
  Debt,
  Contribution,
  Recurrence,
  Goal,
  SnowballDebt,
} from "./types";
import { MONTHS } from "./types";
import { uid } from "./format";

const STORAGE_KEY = "focofinanceiro:v1";

function emptyMonth(): MonthData {
  return {
    entradas: [],
    essenciais: [],
    naoEssenciais: [],
    invoices: [],
    debts: [],
    contributions: [],
    transactions: [],
    notas: "",
  };
}

function defaultState(): FinanceState {
  const meses = {} as Record<MonthKey, MonthData>;
  for (const m of MONTHS) meses[m.key] = emptyMonth();

  const cats: Category[] = [
    { id: uid(), nome: "Salário", grupo: "entrada" },
    { id: uid(), nome: "Prestação de serviço", grupo: "entrada" },
    { id: uid(), nome: "Extra", grupo: "entrada" },
    { id: uid(), nome: "Aluguel", grupo: "essencial" },
    { id: uid(), nome: "Internet", grupo: "essencial" },
    { id: uid(), nome: "Mercado", grupo: "essencial" },
    { id: uid(), nome: "Saúde", grupo: "essencial" },
    { id: uid(), nome: "Combustível", grupo: "essencial" },
    { id: uid(), nome: "Streaming", grupo: "nao_essencial" },
    { id: uid(), nome: "Lazer", grupo: "nao_essencial" },
    { id: uid(), nome: "Delivery", grupo: "nao_essencial" },
    { id: uid(), nome: "Compras", grupo: "nao_essencial" },
    { id: uid(), nome: "Pix", grupo: "pagamento" },
    { id: uid(), nome: "Dinheiro", grupo: "pagamento" },
    { id: uid(), nome: "Boleto", grupo: "pagamento" },
    { id: uid(), nome: "Débito", grupo: "pagamento" },
    { id: uid(), nome: "Reserva de Emergência", grupo: "contribuicao" },
    { id: uid(), nome: "Investimentos", grupo: "contribuicao" },
  ];

  return {
    categorias: cats,
    cartoes: [],
    ano: new Date().getFullYear(),
    meses,
    recorrencias: [],
    metas: [],
    snowball: [],
  };
}

function load(): FinanceState {
  if (typeof window === "undefined") return defaultState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as FinanceState;
    for (const m of MONTHS) {
      if (!parsed.meses[m.key]) parsed.meses[m.key] = emptyMonth();
    }
    // Migração: garante campos novos
    if (!parsed.recorrencias) parsed.recorrencias = [];
    if (!parsed.metas) parsed.metas = [];
    if (!parsed.snowball) parsed.snowball = [];
    // Migração snowball: garante prazoMeses
    parsed.snowball = parsed.snowball.map((d: any) => ({
      ...d,
      prazoMeses: typeof d.prazoMeses === "number" && d.prazoMeses > 0
        ? d.prazoMeses
        : d.minMensal > 0 && d.valorInicial > 0
          ? Math.max(1, Math.ceil(d.valorInicial / d.minMensal))
          : 12,
      minMensal: d.minMensal || 0,
    }));
    return parsed;
  } catch {
    return defaultState();
  }
}

function save(state: FinanceState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore quota */
  }
}

interface Ctx {
  state: FinanceState;
  setState: (updater: (s: FinanceState) => FinanceState) => void;

  // Categorias
  addCategoria: (nome: string, grupo: Category["grupo"]) => void;
  updateCategoria: (id: string, patch: Partial<Category>) => void;
  removeCategoria: (id: string) => void;

  // Cartões
  addCartao: (nome: string) => void;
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
  setInvoicePago: (mes: MonthKey, cardId: string, valor: number) => void;

  // Transações
  addTransaction: (mes: MonthKey, t: Omit<Transaction, "id">) => void;
  updateTransaction: (mes: MonthKey, id: string, patch: Partial<Transaction>) => void;
  removeTransaction: (mes: MonthKey, id: string) => void;

  // Dívidas
  addDebt: (mes: MonthKey, d: Omit<Debt, "id">) => void;
  updateDebt: (mes: MonthKey, id: string, patch: Partial<Debt>) => void;
  removeDebt: (mes: MonthKey, id: string) => void;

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
  addSnowball: (d: Omit<SnowballDebt, "id" | "pagamentos">) => void;
  updateSnowball: (id: string, patch: Partial<SnowballDebt>) => void;
  removeSnowball: (id: string) => void;
  setSnowballPagamento: (id: string, periodo: string, valor: number) => void;

  // Plano
  copyPlanFromPreviousMonth: (mes: MonthKey) => boolean;

  resetAll: () => void;
  exportJSON: () => string;
  importJSON: (raw: string) => boolean;
}

const FinanceContext = createContext<Ctx | null>(null);

export function FinanceProvider({ children }: { children: ReactNode }) {
  const [state, _setState] = useState<FinanceState>(() => load());
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    // re-load from localStorage on client after SSR
    _setState(load());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) save(state);
  }, [state, hydrated]);

  const setState: Ctx["setState"] = useCallback((updater) => {
    _setState((s) => updater(s));
  }, []);

  const patchMonth: Ctx["patchMonth"] = useCallback((mes, patch) => {
    _setState((s) => ({
      ...s,
      meses: { ...s.meses, [mes]: { ...s.meses[mes], ...patch } },
    }));
  }, []);

  const value: Ctx = useMemo(
    () => ({
      state,
      setState,

      addCategoria: (nome, grupo) =>
        _setState((s) => ({
          ...s,
          categorias: [...s.categorias, { id: uid(), nome, grupo }],
        })),
      updateCategoria: (id, patch) =>
        _setState((s) => ({
          ...s,
          categorias: s.categorias.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        })),
      removeCategoria: (id) =>
        _setState((s) => ({
          ...s,
          categorias: s.categorias.filter((c) => c.id !== id),
        })),

      addCartao: (nome) =>
        _setState((s) => ({
          ...s,
          cartoes: [...s.cartoes, { id: uid(), nome, faturaInicial: {} }],
        })),
      updateCartao: (id, patch) =>
        _setState((s) => ({
          ...s,
          cartoes: s.cartoes.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        })),
      removeCartao: (id) =>
        _setState((s) => ({
          ...s,
          cartoes: s.cartoes.filter((c) => c.id !== id),
        })),
      setFaturaInicial: (cardId, mes, valor) =>
        _setState((s) => ({
          ...s,
          cartoes: s.cartoes.map((c) =>
            c.id === cardId
              ? { ...c, faturaInicial: { ...c.faturaInicial, [mes]: valor } }
              : c,
          ),
        })),

      patchMonth,
      setEstimado: (mes, grupo, categoriaId, estimado) =>
        _setState((s) => {
          const md = s.meses[mes];
          const list = md[grupo];
          const exists = list.some((r) => r.categoriaId === categoriaId);
          const next = exists
            ? list.map((r) => (r.categoriaId === categoriaId ? { ...r, estimado } : r))
            : [...list, { categoriaId, estimado }];
          return {
            ...s,
            meses: { ...s.meses, [mes]: { ...md, [grupo]: next } },
          };
        }),
      setInvoicePago: (mes, cardId, valor) =>
        _setState((s) => {
          const md = s.meses[mes];
          const exists = md.invoices.some((i) => i.cardId === cardId);
          const invoices = exists
            ? md.invoices.map((i) => (i.cardId === cardId ? { ...i, valorPago: valor } : i))
            : [...md.invoices, { cardId, valorPago: valor }];
          return { ...s, meses: { ...s.meses, [mes]: { ...md, invoices } } };
        }),

      addTransaction: (mes, t) =>
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: { ...md, transactions: [{ ...t, id: uid() }, ...md.transactions] },
            },
          };
        }),
      updateTransaction: (mes, id, patch) =>
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: {
                ...md,
                transactions: md.transactions.map((t) =>
                  t.id === id ? { ...t, ...patch } : t,
                ),
              },
            },
          };
        }),
      removeTransaction: (mes, id) =>
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: { ...md, transactions: md.transactions.filter((t) => t.id !== id) },
            },
          };
        }),

      addDebt: (mes, d) =>
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: { ...s.meses, [mes]: { ...md, debts: [...md.debts, { ...d, id: uid() }] } },
          };
        }),
      updateDebt: (mes, id, patch) =>
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: {
                ...md,
                debts: md.debts.map((d) => (d.id === id ? { ...d, ...patch } : d)),
              },
            },
          };
        }),
      removeDebt: (mes, id) =>
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: { ...s.meses, [mes]: { ...md, debts: md.debts.filter((d) => d.id !== id) } },
          };
        }),

      addContribution: (mes, c) =>
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: { ...md, contributions: [...md.contributions, { ...c, id: uid() }] },
            },
          };
        }),
      updateContribution: (mes, id, patch) =>
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: {
                ...md,
                contributions: md.contributions.map((c) =>
                  c.id === id ? { ...c, ...patch } : c,
                ),
              },
            },
          };
        }),
      removeContribution: (mes, id) =>
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: { ...md, contributions: md.contributions.filter((c) => c.id !== id) },
            },
          };
        }),

      // Recorrências
      addRecurrence: (r) =>
        _setState((s) => ({
          ...s,
          recorrencias: [...s.recorrencias, { ...r, id: uid(), aplicadoEm: [] }],
        })),
      updateRecurrence: (id, patch) =>
        _setState((s) => ({
          ...s,
          recorrencias: s.recorrencias.map((r) => (r.id === id ? { ...r, ...patch } : r)),
        })),
      removeRecurrence: (id) =>
        _setState((s) => ({
          ...s,
          recorrencias: s.recorrencias.filter((r) => r.id !== id),
          // Remove transações geradas pela regra
          meses: Object.fromEntries(
            Object.entries(s.meses).map(([k, md]) => [
              k,
              { ...md, transactions: md.transactions.filter((t) => t.recurrenceId !== id) },
            ]),
          ) as Record<MonthKey, MonthData>,
        })),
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
            novas.push({
              id: uid(),
              data: `${s.ano}-${mm}-${dd}`,
              tipo: r.tipo,
              categoriaId: r.categoriaId,
              descricao: r.descricao,
              valor: r.valor,
              formaPagamento: r.formaPagamento,
              cardId: r.cardId,
              recurrenceId: r.id,
            });
            count++;
            return { ...r, aplicadoEm: [...r.aplicadoEm, mes] };
          });
          if (count === 0) return s;
          return {
            ...s,
            recorrencias: updatedRec,
            meses: {
              ...s.meses,
              [mes]: { ...md, transactions: [...novas, ...md.transactions] },
            },
          };
        });
        return count;
      },

      // Metas
      addGoal: (g) =>
        _setState((s) => ({ ...s, metas: [...s.metas, { ...g, id: uid() }] })),
      updateGoal: (id, patch) =>
        _setState((s) => ({
          ...s,
          metas: s.metas.map((g) => (g.id === id ? { ...g, ...patch } : g)),
        })),
      removeGoal: (id) =>
        _setState((s) => ({ ...s, metas: s.metas.filter((g) => g.id !== id) })),

      // Bola de Neve
      addSnowball: (d) =>
        _setState((s) => ({
          ...s,
          snowball: [...s.snowball, { ...d, id: uid(), pagamentos: {} }],
        })),
      updateSnowball: (id, patch) =>
        _setState((s) => ({
          ...s,
          snowball: s.snowball.map((d) => (d.id === id ? { ...d, ...patch } : d)),
        })),
      removeSnowball: (id) =>
        _setState((s) => ({
          ...s,
          snowball: s.snowball.filter((d) => d.id !== id),
        })),
      setSnowballPagamento: (id, periodo, valor) =>
        _setState((s) => ({
          ...s,
          snowball: s.snowball.map((d) => {
            if (d.id !== id) return d;
            const pagamentos = { ...d.pagamentos };
            if (valor > 0) pagamentos[periodo] = valor;
            else delete pagamentos[periodo];
            // Recalcula valorAtual: inicial - total pago
            const totalPago = Object.values(pagamentos).reduce((a, b) => a + b, 0);
            const valorAtual = Math.max(0, d.valorInicial - totalPago);
            return { ...d, pagamentos, valorAtual };
          }),
        })),

      // Copia estimados do mês anterior
      copyPlanFromPreviousMonth: (mes) => {
        let ok = false;
        _setState((s) => {
          const idx = MONTHS.findIndex((m) => m.key === mes);
          if (idx <= 0) return s;
          const prev = MONTHS[idx - 1].key;
          const prevMd = s.meses[prev];
          const md = s.meses[mes];
          ok = true;
          return {
            ...s,
            meses: {
              ...s.meses,
              [mes]: {
                ...md,
                entradas: prevMd.entradas.map((r) => ({ ...r })),
                essenciais: prevMd.essenciais.map((r) => ({ ...r })),
                naoEssenciais: prevMd.naoEssenciais.map((r) => ({ ...r })),
              },
            },
          };
        });
        return ok;
      },

      resetAll: () => _setState(defaultState()),
      exportJSON: () => JSON.stringify(state, null, 2),
      importJSON: (raw) => {
        try {
          const parsed = JSON.parse(raw) as FinanceState;
          if (!parsed.categorias || !parsed.meses) return false;
          if (!parsed.recorrencias) parsed.recorrencias = [];
          if (!parsed.metas) parsed.metas = [];
          if (!parsed.snowball) parsed.snowball = [];
          _setState(parsed);
          return true;
        } catch {
          return false;
        }
      },
    }),
    [state, setState, patchMonth],
  );

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance(): Ctx {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error("useFinance must be used within FinanceProvider");
  return ctx;
}

// === Selectors / derivações ===

export function monthSummary(state: FinanceState, mes: MonthKey) {
  const md = state.meses[mes];
  const cats = new Map(state.categorias.map((c) => [c.id, c]));

  const entradaEstimada = md.entradas.reduce((a, b) => a + (b.estimado || 0), 0);
  const essencialEstimado = md.essenciais.reduce((a, b) => a + (b.estimado || 0), 0);
  const naoEssEstimado = md.naoEssenciais.reduce((a, b) => a + (b.estimado || 0), 0);
  const dividasEstimado = md.debts.reduce((a, b) => a + (b.estimado || 0), 0);
  const contribEstimada = md.contributions.reduce((a, b) => a + (b.estimado || 0), 0);

  // Real a partir das movimentações
  const txByCat: Record<string, number> = {};
  let entradaReal = 0;
  let saidaReal = 0;
  let pagoNoCartao = 0;
  let pagoAVista = 0;
  let pagoNoProxMes = 0;

  for (const t of md.transactions) {
    txByCat[t.categoriaId] = (txByCat[t.categoriaId] || 0) + t.valor;
    if (t.tipo === "entrada") entradaReal += t.valor;
    else {
      saidaReal += t.valor;
      if (t.cardId) pagoNoCartao += t.valor;
      else pagoAVista += t.valor;
      if (t.proxMes) pagoNoProxMes += t.valor;
    }
  }

  const realPorCategoria = (id: string) => txByCat[id] || 0;

  const faturaPaga = md.invoices.reduce((a, b) => a + (b.valorPago || 0), 0);
  const dividasPagas = md.debts.reduce((a, b) => a + (b.valorPago || 0), 0);
  const contribFeitas = md.contributions.reduce((a, b) => a + (b.valorPosto || 0), 0);

  // Saída estimada total ≈ essencial + naoEss + fatura cartões (estimada) + contribuições - próx mês
  const cardFaturaEstimada = state.cartoes.reduce((acc, card) => {
    const inicial = card.faturaInicial[mes] || 0;
    const novasCompras = md.transactions
      .filter((t) => t.cardId === card.id && !t.proxMes)
      .reduce((a, b) => a + b.valor, 0);
    return acc + inicial + novasCompras;
  }, 0);

  const saidaEstimadaTotal =
    essencialEstimado + naoEssEstimado + cardFaturaEstimada + dividasEstimado + contribEstimada - pagoNoProxMes;
  const saidaRealTotal = pagoAVista + faturaPaga + dividasPagas + contribFeitas;

  return {
    cats,
    entradaEstimada,
    entradaReal,
    essencialEstimado,
    naoEssEstimado,
    dividasEstimado,
    contribEstimada,
    cardFaturaEstimada,
    saidaEstimadaTotal,
    saidaRealTotal,
    saldoEstimado: entradaEstimada - saidaEstimadaTotal,
    saldoReal: entradaReal - saidaRealTotal,
    realPorCategoria,
    pagoAVista,
    pagoNoCartao,
    pagoNoProxMes,
    faturaPaga,
    dividasPagas,
    contribFeitas,
  };
}

export function cardInvoiceAtual(state: FinanceState, mes: MonthKey, cardId: string) {
  const md = state.meses[mes];
  const card = state.cartoes.find((c) => c.id === cardId);
  if (!card) return { inicial: 0, novasCompras: 0, total: 0 };
  const inicial = card.faturaInicial[mes] || 0;
  const novasCompras = md.transactions
    .filter((t) => t.cardId === cardId && !t.proxMes)
    .reduce((a, b) => a + b.valor, 0);
  return { inicial, novasCompras, total: inicial + novasCompras };
}

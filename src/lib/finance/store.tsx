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
  DebtLedgerKind,

} from "./types";
import { MONTHS, DEFAULT_ESSENCIAIS, DEFAULT_NAO_ESSENCIAIS } from "./types";
import { periodoKey } from "./monthMap";
import {
  getMyWorkspaceId,
  ensureCategoriasSeeded,
  loadFinanceState,
  categoriasApi,
  cartoesApi,
  mesApi,
  transacoesApi,
  dividasApi,
  contribuicoesApi,
  recorrenciasApi,
  metasApi,
  snowballApi,
  snowballLedgerApi,
  pagamentosFromLedger,

  resetAllCloud,
} from "./api";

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

function skeletonState(): FinanceState {
  const meses = {} as Record<MonthKey, MonthData>;
  for (const m of MONTHS) meses[m.key] = emptyMonth();
  return {
    categorias: [],
    cartoes: [],
    ano: new Date().getFullYear(),
    meses,
    recorrencias: [],
    metas: [],
    snowball: [],
  };
}

/**
 * Insere as categorias padrão de essenciais / não essenciais que ainda não
 * existem no workspace. Roda uma única vez por workspace (flag em
 * localStorage), então exclusões feitas pelo usuário depois são respeitadas.
 *
 * Importante: comparamos por NOME, não "grupo está vazio" — o seed do banco
 * (finan_seed_categorias_padrao) já cria algumas categorias, o que antes
 * fazia a lista completa nunca ser inserida.
 */
async function seedDefaultCategoriasIfNeeded(
  workspaceId: string,
  loaded: FinanceState,
): Promise<Category[]> {
  const extras: Category[] = [];
  const groups: { grupo: Category["grupo"]; names: string[]; flag: string }[] = [
    { grupo: "essencial", names: DEFAULT_ESSENCIAIS, flag: `finan_seed_essenciais_v2_${workspaceId}` },
    { grupo: "nao_essencial", names: DEFAULT_NAO_ESSENCIAIS, flag: `finan_seed_nao_essenciais_v2_${workspaceId}` },
  ];
  const norm = (s: string) => s.trim().toLowerCase();
  for (const g of groups) {
    if (typeof localStorage !== "undefined" && localStorage.getItem(g.flag)) continue;
    const existentes = new Set(
      loaded.categorias.filter((c) => c.grupo === g.grupo).map((c) => norm(c.nome)),
    );
    for (const nome of g.names) {
      if (existentes.has(norm(nome))) continue;
      const id = crypto.randomUUID();
      extras.push({ id, nome, grupo: g.grupo });
      sync(categoriasApi.insert(id, nome, g.grupo), "seedDefault");
    }
    try { localStorage.setItem(g.flag, "1"); } catch { /* noop */ }
  }
  return extras;
}



/** Roda uma escrita no Supabase em background; nunca deixa a UI travada ou quebrada. */
function sync(promise: PromiseLike<{ error: unknown } | unknown>, label: string) {
  Promise.resolve(promise)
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

interface Ctx {
  state: FinanceState;
  setState: (updater: (s: FinanceState) => FinanceState) => void;
  loading: boolean;

  // Categorias
  addCategoria: (nome: string, grupo: Category["grupo"]) => void;
  /** Retorna o id da categoria com esse nome (cria se não existir). */
  ensureCategoria: (nome: string, grupo: Category["grupo"]) => string;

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
  addSnowball: (d: Omit<SnowballDebt, "id" | "pagamentos" | "lancamentos">) => void;
  updateSnowball: (id: string, patch: Partial<SnowballDebt>) => void;
  removeSnowball: (id: string) => void;
  /** Registra pagamento / aumento (juros, atraso) / redução (acordo) na dívida. */
  addDebtLedger: (input: {
    dividaId: string;
    tipo: DebtLedgerKind;
    valor: number;
    data: string;
    valorEsperado?: number;
    observacao?: string;
    categoriaId?: string;
    formaPagamento?: string;
  }) => Promise<boolean>;
  removeDebtLedger: (dividaId: string, lancamentoId: string) => Promise<boolean>;


  // Plano
  copyPlanFromPreviousMonth: (mes: MonthKey) => boolean;

  resetAll: () => void;
  exportJSON: () => string;
  importJSON: (raw: string) => boolean;
}

const FinanceContext = createContext<Ctx | null>(null);

export function FinanceProvider({ children }: { children: ReactNode }) {
  const [state, _setState] = useState<FinanceState>(() => skeletonState());
  const [loading, setLoading] = useState(true);
  const stateRef = useRef(state);
  stateRef.current = state;


  useEffect(() => {
    let cancelled = false;
    (async () => {
      const workspaceId = await getMyWorkspaceId();
      if (!workspaceId) {
        // Sem workspace = sem assinatura do módulo (RLS bloqueia tudo).
        // A tela de bloqueio/onboarding é responsabilidade do AuthGuard do SSO.
        if (!cancelled) setLoading(false);
        return;
      }
      await ensureCategoriasSeeded(workspaceId);
      const loaded = await loadFinanceState(new Date().getFullYear());
      const extras = await seedDefaultCategoriasIfNeeded(workspaceId, loaded);
      if (extras.length) loaded.categorias = [...loaded.categorias, ...extras];
      if (!cancelled) {
        _setState(loaded);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setState: Ctx["setState"] = useCallback((updater) => {
    _setState((s) => updater(s));
  }, []);

  // Recarrega do banco. Usado quando uma ação gera efeitos em várias tabelas
  // (ex.: pagamento de dívida que também vira transação no extrato do mês).
  const reload = useCallback(async () => {
    try {
      const loaded = await loadFinanceState(state.ano);
      _setState(loaded);
    } catch (e) {
      console.error("[finance] reload", e);
    }
  }, [state.ano]);


  const patchMonth: Ctx["patchMonth"] = useCallback((mes, patch) => {
    _setState((s) => ({
      ...s,
      meses: { ...s.meses, [mes]: { ...s.meses[mes], ...patch } },
    }));
    if ("notas" in patch) sync(mesApi.setNotas(state.ano, mes, patch.notas ?? ""), "patchMonth.notas");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.ano]);

  const value: Ctx = useMemo(
    () => ({
      state,
      setState,
      loading,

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
      removeCategoria: (id) => {
        _setState((s) => ({ ...s, categorias: s.categorias.filter((c) => c.id !== id) }));
        sync(categoriasApi.remove(id), "removeCategoria");
      },

      // ---------------- Cartões ----------------
      addCartao: (nome) => {
        const id = crypto.randomUUID();
        _setState((s) => ({ ...s, cartoes: [...s.cartoes, { id, nome, faturaInicial: {} }] }));
        sync(cartoesApi.insert(id, nome), "addCartao");
      },
      updateCartao: (id, patch) => {
        _setState((s) => ({
          ...s,
          cartoes: s.cartoes.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        }));
        if (patch.nome !== undefined) sync(cartoesApi.update(id, { nome: patch.nome }), "updateCartao");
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
        _setState((s) => {
          const md = s.meses[mes];
          const exists = md.invoices.some((i) => i.cardId === cardId);
          const invoices = exists
            ? md.invoices.map((i) => (i.cardId === cardId ? { ...i, valorPago: valor } : i))
            : [...md.invoices, { cardId, valorPago: valor }];
          return { ...s, meses: { ...s.meses, [mes]: { ...md, invoices } } };
        });
        sync(mesApi.setInvoicePago(state.ano, mes, cardId, valor), "setInvoicePago");
      },

      // ---------------- Transações ----------------
      addTransaction: (mes, t) => {
        const id = crypto.randomUUID();
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: { ...s.meses, [mes]: { ...md, transactions: [{ ...t, id }, ...md.transactions] } },
          };
        });
        sync(transacoesApi.insert(id, mes, state.ano, t), "addTransaction");
        // Aporte em meta → soma no guardado (persiste via updateGoal).
        if (t.goalId && t.tipo === "saida") {
          const g = state.metas.find((m) => m.id === t.goalId);
          if (g) {
            const novo = g.guardado + t.valor;
            _setState((s) => ({ ...s, metas: s.metas.map((m) => (m.id === g.id ? { ...m, guardado: novo } : m)) }));
            sync(metasApi.update(g.id, { guardado: novo }), "addTransaction.goalGuardado");
          }
        }
        // Pagamento de dívida → registra no mês da Bola de Neve.
        if (t.snowballDebtId && t.tipo === "saida") {
          const debt = state.snowball.find((d) => d.id === t.snowballDebtId);
          if (debt) {
            // A transação já existe: aqui só criamos o lançamento no livro-razão
            // apontando pra ela (sem gerar saída duplicada).
            void snowballLedgerApi
              .registrar({
                dividaId: debt.id,
                tipo: "pagamento",
                valor: t.valor,
                data: t.data,
                transacaoId: id,
                valorEsperado: debt.prazoMeses > 0 ? debt.valorInicial / debt.prazoMeses : debt.minMensal,
              })
              .then(({ lancamento, valorAtual }) => {
                _setState((s) => ({
                  ...s,
                  snowball: s.snowball.map((d) =>
                    d.id === debt.id
                      ? {
                          ...d,
                          valorAtual,
                          lancamentos: [...d.lancamentos, lancamento],
                          pagamentos: pagamentosFromLedger([...d.lancamentos, lancamento]),
                        }
                      : d,
                  ),
                }));
              })
              .catch((e) => console.error("[finance] addTransaction.snowball", e));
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
              [mes]: { ...md, transactions: md.transactions.map((t) => (t.id === id ? { ...t, ...patch } : t)) },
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
      removeTransaction: (mes, id) => {
        const antiga = state.meses[mes].transactions.find((t) => t.id === id);
        _setState((s) => {
          const md = s.meses[mes];
          return { ...s, meses: { ...s.meses, [mes]: { ...md, transactions: md.transactions.filter((t) => t.id !== id) } } };
        });
        sync(transacoesApi.remove(id), "removeTransaction");
        // Reverter aporte de meta
        if (antiga?.goalId && antiga.tipo === "saida") {
          const g = state.metas.find((m) => m.id === antiga.goalId);
          if (g) {
            const novo = Math.max(0, g.guardado - antiga.valor);
            _setState((s) => ({ ...s, metas: s.metas.map((m) => (m.id === g.id ? { ...m, guardado: novo } : m)) }));
            sync(metasApi.update(g.id, { guardado: novo }), "removeTransaction.goalGuardado");
          }
        }
        // Reverter pagamento de dívida
        if (antiga?.snowballDebtId && antiga.tipo === "saida") {
          const debt = state.snowball.find((d) => d.id === antiga.snowballDebtId);
          if (debt) {
            void snowballLedgerApi
              .remover({ transacaoId: id, apagarTransacao: false })
              .then((valorAtual) => {
                _setState((s) => ({
                  ...s,
                  snowball: s.snowball.map((d) => {
                    if (d.id !== debt.id) return d;
                    const lancamentos = d.lancamentos.filter((l) => l.transacaoId !== id);
                    return {
                      ...d,
                      lancamentos,
                      pagamentos: pagamentosFromLedger(lancamentos),
                      valorAtual: valorAtual ?? d.valorAtual,
                    };
                  }),
                }));
              })
              .catch((e) => console.error("[finance] removeTransaction.snowball", e));
          }
        }
      },

      // ---------------- Dívidas ----------------
      addDebt: (mes, d) => {
        const id = crypto.randomUUID();
        _setState((s) => {
          const md = s.meses[mes];
          return { ...s, meses: { ...s.meses, [mes]: { ...md, debts: [...md.debts, { ...d, id }] } } };
        });
        sync(dividasApi.insert(id, state.ano, mes, d), "addDebt");
      },
      updateDebt: (mes, id, patch) => {
        _setState((s) => {
          const md = s.meses[mes];
          return { ...s, meses: { ...s.meses, [mes]: { ...md, debts: md.debts.map((d) => (d.id === id ? { ...d, ...patch } : d)) } } };
        });
        const dbPatch: Record<string, unknown> = {};
        if (patch.nome !== undefined) dbPatch.nome = patch.nome;
        if (patch.data !== undefined) dbPatch.data = patch.data;
        if (patch.estimado !== undefined) dbPatch.estimado = patch.estimado;
        if (patch.valorPago !== undefined) dbPatch.valor_pago = patch.valorPago;
        sync(dividasApi.update(id, dbPatch), "updateDebt");
      },
      removeDebt: (mes, id) => {
        _setState((s) => {
          const md = s.meses[mes];
          return { ...s, meses: { ...s.meses, [mes]: { ...md, debts: md.debts.filter((d) => d.id !== id) } } };
        });
        sync(dividasApi.remove(id), "removeDebt");
      },

      // ---------------- Contribuições ----------------
      addContribution: (mes, c) => {
        const id = crypto.randomUUID();
        _setState((s) => {
          const md = s.meses[mes];
          return { ...s, meses: { ...s.meses, [mes]: { ...md, contributions: [...md.contributions, { ...c, id }] } } };
        });
        sync(contribuicoesApi.insert(id, state.ano, mes, c), "addContribution");
      },
      updateContribution: (mes, id, patch) => {
        _setState((s) => {
          const md = s.meses[mes];
          return {
            ...s,
            meses: { ...s.meses, [mes]: { ...md, contributions: md.contributions.map((c) => (c.id === id ? { ...c, ...patch } : c)) } },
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
          return { ...s, meses: { ...s.meses, [mes]: { ...md, contributions: md.contributions.filter((c) => c.id !== id) } } };
        });
        sync(contribuicoesApi.remove(id), "removeContribution");
      },

      // ---------------- Recorrências ----------------
      addRecurrence: (r) => {
        const id = crypto.randomUUID();
        _setState((s) => ({ ...s, recorrencias: [...s.recorrencias, { ...r, id, aplicadoEm: [] }] }));
        sync(recorrenciasApi.insert(id, r), "addRecurrence");
      },
      updateRecurrence: (id, patch) => {
        _setState((s) => ({ ...s, recorrencias: s.recorrencias.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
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
            Object.entries(s.meses).map(([k, md]) => [k, { ...md, transactions: md.transactions.filter((t) => t.recurrenceId !== id) }]),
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
            sync(transacoesApi.insert(novaTransacao.id, mes, s.ano, novaTransacao), "applyRecurrences.insert");
            sync(
              recorrenciasApi.markApplied(r.id, novoAplicadoEm.map((m) => periodoKey(s.ano, m))),
              "applyRecurrences.markApplied",
            );
            return { ...r, aplicadoEm: novoAplicadoEm };
          });
          if (count === 0) return s;
          return { ...s, recorrencias: updatedRec, meses: { ...s.meses, [mes]: { ...md, transactions: [...novas, ...md.transactions] } } };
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
        _setState((s) => ({ ...s, metas: s.metas.map((g) => (g.id === id ? { ...g, ...patch } : g)) }));
        const dbPatch: Record<string, unknown> = {};
        if (patch.nome !== undefined) dbPatch.nome = patch.nome;
        if (patch.alvo !== undefined) dbPatch.alvo = patch.alvo;
        if (patch.guardado !== undefined) dbPatch.guardado = patch.guardado;
        if (patch.prazo !== undefined) dbPatch.prazo = patch.prazo;
        if (patch.cor !== undefined) dbPatch.cor = patch.cor;
        if (patch.descricao !== undefined) dbPatch.descricao = patch.descricao;
        if (patch.contribuicaoMensal !== undefined) dbPatch.contribuicao_mensal = patch.contribuicaoMensal;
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
        _setState((s) => ({ ...s, snowball: s.snowball.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));
        const dbPatch: Record<string, unknown> = {};
        if (patch.nome !== undefined) dbPatch.nome = patch.nome;
        if (patch.valorInicial !== undefined) dbPatch.valor_inicial = patch.valorInicial;
        if (patch.valorAtual !== undefined) dbPatch.valor_atual = patch.valorAtual;
        if (patch.prazoMeses !== undefined) dbPatch.prazo_meses = patch.prazoMeses;
        if (patch.minMensal !== undefined) dbPatch.min_mensal = patch.minMensal;
        if (patch.dataInicio !== undefined) dbPatch.data_inicio = patch.dataInicio;
        if (patch.cor !== undefined) dbPatch.cor = patch.cor;
        if (patch.notas !== undefined) dbPatch.notas = patch.notas;
        sync(snowballApi.update(id, dbPatch), "updateSnowball");
      },
      removeSnowball: (id) => {
        _setState((s) => ({ ...s, snowball: s.snowball.filter((d) => d.id !== id) }));
        sync(snowballApi.remove(id), "removeSnowball");
      },

      // Livro-razão: o banco é quem grava o lançamento, cria a saída real no
      // extrato (quando há categoria) e recalcula o saldo — tudo numa chamada.
      addDebtLedger: async (input) => {
        try {
          const { lancamento, valorAtual } = await snowballLedgerApi.registrar(input);
          _setState((s) => ({
            ...s,
            snowball: s.snowball.map((d) =>
              d.id === input.dividaId
                ? {
                    ...d,
                    valorAtual,
                    lancamentos: [...d.lancamentos, lancamento],
                    pagamentos: pagamentosFromLedger([...d.lancamentos, lancamento]),
                  }
                : d,
            ),
          }));
          if (lancamento.transacaoId) await reload();
          return true;
        } catch (e) {
          console.error("[finance] addDebtLedger", e);
          toast.error(
            "Não consegui registrar o lançamento da dívida. Verifique se a atualização do banco (db/20260804_dividas_lancamentos.sql) já foi aplicada.",
          );
          return false;
        }
      },
      removeDebtLedger: async (dividaId, lancamentoId) => {
        const alvo = state.snowball
          .find((d) => d.id === dividaId)
          ?.lancamentos.find((l) => l.id === lancamentoId);
        try {
          const valorAtual = await snowballLedgerApi.remover({ lancamentoId });
          _setState((s) => ({
            ...s,
            snowball: s.snowball.map((d) => {
              if (d.id !== dividaId) return d;
              const lancamentos = d.lancamentos.filter((l) => l.id !== lancamentoId);
              return {
                ...d,
                lancamentos,
                pagamentos: pagamentosFromLedger(lancamentos),
                valorAtual: valorAtual ?? d.valorAtual,
              };
            }),
          }));
          if (alvo?.transacaoId) await reload();
          return true;
        } catch (e) {
          console.error("[finance] removeDebtLedger", e);
          toast.error("Não consegui apagar o lançamento.");
          return false;
        }
      },


      // ---------------- Plano ----------------
      copyPlanFromPreviousMonth: (mes) => {
        let ok = false;
        _setState((s) => {
          const idx = MONTHS.findIndex((m) => m.key === mes);
          if (idx <= 0) return s;
          const prev = MONTHS[idx - 1].key;
          const prevMd = s.meses[prev];
          const md = s.meses[mes];
          ok = true;
          for (const grupo of ["entradas", "essenciais", "naoEssenciais"] as const) {
            for (const row of prevMd[grupo]) {
              sync(mesApi.setEstimado(s.ano, mes, grupo, row.categoriaId, row.estimado), "copyPlanFromPreviousMonth");
            }
          }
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

      resetAll: () => {
        _setState(skeletonState());
        setLoading(true);
        resetAllCloud()
          .then(() => loadFinanceState(new Date().getFullYear()))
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
            for (const c of parsed.categorias) sync(categoriasApi.insert(c.id, c.nome, c.grupo), "importJSON.categoria");
            for (const c of parsed.cartoes) {
              sync(cartoesApi.insert(c.id, c.nome), "importJSON.cartao");
              for (const [mes, valor] of Object.entries(c.faturaInicial ?? {})) {
                sync(cartoesApi.setFaturaInicial(c.id, parsed.ano, mes as MonthKey, valor as number), "importJSON.faturaInicial");
              }
            }
            for (const [mes, md] of Object.entries(parsed.meses) as [MonthKey, MonthData][]) {
              for (const grupo of ["entradas", "essenciais", "naoEssenciais"] as const) {
                for (const row of md[grupo]) sync(mesApi.setEstimado(parsed.ano, mes, grupo, row.categoriaId, row.estimado), "importJSON.estimado");
              }
              for (const inv of md.invoices) sync(mesApi.setInvoicePago(parsed.ano, mes, inv.cardId, inv.valorPago), "importJSON.invoice");
              for (const t of md.transactions) sync(transacoesApi.insert(t.id, mes, parsed.ano, t), "importJSON.transacao");
              for (const d of md.debts) sync(dividasApi.insert(d.id, parsed.ano, mes, d), "importJSON.divida");
              for (const c of md.contributions) sync(contribuicoesApi.insert(c.id, parsed.ano, mes, c), "importJSON.contribuicao");
              if (md.notas) sync(mesApi.setNotas(parsed.ano, mes, md.notas), "importJSON.notas");
            }
            for (const r of parsed.recorrencias) sync(recorrenciasApi.insert(r.id, r), "importJSON.recorrencia");
            for (const g of parsed.metas) sync(metasApi.insert(g.id, g), "importJSON.meta");
            for (const d of parsed.snowball) sync(snowballApi.insert(d.id, d), "importJSON.snowball");
          })();
          return true;
        } catch {
          return false;
        }
      },
    }),
    [state, setState, patchMonth, loading],
  );

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance(): Ctx {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error("useFinance must be used within FinanceProvider");
  return ctx;
}

// === Selectors / derivações (inalterado — operam 100% em memória) ===

export function monthSummary(state: FinanceState, mes: MonthKey) {
  const md = state.meses[mes];
  const cats = new Map(state.categorias.map((c) => [c.id, c]));
  const periodo = periodoKey(state.ano, mes);

  const entradaEstimada = md.entradas.reduce((a, b) => a + (b.estimado || 0), 0);
  const essencialEstimado = md.essenciais.reduce((a, b) => a + (b.estimado || 0), 0);
  const naoEssEstimado = md.naoEssenciais.reduce((a, b) => a + (b.estimado || 0), 0);
  const dividasEstimado =
    md.debts.reduce((a, b) => a + (b.estimado || 0), 0) +
    state.snowball
      .filter((d) => d.valorAtual > 0 || (d.pagamentos[periodo] || 0) > 0)
      .reduce((a, d) => a + (d.prazoMeses > 0 ? d.valorInicial / d.prazoMeses : d.minMensal), 0);
  const contribEstimada = md.contributions.reduce((a, b) => a + (b.estimado || 0), 0);

  const txByCat: Record<string, number> = {};
  let entradaReal = 0;
  let saidaReal = 0;
  let pagoNoCartao = 0;
  let pagoAVista = 0;
  let pagoNoProxMes = 0;

  for (const t of md.transactions) {
    txByCat[t.categoriaId] = (txByCat[t.categoriaId] || 0) + t.valor;
    if (t.tipo === "entrada") entradaReal += t.valor;
    else if (t.snowballDebtId) {
      // Pagamento de dívida da Bola de Neve: entra no total via `dividasPagas`
      // (somado direto de state.snowball.pagamentos). Não soma aqui de novo,
      // senão o mesmo pagamento conta duas vezes no saldo do mês.
    } else {
      saidaReal += t.valor;
      if (t.cardId) pagoNoCartao += t.valor;
      else pagoAVista += t.valor;
      if (t.proxMes) pagoNoProxMes += t.valor;
    }
  }

  const realPorCategoria = (id: string) => txByCat[id] || 0;

  const faturaPaga = md.invoices.reduce((a, b) => a + (b.valorPago || 0), 0);
  const dividasPagas =
    md.debts.reduce((a, b) => a + (b.valorPago || 0), 0) +
    state.snowball.reduce((a, d) => a + (d.pagamentos[periodo] || 0), 0);
  const contribFeitas = md.contributions.reduce((a, b) => a + (b.valorPosto || 0), 0);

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

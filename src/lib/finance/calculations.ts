/**
 * Cálculos financeiros puros — testáveis e reutilizáveis.
 * Não dependem de estado externo além dos parâmetros.
 */

import type { FinanceState, MonthKey, SnowballDebt } from "./types";
import { MONTHS, parcelaOf } from "./types";
import { monthSummary } from "./summary";
import { parcelaDoMes } from "./debts";

// ============= Juros compostos =============

/** Valor futuro de uma série com aportes mensais. FV = PV(1+i)^n + PMT * ((1+i)^n - 1)/i */
export function valorFuturo(
  capitalInicial: number,
  aporteMensal: number,
  taxaMensal: number,
  meses: number,
): number {
  if (meses <= 0) return capitalInicial;
  if (taxaMensal === 0) return capitalInicial + aporteMensal * meses;
  const fator = Math.pow(1 + taxaMensal, meses);
  return capitalInicial * fator + aporteMensal * ((fator - 1) / taxaMensal);
}

/** Meses necessários pra atingir um alvo com aporte mensal constante. */
export function mesesParaMeta(
  capitalInicial: number,
  aporteMensal: number,
  taxaMensal: number,
  alvo: number,
): number {
  if (capitalInicial >= alvo) return 0;
  if (aporteMensal <= 0 && taxaMensal <= 0) return Infinity;
  if (taxaMensal === 0) return Math.ceil((alvo - capitalInicial) / aporteMensal);
  // ln((alvo * i + PMT) / (PV * i + PMT)) / ln(1 + i)
  const num = alvo * taxaMensal + aporteMensal;
  const den = capitalInicial * taxaMensal + aporteMensal;
  if (den <= 0) return Infinity;
  const meses = Math.log(num / den) / Math.log(1 + taxaMensal);
  return meses > 0 && isFinite(meses) ? Math.ceil(meses) : Infinity;
}

/** Converte taxa anual (ex: 0.1165 = 11,65%) para taxa mensal equivalente. */
export function anualParaMensal(taxaAnual: number): number {
  return Math.pow(1 + taxaAnual, 1 / 12) - 1;
}

/**
 * Inverso de `mesesParaMeta`: dado um alvo e um prazo em meses, quanto
 * precisa aportar por mês pra chegar lá — ex.: "quero um Kindle de R$ 900
 * daqui a 11 meses (Prime Day), quanto guardo por mês?".
 *
 * PMT que resolve FV = PV*(1+i)^n + PMT * ((1+i)^n - 1)/i pra PMT:
 *   PMT = (FV - PV*(1+i)^n) * i / ((1+i)^n - 1)
 *
 * `taxaMensal` é opcional (default 0 = sem render nada, cofrinho parado).
 * Se quiser considerar rendimento (poupança/CDB/Selic), passe a taxa mensal
 * de `OPCOES_RENDA_FIXA` — o aporte sugerido sai um pouco menor porque os
 * juros ajudam a completar a meta.
 */
export function aporteMensalNecessario(
  alvo: number,
  capitalInicial: number,
  mesesRestantes: number,
  taxaMensal = 0,
): number {
  const faltam = alvo - capitalInicial;
  if (faltam <= 0) return 0; // meta já batida
  if (mesesRestantes <= 0) return faltam; // prazo é agora: guarda tudo de uma vez
  if (taxaMensal === 0) return faltam / mesesRestantes;
  const fator = Math.pow(1 + taxaMensal, mesesRestantes);
  const pmt = ((alvo - capitalInicial * fator) * taxaMensal) / (fator - 1);
  return Math.max(0, pmt);
}

// ============= Rentabilidades de referência (Brasil, jul/2026, indicativas) =============

export interface OpcaoRenda {
  id: string;
  nome: string;
  taxaMensal: number;
  descricao: string;
}

export const OPCOES_RENDA_FIXA: OpcaoRenda[] = [
  { id: "selic", nome: "Tesouro Selic (100% CDI)", taxaMensal: 0.00923, descricao: "Liquidez diária, isento IR só p/ LCI/LCA" },
  { id: "cdb", nome: "CDB liquidez diária (100% CDI)", taxaMensal: 0.00923, descricao: "Garantia FGC até 250k por instituição" },
  { id: "nubank", nome: "Caixinha do Nubank", taxaMensal: 0.00923, descricao: "100% CDI, resgate imediato" },
  { id: "poupanca", nome: "Poupança", taxaMensal: 0.005, descricao: "Isento IR mas rende bem menos" },
];

// ============= Health Score =============

export interface HealthComponente {
  chave: string;
  label: string;
  valor: number; // 0-100
  peso: number;
  descricao: string;
}

export interface HealthScore {
  total: number; // 0-100
  cor: "success" | "warning" | "danger" | "neutral";
  faixa: string;
  componentes: HealthComponente[];
}

/**
 * Score financeiro do mês (0-100). Componentes:
 *  - Aderência ao plano (real vs estimado) — 25%
 *  - Taxa de poupança (saldo / entradas) — 25%
 *  - Cobertura da reserva (opcional, meses acumulados) — 20%
 *  - Comprometimento com dívidas (idealmente < 30%) — 15%
 *  - Não estourar cartão — 15%
 */
export function calcHealthScore(
  state: FinanceState,
  mes: MonthKey,
  opts: { reservaAtual?: number; reservaAlvo?: number } = {},
): HealthScore {
  const s = monthSummary(state, mes);
  const componentes: HealthComponente[] = [];

  // 1) Aderência ao plano — quão próximo o real ficou do estimado (só se planejou)
  let aderencia = 50;
  if (s.saidaEstimadaTotal > 0) {
    const razao = s.saidaRealTotal / s.saidaEstimadaTotal;
    if (razao <= 1) aderencia = 100;
    else if (razao <= 1.1) aderencia = 80;
    else if (razao <= 1.25) aderencia = 55;
    else if (razao <= 1.5) aderencia = 30;
    else aderencia = 10;
  }
  componentes.push({
    chave: "aderencia",
    label: "Aderência ao plano",
    valor: aderencia,
    peso: 25,
    descricao:
      s.saidaEstimadaTotal > 0
        ? `Real ${((s.saidaRealTotal / s.saidaEstimadaTotal) * 100).toFixed(0)}% do estimado`
        : "Defina estimativas pra medir",
  });

  // 2) Taxa de poupança — saldo positivo / entradas
  let poupanca = 0;
  if (s.entradaReal > 0) {
    const taxa = s.saldoReal / s.entradaReal;
    if (taxa >= 0.3) poupanca = 100;
    else if (taxa >= 0.2) poupanca = 85;
    else if (taxa >= 0.1) poupanca = 65;
    else if (taxa >= 0.05) poupanca = 45;
    else if (taxa >= 0) poupanca = 25;
    else poupanca = 0;
  }
  componentes.push({
    chave: "poupanca",
    label: "Taxa de poupança",
    valor: poupanca,
    peso: 25,
    descricao:
      s.entradaReal > 0
        ? `${((s.saldoReal / s.entradaReal) * 100).toFixed(0)}% do que entrou sobrou`
        : "Sem entradas registradas",
  });

  // 3) Cobertura da reserva
  let reservaScore = 50;
  if (opts.reservaAtual != null && opts.reservaAlvo && opts.reservaAlvo > 0) {
    const cob = opts.reservaAtual / opts.reservaAlvo;
    reservaScore = Math.min(100, Math.round(cob * 100));
  }
  componentes.push({
    chave: "reserva",
    label: "Reserva de emergência",
    valor: reservaScore,
    peso: 20,
    descricao:
      opts.reservaAtual != null && opts.reservaAlvo
        ? `${((opts.reservaAtual / opts.reservaAlvo) * 100).toFixed(0)}% do alvo ideal`
        : "Configure em Reserva",
  });

  // 4) Comprometimento com dívidas — idealmente < 30% das entradas
  let dividas = 100;
  if (s.entradaReal > 0) {
    const comp = (s.dividasPagas + s.faturaPaga) / s.entradaReal;
    if (comp <= 0.2) dividas = 100;
    else if (comp <= 0.3) dividas = 80;
    else if (comp <= 0.4) dividas = 60;
    else if (comp <= 0.5) dividas = 35;
    else dividas = 15;
  }
  componentes.push({
    chave: "dividas",
    label: "Comprometimento com dívidas",
    valor: dividas,
    peso: 15,
    descricao:
      s.entradaReal > 0
        ? `${(((s.dividasPagas + s.faturaPaga) / s.entradaReal) * 100).toFixed(0)}% das entradas foi p/ dívidas/cartão`
        : "—",
  });

  // 5) Cartão dentro do estimado
  let cartao = 100;
  if (s.cardFaturaEstimada > 0) {
    const usoCartao = s.pagoNoCartao / s.cardFaturaEstimada;
    if (usoCartao <= 1) cartao = 100;
    else if (usoCartao <= 1.15) cartao = 70;
    else if (usoCartao <= 1.3) cartao = 45;
    else cartao = 15;
  }
  componentes.push({
    chave: "cartao",
    label: "Controle do cartão",
    valor: cartao,
    peso: 15,
    descricao:
      s.cardFaturaEstimada > 0
        ? `${((s.pagoNoCartao / s.cardFaturaEstimada) * 100).toFixed(0)}% da fatura estimada usado`
        : "Sem cartão ativo",
  });

  const totalPesos = componentes.reduce((a, c) => a + c.peso, 0);
  const total = Math.round(
    componentes.reduce((a, c) => a + (c.valor * c.peso) / totalPesos, 0),
  );

  let cor: HealthScore["cor"] = "neutral";
  let faixa = "Neutro";
  if (total >= 80) { cor = "success"; faixa = "Excelente"; }
  else if (total >= 60) { cor = "success"; faixa = "Saudável"; }
  else if (total >= 40) { cor = "warning"; faixa = "Atenção"; }
  else { cor = "danger"; faixa = "Crítico"; }

  return { total, cor, faixa, componentes };
}

// ============= Projeção 12 meses =============

export interface PremissasProjecao {
  temBaseSuficiente: boolean;
  entradasRecorrentes: number;
  recorrenciasSaida: number;
  /** Soma das parcelas de dívida COM VENCIMENTO nos meses projetados (não é valor mensal fixo). */
  dividasParcelas: number;
  /** Saídas recorrentes por mês (as parcelas de dívida variam por mês e ficam em dividasParcelas). */
  saidasConhecidas: number;
  motivoSemBase?: string;
}

export interface PontoProjecao {
  mes: string;
  mesKey: MonthKey;
  ano: number;
  entradas: number;
  saidas: number;
  saldoMes: number;
  saldoAcumulado: number;
  fonte: "real" | "projetado";
  detalhes?: {
    recorrenciasEntrada: number;
    recorrenciasSaida: number;
    dividasParcelas: number;
  };
}

export interface ResultadoProjecao {
  pontos: PontoProjecao[];
  premissas: PremissasProjecao;
}

/**
 * Projeção prudente dos próximos meses:
 * - Meses passados e atual: dados reais consolidados (não extrapola entradas avulsas como empréstimos).
 * - Meses futuros: usa estritamente recorrências ativas e parcelas de dívidas conhecidas.
 * - Se não houver recorrências nem dívidas cadastradas, sinaliza semBaseSuficiente.
 */
export function projetar12Meses(state: FinanceState, hoje: Date = new Date()): ResultadoProjecao {
  const mesAtualIdx = hoje.getMonth();
  const anoAtual = hoje.getFullYear();

  // 1. Entradas recorrentes cadastradas
  const recEntradas = state.recorrencias
    .filter((r) => r.ativo && r.tipo === "entrada")
    .reduce((a, b) => a + b.valor, 0);

  // 2. Saídas recorrentes cadastradas
  const recSaidas = state.recorrencias
    .filter((r) => r.ativo && r.tipo === "saida")
    .reduce((a, b) => a + b.valor, 0);

  // 3. Parcelas de dívida: só entram nos meses em que a parcela tem vencimento
  // (regra única em debts.ts). Nunca o saldo total. O saldo restante de cada
  // dívida vai caindo conforme as parcelas projetadas, então a última parcela
  // é limitada ao que ainda falta.
  const restante = new Map<string, number>(
    state.snowball.filter((d) => d.valorAtual > 0).map((d) => [d.id, d.valorAtual]),
  );
  const parcelasDividas = (ano: number, mesKey: MonthKey): number => {
    let total = 0;
    for (const d of state.snowball) {
      const falta = restante.get(d.id) ?? 0;
      if (falta <= 0) continue;
      const p = Math.min(parcelaDoMes(d, ano, mesKey), falta);
      if (p <= 0) continue;
      restante.set(d.id, falta - p);
      total += p;
    }
    return total;
  };

  // Meses em ordem cronológica (as parcelas dependem do saldo restante).
  const meses = [];
  for (let offset = -5; offset <= 6; offset++) {
    const d = new Date(anoAtual, mesAtualIdx + offset, 1);
    const idx = d.getMonth();
    const ano = d.getFullYear();
    meses.push({ idx, ano, mesKey: MONTHS[idx].key, real: ano === state.ano && offset <= 0 });
  }
  const dividasDoMes = meses.map((m) => (m.real ? 0 : parcelasDividas(m.ano, m.mesKey)));
  const dividasParcelas = dividasDoMes.reduce((a, b) => a + b, 0);

  // Base suficiente requer pelo menos alguma recorrência ou parcela de dívida com vencimento
  const temBaseSuficiente = recEntradas > 0 || recSaidas > 0 || dividasParcelas > 0;

  const premissas: PremissasProjecao = {
    temBaseSuficiente,
    entradasRecorrentes: recEntradas,
    recorrenciasSaida: recSaidas,
    dividasParcelas,
    saidasConhecidas: recSaidas,
    motivoSemBase: !temBaseSuficiente
      ? "Nenhuma recorrência ativa ou dívida com parcela cadastrada para projetar os próximos meses com segurança."
      : undefined,
  };

  const pontos: PontoProjecao[] = [];
  let saldoAcum = 0;

  meses.forEach((m, i) => {
    let entradas = 0;
    let saidas = 0;
    let fonte: PontoProjecao["fonte"] = "projetado";

    // Mês passado ou mês corrente do ano ativo: usa números reais do mês
    if (m.real) {
      const s = monthSummary(state, m.mesKey);
      entradas = s.entradaReal;
      saidas = s.saidaRealTotal;
      fonte = "real";
    } else {
      // Meses futuros: recorrências conhecidas + parcelas de dívida com vencimento no mês
      entradas = recEntradas;
      saidas = recSaidas + dividasDoMes[i];
    }

    const saldoMes = entradas - saidas;
    saldoAcum += saldoMes;

    pontos.push({
      mes: `${MONTHS[m.idx].short}/${String(m.ano).slice(-2)}`,
      mesKey: m.mesKey,
      ano: m.ano,
      entradas,
      saidas,
      saldoMes,
      saldoAcumulado: saldoAcum,
      fonte,
      detalhes: {
        recorrenciasEntrada: recEntradas,
        recorrenciasSaida: recSaidas,
        dividasParcelas: dividasDoMes[i],
      },
    });
  });

  return { pontos, premissas };
}


// ============= Comparador de estratégia: Bola de Neve vs Avalanche =============

export type EstrategiaOrdenacao = "snowball" | "avalanche";

export interface SimulacaoResultado {
  meses: number;
  jurosTotalPago: number;
  /** Ordem em que cada dívida é quitada (id + em qual mês). */
  ordemQuitacao: { id: string; nome: string; mesQuitacao: number }[];
}

/**
 * Simula mês a mês a quitação de um conjunto de dívidas, pagando o mínimo de
 * cada uma e direcionando todo o excedente do aporte mensal pra UMA dívida
 * por vez — a "prioritária" segundo a estratégia escolhida:
 *   snowball  = menor valor atual primeiro (o que já está implementado no app)
 *   avalanche = maior taxa de juros mensal primeiro (economiza mais em juros)
 * Dívidas sem taxa de juros informada são tratadas como 0% pro cálculo de
 * avalanche (não distorce a simulação, só não ganham prioridade por juros).
 * Simulação para em 600 meses (50 anos) como proteção contra loop infinito
 * caso o aporte não cubra nem os mínimos.
 */
export function simularEstrategia(
  debts: Pick<SnowballDebt, "id" | "nome" | "valorAtual" | "taxaJurosMensal" | "prazoMeses" | "minMensal" | "valorInicial">[],
  aporteMensalTotal: number,
  estrategia: EstrategiaOrdenacao,
): SimulacaoResultado {
  type Linha = { id: string; nome: string; saldo: number; jurosMensal: number; minimo: number };
  let linhas: Linha[] = debts
    .filter((d) => d.valorAtual > 0)
    .map((d) => ({
      id: d.id,
      nome: d.nome,
      saldo: d.valorAtual,
      jurosMensal: (d.taxaJurosMensal ?? 0) / 100,
      minimo: Math.min(parcelaOf(d), d.valorAtual),
    }));

  const ordemQuitacao: SimulacaoResultado["ordemQuitacao"] = [];
  let jurosTotalPago = 0;
  let mes = 0;

  while (linhas.length > 0 && mes < 600) {
    mes += 1;
    // Juros do mês incide sobre o saldo de cada dívida antes do pagamento.
    for (const l of linhas) {
      const juros = l.saldo * l.jurosMensal;
      jurosTotalPago += juros;
      l.saldo += juros;
    }

    let disponivel = aporteMensalTotal;
    // Paga o mínimo de todas primeiro.
    for (const l of linhas) {
      const pago = Math.min(l.minimo, l.saldo, disponivel);
      l.saldo -= pago;
      disponivel -= pago;
    }
    // Excedente vai inteiro pra prioritária da estratégia.
    if (disponivel > 0) {
      const ordenadas = [...linhas].sort((a, b) =>
        estrategia === "snowball" ? a.saldo - b.saldo : b.jurosMensal - a.jurosMensal,
      );
      for (const l of ordenadas) {
        if (disponivel <= 0) break;
        const pago = Math.min(l.saldo, disponivel);
        l.saldo -= pago;
        disponivel -= pago;
      }
    }

    const quitadasAgora = linhas.filter((l) => l.saldo <= 0.01);
    for (const l of quitadasAgora) ordemQuitacao.push({ id: l.id, nome: l.nome, mesQuitacao: mes });
    linhas = linhas.filter((l) => l.saldo > 0.01);

    // Aporte não cobre nem os mínimos — nunca vai zerar, para aqui.
    if (disponivel < 0 && quitadasAgora.length === 0 && mes > 1) break;
  }

  return { meses: mes, jurosTotalPago, ordemQuitacao };
}

// ============= Custo essencial mensal (pra reserva) =============

/** Soma o estimado de essenciais no mês, ou média se mês vazio. */
export function custoEssencialMensal(state: FinanceState, mes: MonthKey): number {
  const s = monthSummary(state, mes);
  if (s.essencialEstimado > 0) return s.essencialEstimado;
  // Fallback: média dos meses que tenham estimativa
  const meses = MONTHS.map((m) => monthSummary(state, m.key).essencialEstimado).filter((v) => v > 0);
  if (!meses.length) return 0;
  return meses.reduce((a, b) => a + b, 0) / meses.length;
}


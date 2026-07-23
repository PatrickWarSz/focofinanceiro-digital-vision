/**
 * Alertas inteligentes — puros, sem side-effects.
 * Detectam problemas relevantes no mês atual.
 */

import type { FinanceState, MonthKey } from "./types";
import { MONTHS } from "./types";
import { monthSummary } from "./store";

export type AlertLevel = "danger" | "warning" | "info" | "success";

export interface FinanceAlert {
  id: string;
  level: AlertLevel;
  titulo: string;
  descricao: string;
  cta?: { label: string; to: string; params?: Record<string, string> };
}

export function computeAlerts(state: FinanceState, mes: MonthKey): FinanceAlert[] {
  const s = monthSummary(state, mes);
  const alerts: FinanceAlert[] = [];
  const monthLabel = MONTHS.find((m) => m.key === mes)?.label ?? mes;

  // 1) Saldo negativo projetado
  if (s.entradaReal > 0 && s.saldoReal < 0) {
    alerts.push({
      id: "saldo-negativo",
      level: "danger",
      titulo: "Saldo negativo neste mês",
      descricao: `Você já gastou R$ ${Math.abs(s.saldoReal).toFixed(2)} a mais do que entrou em ${monthLabel}.`,
    });
  }

  // 2) Estouro de orçamento por categoria (real > estimado + 20%)
  const estouros: { nome: string; real: number; est: number }[] = [];
  const cats = state.meses[mes];
  for (const grupo of ["essenciais", "naoEssenciais"] as const) {
    for (const row of cats[grupo]) {
      if (row.estimado <= 0) continue;
      const real = s.realPorCategoria(row.categoriaId);
      if (real > row.estimado * 1.2) {
        const nome = state.categorias.find((c) => c.id === row.categoriaId)?.nome ?? "—";
        estouros.push({ nome, real, est: row.estimado });
      }
    }
  }
  if (estouros.length > 0) {
    const top = estouros.sort((a, b) => b.real / b.est - a.real / a.est).slice(0, 3);
    alerts.push({
      id: "estouro-orcamento",
      level: "warning",
      titulo: `${estouros.length} categoria${estouros.length > 1 ? "s" : ""} acima do estimado`,
      descricao: top
        .map((e) => `${e.nome} (R$ ${e.real.toFixed(0)} de R$ ${e.est.toFixed(0)})`)
        .join(" · "),
    });
  }

  // 3) Fatura de cartão vai estourar (uso real > estimado)
  if (s.cardFaturaEstimada > 0 && s.pagoNoCartao > s.cardFaturaEstimada * 1.1) {
    alerts.push({
      id: "cartao-estouro",
      level: "warning",
      titulo: "Cartão passando da fatura estimada",
      descricao: `Você já gastou R$ ${s.pagoNoCartao.toFixed(0)} no cartão este mês (estimava R$ ${s.cardFaturaEstimada.toFixed(0)}).`,
    });
  }

  // 4) Dívidas: se há bola de neve e nada foi pago neste mês
  const dividasAtivas = state.snowball.filter((d) => d.valorAtual > 0);
  if (dividasAtivas.length > 0 && s.dividasPagas === 0) {
    const foco = dividasAtivas.sort((a, b) => a.valorAtual - b.valorAtual)[0];
    alerts.push({
      id: "divida-sem-pagto",
      level: "info",
      titulo: "Nenhuma dívida paga em " + monthLabel,
      descricao: `Comece pela menor: ${foco.nome} — falta R$ ${foco.valorAtual.toFixed(0)}.`,
      cta: { label: "Ir pra Bola de Neve", to: "/dividas" },
    });
  }

  // 5) Sem planejamento ainda
  if (s.entradaEstimada === 0 && s.essencialEstimado === 0 && s.naoEssEstimado === 0) {
    alerts.push({
      id: "sem-plano",
      level: "info",
      titulo: "Você ainda não planejou este mês",
      descricao: "Preencha os estimados na tabela de Entradas e Essenciais pra medir sua aderência.",
    });
  }

  // 6) Ótima taxa de poupança
  if (s.entradaReal > 0 && s.saldoReal / s.entradaReal >= 0.2) {
    alerts.push({
      id: "otima-poupanca",
      level: "success",
      titulo: `Você poupou ${((s.saldoReal / s.entradaReal) * 100).toFixed(0)}% este mês`,
      descricao: "Considere aportar o excedente na reserva ou em uma meta.",
      cta: { label: "Ir pras Metas", to: "/metas" },
    });
  }

  return alerts;
}

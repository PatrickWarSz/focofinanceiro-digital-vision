import { norm } from "../agent/resolve";
import { numberToMonthKey } from "./monthMap";
import type { CardInvoice, FaturaPagamento, FinanceState, MonthData, MonthKey } from "./types";

// Regras de pagamento de fatura usadas pela TELA e pela API de agentes (um módulo só).
// Princípio: o pagamento é UM registro. O "pago" da fatura é sempre valorBase + soma dos
// pagamentos, e é esse número (e só ele) que as contas do mês usam: nunca soma duas vezes.

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface LinhaPagamentoFatura {
  id: string;
  card_id: string;
  ano: number;
  mes: number;
  data: string;
  valor: number | string;
  origem?: string | null;
}

/**
 * Soma os pagamentos registrados ao "pago" de cada fatura. Mexe em `meses` (já montado a
 * partir das faturas antigas). Idempotente se chamado uma vez por carga.
 */
export function aplicarPagamentosFatura(
  meses: Record<MonthKey, MonthData>,
  linhas: LinhaPagamentoFatura[] | null | undefined,
): void {
  for (const l of linhas ?? []) {
    const md = meses[numberToMonthKey(Number(l.mes))];
    if (!md) continue;
    let inv = md.invoices.find((i) => i.cardId === l.card_id);
    if (!inv) {
      inv = { cardId: l.card_id, valorPago: 0 };
      md.invoices.push(inv);
    }
    if (inv.valorBase === undefined) inv.valorBase = inv.valorPago;
    const valor = Number(l.valor);
    inv.pagamentos = [...(inv.pagamentos ?? []), { id: l.id, data: l.data, valor, origem: l.origem ?? "manual" }];
    inv.valorPago = r2(inv.valorPago + valor);
  }
}

export const somaPagamentos = (inv: Pick<CardInvoice, "pagamentos"> | undefined): number =>
  r2((inv?.pagamentos ?? []).reduce((a, p) => a + p.valor, 0));

/**
 * A pessoa digitou um NOVO TOTAL pago na tabela. Devolve o valor que deve ficar no registro
 * antigo (valorBase) para o total fechar certo sem tocar nos pagamentos individuais.
 */
export function planejarNovoTotalPago(
  inv: Pick<CardInvoice, "pagamentos"> | undefined,
  novoTotal: number,
): { ok: true; valorBase: number } | { ok: false; minimo: number; mensagem: string } {
  const registrados = somaPagamentos(inv);
  const base = r2(novoTotal - registrados);
  if (base < 0) {
    return {
      ok: false,
      minimo: registrados,
      mensagem: `Esta fatura já tem R$ ${registrados.toFixed(2).replace(".", ",")} em pagamentos registrados (veja a lista abaixo). Para diminuir o total, apague um dos pagamentos.`,
    };
  }
  return { ok: true, valorBase: base };
}

export interface LancamentoParecidoComPagamento {
  id: string;
  data: string;
  descricao: string;
  valor: number;
}

/**
 * Lançamentos à vista que PARECEM ser este mesmo pagamento de fatura (mesmo valor e a
 * descrição fala em "fatura" ou no nome do cartão). Se o pagamento for registrado por cima
 * deles, a saída contaria duas vezes: quem registra avisa antes.
 */
export function possiveisPagamentosJaLancados(
  state: Pick<FinanceState, "meses" | "cartoes">,
  mesDoPagamento: MonthKey,
  cardId: string,
  valor: number,
): LancamentoParecidoComPagamento[] {
  const card = state.cartoes.find((c) => c.id === cardId);
  const nomeCartao = card ? norm(card.nome) : "";
  // O pagamento conta no mês indicado (coluna "Pago" da tela): o lançamento que o representa
  // está nesse mesmo mês.
  const meses: MonthKey[] = [mesDoPagamento];
  const achados: LancamentoParecidoComPagamento[] = [];
  for (const mk of meses) {
    for (const t of state.meses[mk]?.transactions ?? []) {
      if (t.tipo !== "saida" || t.cardId || t.proxMes) continue;
      if (Math.abs(t.valor - valor) > 0.005) continue;
      const d = norm(t.descricao ?? "");
      if (d.includes("fatura") || (nomeCartao && d.includes(nomeCartao))) {
        achados.push({ id: t.id, data: t.data, descricao: t.descricao, valor: t.valor });
      }
    }
  }
  return achados;
}

export type { FaturaPagamento };

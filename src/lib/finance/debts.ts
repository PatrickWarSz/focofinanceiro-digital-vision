import { MONTHS, parcelaOf, type MonthKey, type SnowballDebt } from "./types";

// Regra única de "quanto desta dívida entra no ESTIMADO de um mês".
// Usada pela tela (store/summary), pela API de agentes, pela projeção anual e
// pelo calendário — nenhum deles decide isso sozinho.
//
// O saldo total da dívida NUNCA é parcela: ele fica na Bola de Neve
// (valorAtual) e não entra no saldo estimado do mês.

export type DividaParaParcela = Pick<
  SnowballDebt,
  "valorInicial" | "prazoMeses" | "minMensal" | "aOrganizar" | "dataInicio"
>;

const EPS = 0.005;

function inicioDoPlano(dataInicio?: string): { ano: number; mesIdx: number } | null {
  const m = /^(\d{4})-(\d{2})-\d{2}/.exec(dataInicio ?? "");
  if (!m) return null;
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12) return null;
  return { ano: Number(m[1]), mesIdx: mes - 1 };
}

/**
 * Parcela da dívida com vencimento em (ano, mês). Sem parcela definida para o
 * mês, devolve 0.
 *
 * - "A organizar" (cadastro rápido, sem plano): 0.
 * - Com `dataInicio` (1ª parcela): a parcela vence todo mês a partir do mês de
 *   início, por `prazoMeses` meses (sem prazo: segue enquanto houver saldo).
 *   Antes do início ou depois do último mês do prazo: 0.
 * - Sem `dataInicio`, o plano não tem vencimento definido. Só conta como
 *   parcela mensal se for parcela de verdade (menor que o valor inicial,
 *   ex.: 12x de R$ 100 numa dívida de R$ 1.200). Prazo de 1 mês ou mínimo igual
 *   ao valor inicial é a dívida inteira — isso é quitação, não parcela, e dá 0.
 *
 * Não limita pelo saldo: quem acumula meses (projeção) aplica o teto do saldo
 * restante. Quem chama decide se a dívida está em aberto.
 */
export function parcelaDoMes(d: DividaParaParcela, ano: number, mes: MonthKey): number {
  const valor = parcelaOf(d); // já devolve 0 para "a organizar" e sem plano
  if (!(valor > 0)) return 0;

  const inicio = inicioDoPlano(d.dataInicio);
  if (inicio) {
    const mesIdx = MONTHS.findIndex((m) => m.key === mes);
    const k = (ano - inicio.ano) * 12 + (mesIdx - inicio.mesIdx);
    if (k < 0) return 0;
    if (d.prazoMeses && d.prazoMeses > 0 && k >= d.prazoMeses) return 0;
    return valor;
  }

  return valor < d.valorInicial - EPS ? valor : 0;
}

/** Soma das parcelas com vencimento no mês, das dívidas que contam naquele mês. */
export function dividasEstimadoDoMes(
  dividas: (DividaParaParcela & Pick<SnowballDebt, "valorAtual" | "lancamentos">)[],
  ano: number,
  mes: MonthKey,
): number {
  const periodo = `${ano}-${String(MONTHS.findIndex((m) => m.key === mes) + 1).padStart(2, "0")}`;
  return dividas
    .filter(
      (d) =>
        d.valorAtual > 0 ||
        // quitada neste mesmo mês: a parcela do mês continua no estimado
        d.lancamentos.some((l) => l.tipo === "pagamento" && l.dataLancamento.slice(0, 7) === periodo),
    )
    .reduce((a, d) => a + parcelaDoMes(d, ano, mes), 0);
}

import type { FinanceRows } from "../src/lib/finance/rows";

// Dados FICTÍCIOS de um mês (dezembro/2026) usados nos testes da API de agentes.
export const IDS = {
  salario: "c-salario",
  mercado: "c-mercado",
  aluguel: "c-aluguel",
  lazer: "c-lazer",
  parcelasDividas: "c-parcelas",
  pix: "c-pix",
  debito: "c-debito",
  aporte: "c-aporte",
  cartao: "k-cartao",
  divida: "d-divida",
};

export function rowsDezembro(extraTransacoes: Record<string, unknown>[] = []): FinanceRows {
  return {
    categorias: [
      { id: IDS.salario, nome: "Salário", grupo: "entrada" },
      { id: IDS.mercado, nome: "Mercado", grupo: "essencial" },
      { id: IDS.aluguel, nome: "Aluguel", grupo: "essencial" },
      { id: IDS.parcelasDividas, nome: "Parcelas de dívidas e empréstimos", grupo: "essencial" },
      { id: IDS.lazer, nome: "Lazer (cinema, restaurante)", grupo: "nao_essencial" },
      { id: IDS.pix, nome: "Pix", grupo: "pagamento" },
      { id: IDS.debito, nome: "Débito", grupo: "pagamento" },
      { id: IDS.aporte, nome: "Aporte reserva", grupo: "contribuicao" },
    ],
    cartoes: [{ id: IDS.cartao, nome: "Cartão Teste" }],
    fatura_inicial: [{ card_id: IDS.cartao, ano: 2026, mes: 12, valor: "100" }],
    estimativas: [
      { ano: 2026, mes: 12, grupo: "entradas", categoria_id: IDS.salario, estimado: "3000" },
      { ano: 2026, mes: 12, grupo: "essenciais", categoria_id: IDS.mercado, estimado: "600" },
      { ano: 2026, mes: 12, grupo: "essenciais", categoria_id: IDS.aluguel, estimado: "1000" },
      { ano: 2026, mes: 12, grupo: "naoEssenciais", categoria_id: IDS.lazer, estimado: "300" },
    ],
    transacoes: [
      { id: "t1", ano: 2026, mes: 12, data: "2026-12-05", tipo: "entrada", categoria_id: IDS.salario, descricao: "Salário", valor: "3000", forma_pagamento: "Pix", prox_mes: false },
      { id: "t2", ano: 2026, mes: 12, data: "2026-12-10", tipo: "saida", categoria_id: IDS.mercado, descricao: "Compras", valor: "120", forma_pagamento: "Débito", prox_mes: false },
      { id: "t3", ano: 2026, mes: 12, data: "2026-12-12", tipo: "saida", categoria_id: IDS.mercado, descricao: "Feira", valor: "80", forma_pagamento: "Pix", prox_mes: false },
      { id: "t4", ano: 2026, mes: 12, data: "2026-12-14", tipo: "saida", categoria_id: IDS.lazer, descricao: "Cinema", valor: "50", forma_pagamento: "Cartão Teste", card_id: IDS.cartao, prox_mes: false },
      { id: "t-debt", ano: 2026, mes: 12, data: "2026-12-11", tipo: "saida", categoria_id: IDS.parcelasDividas, descricao: "Pagamento — Dívida teste", valor: "200", forma_pagamento: "Pix", prox_mes: false },
      ...extraTransacoes,
    ],
    faturas: [],
    contribuicoes: [],
    recorrencias: [],
    metas: [],
    snowball: [
      { id: IDS.divida, nome: "Dívida teste", valor_inicial: "1000", valor_atual: "800", prazo_meses: null, min_mensal: "200" },
    ],
    dividas_lancamentos: [
      { id: "l1", divida_id: IDS.divida, tipo: "pagamento", valor: "200", data_lancamento: "2026-12-11", transacao_id: "t-debt", criado_em: "2026-12-11T10:00:00Z" },
    ],
    notas: [{ ano: 2026, mes: 12, notas: "Mês de teste" }],
  };
}

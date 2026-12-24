// Qual número é o destaque do mês e como cada um se chama. NENHUM cálculo muda aqui: só a escolha
// do que aparece grande e o nome de cada número.
//
//  - Fluxo do mês = entradas reais - saídas reais.
//  - Saldo em caixa = saldo inicial + fluxo do mês (o número que tem que bater com o banco).
// Com o saldo inicial informado, o destaque é o caixa e o fluxo aparece rotulado como fluxo.
// Sem saldo inicial, a tela diz isso em vez de fingir que o fluxo é o saldo da conta.

export interface EntradaDestaque {
  saldoInicial: number | null | undefined;
  saldoReal: number; // fluxo do mês
  saldoFinalReal: number; // caixa = saldo inicial + fluxo
  saldoEstimado: number; // fluxo estimado
}

export interface DestaqueDoMes {
  modo: "caixa" | "fluxo";
  /** Rótulo pequeno em cima do número grande (sem o nome do mês). */
  rotulo: string;
  valor: number;
  /** Linha do fluxo do mês, identificada como fluxo. No modo "fluxo" ela é o próprio destaque. */
  fluxo: { rotulo: string; valor: number; estimado: number; percentualDoEstimado: number | null };
  /** Só no modo "fluxo": explica que falta o saldo inicial. */
  aviso: string | null;
}

export function destaqueDoMes(e: EntradaDestaque): DestaqueDoMes {
  // Mesmo cálculo de antes: % do estimado compara fluxo com fluxo estimado.
  const pct = e.saldoEstimado !== 0 ? Math.round((e.saldoReal / e.saldoEstimado) * 100) : null;
  const fluxo = {
    rotulo: "Fluxo do mês (entradas − saídas)",
    valor: e.saldoReal,
    estimado: e.saldoEstimado,
    percentualDoEstimado: pct,
  };
  if (e.saldoInicial === null || e.saldoInicial === undefined) {
    return {
      modo: "fluxo",
      rotulo: "Fluxo do mês",
      valor: e.saldoReal,
      fluxo,
      aviso:
        "Você ainda não informou o saldo inicial deste mês. Este número é o fluxo (entradas − saídas), não o saldo da sua conta. Informe o saldo inicial logo abaixo para ver o saldo em caixa.",
    };
  }
  return { modo: "caixa", rotulo: "Saldo em caixa", valor: e.saldoFinalReal, fluxo, aviso: null };
}

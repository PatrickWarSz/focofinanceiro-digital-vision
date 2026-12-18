// Fluxo de saída (sem dependências do navegador, para poder testar).

export const MENSAGEM_PENDENCIAS =
  "Você tem lançamentos que ainda não foram enviados para a nuvem. Se sair agora, eles serão perdidos. Sair mesmo assim?";

export interface DependenciasSaida {
  /** Tenta enviar o que está na fila (com tempo limite). */
  drenarFila: () => Promise<void>;
  temPendencias: () => Promise<boolean>;
  confirmar: (mensagem: string) => boolean;
  encerrarSessao: () => Promise<void>;
  esquecerFilaEmMemoria: () => void;
  limparDadosLocais: () => Promise<unknown>;
}

export type ResultadoSaida = "saiu" | "cancelado";

export async function executarSaida(dep: DependenciasSaida, tempoLimiteMs = 5000): Promise<ResultadoSaida> {
  // 1. Tenta mandar o que ficou pendente, sem travar o logout se a rede estiver ruim.
  try {
    await Promise.race([
      dep.drenarFila(),
      new Promise<void>((resolve) => setTimeout(resolve, tempoLimiteMs)),
    ]);
  } catch {
    /* segue: a pergunta abaixo protege o usuário */
  }

  // 2. Se ainda sobrou coisa, ninguém perde lançamento sem saber.
  let pendente = false;
  try {
    pendente = await dep.temPendencias();
  } catch {
    pendente = false;
  }
  if (pendente && !dep.confirmar(MENSAGEM_PENDENCIAS)) return "cancelado";

  // 3. Encerra a sessão e apaga os dados deste aparelho (mesmo se o encerramento falhar).
  try {
    await dep.encerrarSessao();
  } catch {
    /* a sessão local é apagada de qualquer forma pela limpeza */
  }
  dep.esquecerFilaEmMemoria();
  await dep.limparDadosLocais();
  return "saiu";
}

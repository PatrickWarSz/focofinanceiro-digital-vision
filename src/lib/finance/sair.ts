import { supabase } from "@/lib/supabase";
import { drainOutbox, esquecerFilaEmMemoria, hasPendingOps } from "@/lib/offline/outbox";
import { limparDadosLocaisDoNavegador } from "@/lib/local-data";
import { executarSaida, type ResultadoSaida } from "@/lib/logout-flow";

/** Sair do FocoFinanceiro neste aparelho: encerra a sessão e apaga os dados locais. */
export function sairDoFinanceiro(): Promise<ResultadoSaida> {
  return executarSaida({
    drenarFila: () => drainOutbox(),
    temPendencias: () => hasPendingOps(),
    confirmar: (m) => (typeof window === "undefined" ? true : window.confirm(m)),
    encerrarSessao: async () => {
      await supabase?.auth.signOut({ scope: "local" });
    },
    esquecerFilaEmMemoria,
    limparDadosLocais: () => limparDadosLocaisDoNavegador(),
  });
}

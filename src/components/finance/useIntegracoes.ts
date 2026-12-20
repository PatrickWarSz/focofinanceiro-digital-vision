import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  conectarAssistente,
  copiarParaAreaDeTransferencia,
  type AtividadeAgente,
  type ChaveAgente,
} from "@/lib/finance/integracoes";
import {
  gerarChave,
  listarAtividade,
  listarChaves,
  revogarChave,
  type ChaveNova,
} from "@/lib/finance/integracoes-api";

/**
 * Estado e ações da integração com o assistente, compartilhados pela aba Integrações
 * e pela aba Assistente: UMA só lógica de gerar, trocar, revogar e copiar a chave.
 */
export function useIntegracoes(limiteAtividade = 15) {
  const [chaves, setChaves] = useState<ChaveAgente[] | null>(null);
  const [atividade, setAtividade] = useState<AtividadeAgente[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [chaveNova, setChaveNova] = useState<ChaveNova | null>(null);

  const carregar = useCallback(async () => {
    try {
      const [c, a] = await Promise.all([listarChaves(), listarAtividade(limiteAtividade)]);
      setChaves(c);
      setAtividade(a);
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui carregar as integrações.");
    }
  }, [limiteAtividade]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const onGerar = async (nome: string, podeLancar: boolean) => {
    try {
      const nova = await gerarChave(nome, podeLancar);
      setChaveNova(nova);
      toast.success("Chave criada. Copie e guarde agora.");
      await carregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não consegui gerar a chave.");
      throw e;
    }
  };

  const onRevogar = async (id: string) => {
    try {
      await revogarChave(id);
      toast.success("Chave revogada.");
      if (chaveNova?.id === id) setChaveNova(null);
      await carregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não consegui revogar a chave.");
    }
  };

  const onConectar = async (opcoes?: { trocar?: boolean }) => {
    // erros já chegam em português simples; a tela mostra a mensagem no próprio bloco
    const r = await conectarAssistente(chaves, { gerar: gerarChave, revogar: revogarChave }, opcoes);
    setChaveNova(r.nova);
    await carregar();
    if (r.falhasRevogacao.length > 0) {
      toast.message('Chave nova criada. Uma chave antiga não saiu da lista: revogue na lista "Suas chaves".');
    } else {
      toast.success("Pronto! Agora copie o texto e cole na conversa com o seu assistente.");
    }
  };

  const onCopiar = async (texto: string, rotulo: string): Promise<boolean> => {
    const ok = await copiarParaAreaDeTransferencia(
      texto,
      typeof navigator !== "undefined" ? navigator.clipboard : null,
    );
    if (ok) toast.success(`${rotulo} copiado.`);
    else toast.error("Não consegui copiar. Selecione o texto e copie manualmente.");
    return ok;
  };

  return {
    origin: typeof window !== "undefined" ? window.location.origin : "https://financeiro.vexodev.com.br",
    chaves,
    atividade,
    erro,
    chaveNova,
    carregar,
    onGerar,
    onRevogar,
    onConectar,
    onCopiar,
    fecharChaveNova: () => setChaveNova(null),
  };
}

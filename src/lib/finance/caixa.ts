import { useCallback, useEffect, useState } from "react";
import type { MonthKey } from "./types";
import { caixaApi } from "./api";

/**
 * "Caixa atual" = quanto de dinheiro a pessoa realmente tem em conta hoje.
 * O saldo do mês (entradas - saídas) é uma leitura do fluxo; o caixa é uma
 * leitura do estoque. Guardado no Supabase (tabela finan_caixa_atual),
 * isolado por workspace via RLS — sincroniza entre aparelhos.
 */
export function useCaixaAtual(ano: number, mes: MonthKey) {
  const [valor, setValor] = useState<number | null>(null);
  const [atualizadoEm, setAtualizadoEm] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    caixaApi
      .get(ano, mes)
      .then((res) => {
        if (!alive) return;
        setValor(res?.valor ?? null);
        setAtualizadoEm(res?.atualizadoEm ?? null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [ano, mes]);

  const salvar = useCallback(
    (v: number | null) => {
      const quando = new Date().toISOString();
      setValor(v);
      setAtualizadoEm(v === null ? null : quando);
      if (v === null) {
        caixaApi.remove(ano, mes).then(({ error }) => {
          if (error) console.error("[finance/caixa] remove", error);
        });
      } else {
        caixaApi.set(ano, mes, v).then(({ error }) => {
          if (error) console.error("[finance/caixa] set", error);
        });
      }
    },
    [ano, mes],
  );

  return { valor, atualizadoEm, salvar, loading };
}
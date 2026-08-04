import { useCallback, useEffect, useState } from "react";
import type { MonthKey } from "./types";

/**
 * "Caixa atual" = quanto de dinheiro a pessoa realmente tem em conta hoje.
 * O saldo do mês (entradas - saídas) é uma leitura do fluxo; o caixa é uma
 * leitura do estoque. Guardado localmente por ano/mês.
 */
const key = (ano: number, mes: MonthKey) => `finan_caixa_${ano}_${mes}`;

export function useCaixaAtual(ano: number, mes: MonthKey) {
  const [valor, setValor] = useState<number | null>(null);
  const [atualizadoEm, setAtualizadoEm] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(key(ano, mes));
      if (!raw) {
        setValor(null);
        setAtualizadoEm(null);
        return;
      }
      const parsed = JSON.parse(raw) as { valor: number; atualizadoEm: string };
      setValor(typeof parsed.valor === "number" ? parsed.valor : null);
      setAtualizadoEm(parsed.atualizadoEm ?? null);
    } catch {
      setValor(null);
      setAtualizadoEm(null);
    }
  }, [ano, mes]);

  const salvar = useCallback(
    (v: number | null) => {
      setValor(v);
      const quando = new Date().toISOString();
      setAtualizadoEm(v === null ? null : quando);
      try {
        if (v === null) localStorage.removeItem(key(ano, mes));
        else localStorage.setItem(key(ano, mes), JSON.stringify({ valor: v, atualizadoEm: quando }));
      } catch {
        /* storage indisponível */
      }
    },
    [ano, mes],
  );

  return { valor, atualizadoEm, salvar };
}

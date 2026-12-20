import { norm } from "../agent/resolve";
import { parseDecimalBR } from "./format";
import { monthKeyToNumber } from "./monthMap";
import type { FinanceState, MonthKey, Transferencia } from "./types";

// Regras de tela das transferências entre contas próprias. As mesmas do banco
// (db/20261220_agent_transferencias.sql): valor positivo, contas diferentes, nomes até 60.

export interface EntradaTransferencia {
  valorTexto: string;
  contaOrigem: string;
  contaDestino: string;
  data: string;
  descricao?: string;
}
export type ErrosTransferencia = Partial<Record<"valor" | "contaOrigem" | "contaDestino" | "data" | "descricao", string>>;

const DATA_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const dataValida = (s: string) => {
  const m = DATA_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
};

export function validarTransferencia(
  e: EntradaTransferencia,
): { ok: true; dados: Omit<Transferencia, "id" | "origem"> } | { ok: false; erros: ErrosTransferencia } {
  const erros: ErrosTransferencia = {};
  const valor = parseDecimalBR(e.valorTexto);
  if (valor === null) erros.valor = "Digite um valor válido, por exemplo 46,54.";
  else if (valor <= 0) erros.valor = "O valor precisa ser maior que zero.";
  else if (valor >= 1_000_000_000) erros.valor = "Esse valor é grande demais.";

  const origem = e.contaOrigem.trim().replace(/\s+/g, " ");
  const destino = e.contaDestino.trim().replace(/\s+/g, " ");
  if (!origem) erros.contaOrigem = "Diga de qual conta o dinheiro saiu.";
  else if (origem.length > 60) erros.contaOrigem = "O nome da conta pode ter até 60 letras.";
  if (!destino) erros.contaDestino = "Diga para qual conta o dinheiro foi.";
  else if (destino.length > 60) erros.contaDestino = "O nome da conta pode ter até 60 letras.";
  if (origem && destino && !erros.contaOrigem && !erros.contaDestino && norm(origem) === norm(destino)) {
    erros.contaDestino = "Origem e destino são a mesma conta. Escolha duas contas diferentes.";
  }
  if (!dataValida(e.data)) erros.data = "Escolha uma data válida.";
  const descricao = (e.descricao ?? "").trim();
  if (descricao.length > 160) erros.descricao = "A descrição pode ter até 160 letras.";

  if (Object.keys(erros).length > 0) return { ok: false, erros };
  return {
    ok: true,
    dados: {
      data: e.data,
      valor: valor as number,
      contaOrigem: origem,
      contaDestino: destino,
      ...(descricao ? { descricao } : {}),
    },
  };
}

/** Transferências do mês, da mais recente para a mais antiga. */
export function transferenciasDoMes(state: Pick<FinanceState, "ano" | "transferencias">, mes: MonthKey): Transferencia[] {
  const prefixo = `${state.ano}-${String(monthKeyToNumber(mes)).padStart(2, "0")}-`;
  return (state.transferencias ?? [])
    .filter((t) => t.data.startsWith(prefixo))
    .sort((a, b) => b.data.localeCompare(a.data));
}

/** Nomes de conta já usados (para sugerir no formulário), sem repetir e do mais usado ao menos. */
export function contasUsadas(transferencias: Transferencia[] | undefined): string[] {
  const contagem = new Map<string, { nome: string; n: number }>();
  for (const t of transferencias ?? []) {
    for (const nome of [t.contaOrigem, t.contaDestino]) {
      const k = norm(nome);
      const atual = contagem.get(k);
      if (atual) atual.n += 1;
      else contagem.set(k, { nome, n: 1 });
    }
  }
  return [...contagem.values()].sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome)).map((c) => c.nome);
}

export const viaAssistente = (origem: string | undefined | null) => origem === "agente";

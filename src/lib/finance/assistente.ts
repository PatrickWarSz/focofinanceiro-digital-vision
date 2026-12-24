import {
  NOME_CHAVE_ASSISTENTE,
  descricaoCodigo,
  descricaoOperacao,
  statusChave,
  tempoRelativo,
  type AtividadeAgente,
  type ChaveAgente,
} from "./integracoes";

// Regras da aba Assistente (sem React e sem Supabase). A aba reaproveita os mesmos dados da
// aba Integrações (chaves e atividade), só que contados em linguagem de pessoa.

export type EstadoConexao = "nao_conectado" | "aguardando_uso" | "conectado";

export interface ConexaoAssistente {
  estado: EstadoConexao;
  /** Chave que representa o assistente (a do botão "Conectar meu assistente", ou a mais usada). */
  chave: ChaveAgente | null;
  titulo: string;
  detalhe: string;
  desde: string | null;
  ultimoUso: string | null;
  /** Outras chaves ativas além da principal (vistas em Configurações > Integrações). */
  outrasChaves: number;
}

export function conexaoDoAssistente(chaves: ChaveAgente[] | null | undefined, agora: Date = new Date()): ConexaoAssistente {
  const ativas = (chaves ?? []).filter((c) => statusChave(c) === "ativa");
  if (ativas.length === 0) {
    return {
      estado: "nao_conectado",
      chave: null,
      titulo: "Assistente não conectado",
      detalhe: "Conecte para o assistente lançar seus gastos por você, por texto ou áudio.",
      desde: null,
      ultimoUso: null,
      outrasChaves: 0,
    };
  }
  const tempo = (iso: string | null) => (iso ? new Date(iso).getTime() : 0);
  const porRecente = (a: ChaveAgente, b: ChaveAgente) =>
    tempo(b.ultimoUsoEm) - tempo(a.ultimoUsoEm) || tempo(b.criadoEm) - tempo(a.criadoEm);
  const doBotao = ativas.filter((c) => c.nome === NOME_CHAVE_ASSISTENTE).sort(porRecente);
  const principal = doBotao[0] ?? [...ativas].sort(porRecente)[0];
  const usou = !!principal.ultimoUsoEm;
  return {
    estado: usou ? "conectado" : "aguardando_uso",
    chave: principal,
    titulo: usou ? "Assistente conectado" : "Chave criada, aguardando o assistente",
    detalhe: usou
      ? `Último uso: ${tempoRelativo(principal.ultimoUsoEm, agora)}.`
      : "Cole o texto na conversa com o seu assistente para ele começar.",
    desde: principal.criadoEm,
    ultimoUso: principal.ultimoUsoEm,
    outrasChaves: ativas.length - 1,
  };
}

/** Operações que só olham (não mudam nada). Ficam escondidas do histórico por padrão. */
const CONSULTAS = new Set(["me", "referencias", "snapshot", "compromissos", "transferencias", "dividas", "metas"]);
export const ehConsulta = (operacao: string) => CONSULTAS.has(operacao);

export function historicoDoAssistente(
  atividade: AtividadeAgente[] | null | undefined,
  opcoes: { mostrarConsultas?: boolean; limite?: number } = {},
): AtividadeAgente[] {
  const { mostrarConsultas = false, limite = 20 } = opcoes;
  return (atividade ?? [])
    .filter((a) => mostrarConsultas || !ehConsulta(a.operacao))
    .slice(0, limite);
}

export function textoDaAcao(a: AtividadeAgente): { titulo: string; detalhe: string | null } {
  const detalhe = a.status === "erro" ? descricaoCodigo(a.codigo) ?? "não deu certo" : null;
  return { titulo: descricaoOperacao(a.operacao), detalhe };
}

export type EstadoDindin = "trabalhando" | "lancando" | "conferindo" | "dormindo" | "comemorando";

/** Sem ação nesse intervalo, o Dindin dorme. */
export const JANELA_DINDIN_MS = 10 * 60 * 1000;

const LANCAMENTOS = new Set([
  "criar_lancamento", "criar_compromisso", "criar_transferencia", "pagar_divida",
  "pagar_compromisso", "contribuir_meta", "registrar_pagamento_fatura",
]);

/** Só olha a última ação que deu certo. Não lê saldo nem dívida. */
export function estadoDoDindin(
  atividade: AtividadeAgente[] | null | undefined,
  opcoes: { conectado: boolean; metaBatida?: boolean; agora?: Date },
): EstadoDindin {
  const { conectado, metaBatida = false, agora = new Date() } = opcoes;
  if (!conectado) return "dormindo";
  let ultima: AtividadeAgente | null = null;
  for (const a of atividade ?? []) {
    if (a.status !== "ok" || a.operacao.startsWith("chave_")) continue;
    if (!ultima || Date.parse(a.criadoEm) > Date.parse(ultima.criadoEm)) ultima = a;
  }
  if (!ultima || agora.getTime() - Date.parse(ultima.criadoEm) > JANELA_DINDIN_MS) return "dormindo";
  if (ehConsulta(ultima.operacao) || ultima.operacao === "fatura_pagamentos") return "conferindo";
  if (ultima.operacao === "contribuir_meta" && metaBatida) return "comemorando";
  return LANCAMENTOS.has(ultima.operacao) ? "lancando" : "trabalhando";
}

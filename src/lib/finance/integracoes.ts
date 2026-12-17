// Funções puras da tela de Integrações (sem React e sem Supabase): formatação
// dos dados que o banco devolve e textos em português.

export interface ChaveAgente {
  id: string;
  nome: string;
  prefixo: string;
  escopos: string[];
  criadoEm: string;
  ultimoUsoEm: string | null;
  revogadaEm: string | null;
}

export interface AtividadeAgente {
  id: number;
  criadoEm: string;
  operacao: string;
  status: "ok" | "erro";
  codigo: string | null;
  chaveNome: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

export const mapChave = (r: Row): ChaveAgente => ({
  id: r.id,
  nome: r.nome,
  prefixo: r.prefixo,
  escopos: Array.isArray(r.escopos) ? r.escopos : [],
  criadoEm: r.criado_em,
  ultimoUsoEm: r.ultimo_uso_em ?? null,
  revogadaEm: r.revogada_em ?? null,
});

export const mapAtividade = (r: Row): AtividadeAgente => ({
  id: Number(r.id),
  criadoEm: r.criado_em,
  operacao: r.operacao,
  status: r.status === "erro" ? "erro" : "ok",
  codigo: r.codigo ?? null,
  chaveNome: r.chave_nome ?? null,
});

const OPERACOES: Record<string, string> = {
  me: "Consultou a conta",
  referencias: "Consultou categorias e cartões",
  snapshot: "Consultou os dados do mês",
  criar_lancamento: "Criou um lançamento",
  editar_lancamento: "Editou um lançamento",
  apagar_lancamento: "Apagou um lançamento",
  pagar_divida: "Registrou pagamento de dívida",
  ajustar_divida: "Ajustou o saldo de uma dívida",
  contribuir_meta: "Fez um aporte em meta",
  criar_compromisso: "Criou um compromisso",
  compromissos: "Consultou compromissos",
  pagar_compromisso: "Deu baixa em um compromisso",
  cancelar_compromisso: "Cancelou um compromisso",
  chave_criada: "Chave criada",
  chave_revogada: "Chave revogada",
};

export function descricaoOperacao(operacao: string): string {
  return OPERACOES[operacao] ?? operacao.replace(/_/g, " ");
}

const CODIGOS: Record<string, string> = {
  repetido: "repetição ignorada (não duplicou)",
  confirmacao_necessaria: "aguardando confirmação",
  categoria_e_forma_de_pagamento: "usou forma de pagamento como categoria",
  categoria_nao_encontrada: "categoria não encontrada",
  categoria_incompativel: "categoria incompatível",
  valor_invalido: "valor inválido",
  valor_maior_que_saldo: "valor maior que o saldo",
  lancamento_nao_encontrado: "lançamento não encontrado",
  idempotency_key_reutilizada: "chave de idempotência repetida",
};

export function descricaoCodigo(codigo: string | null): string | null {
  if (!codigo) return null;
  return CODIGOS[codigo] ?? codigo.replace(/_/g, " ");
}

export function escoposTexto(escopos: string[]): string {
  const ler = escopos.includes("read");
  const gravar = escopos.includes("write");
  if (ler && gravar) return "Consultar e lançar";
  if (gravar) return "Lançar";
  if (ler) return "Só consultar";
  return "Sem permissões";
}

export function statusChave(c: ChaveAgente): "ativa" | "revogada" {
  return c.revogadaEm ? "revogada" : "ativa";
}

/** "nunca usada", "agora há pouco", "há 5 min", "há 3 h", "ontem", "há 4 dias" ou a data. */
export function tempoRelativo(iso: string | null, agora: Date = new Date()): string {
  if (!iso) return "nunca usada";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "—";
  const seg = Math.max(0, Math.round((agora.getTime() - t) / 1000));
  if (seg < 60) return "agora há pouco";
  const min = Math.floor(seg / 60);
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  if (d === 1) return "ontem";
  if (d < 30) return `há ${d} dias`;
  return new Date(iso).toLocaleDateString("pt-BR");
}

export function dataHora(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.toLocaleDateString("pt-BR")} ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

/** Endereços que o usuário precisa copiar para o agente. */
export function enderecos(origin: string) {
  const base = origin.replace(/\/+$/, "");
  return {
    api: `${base}/api/agent`,
    mcp: `${base}/api/mcp`,
    manual: `${base}/agentes`,
    llms: `${base}/llms.txt`,
  };
}

/** Mensagem amigável para um erro do banco ao gerar/revogar chave. */
export function mensagemErroChave(erro: { message?: string; code?: string } | null | undefined): string {
  const m = erro?.message ?? "";
  if (m.includes("limite_de_chaves")) return "Você já tem 10 chaves ativas. Revogue alguma antes de criar outra.";
  if (m.includes("nome_invalido")) return "Dê um nome de até 60 caracteres para a chave.";
  if (m.includes("escopo_invalido")) return "Permissões inválidas.";
  if (m.includes("sem_workspace")) return "Sessão expirada. Entre de novo.";
  return "Não consegui concluir agora. Tenta de novo.";
}

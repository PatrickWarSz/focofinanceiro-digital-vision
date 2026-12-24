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
  criar_categoria: "Criou uma categoria",
  renomear_categoria: "Renomeou uma categoria",
  apagar_categoria: "Apagou uma categoria",
  criar_transferencia: "Registrou uma transferência entre contas",
  apagar_transferencia: "Apagou uma transferência",
  transferencias: "Consultou transferências",
  ajustar_saldo_inicial: "Ajustou o saldo inicial do mês",
  ajustar_planejamento: "Ajustou o esperado do mês",
  criar_cartao: "Criou um cartão",
  editar_cartao: "Editou um cartão",
  registrar_pagamento_fatura: "Registrou um pagamento de fatura",
  apagar_pagamento_fatura: "Apagou um pagamento de fatura",
  ajustar_fatura_inicial: "Ajustou a fatura inicial de um cartão",
  fatura_pagamentos: "Consultou pagamentos de fatura",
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
  categoria_duplicada: "já existia uma categoria com esse nome",
  categoria_com_lancamentos: "categoria tem lançamentos, faltou o destino (nada foi apagado)",
  destino_incompativel: "destino não combina com o tipo da categoria",
  destino_invalido: "destino inválido",
  destino_nao_encontrado: "categoria de destino não encontrada",
  nome_e_forma_de_pagamento: "o nome é de uma forma de pagamento",
  categoria_protegida: "forma de pagamento ou meta (só pelo programa)",
  grupo_nao_permitido: "grupo que o assistente não cria",
  grupo_invalido: "grupo inválido",
  nome_invalido: "nome inválido",
  limite_de_categorias: "limite de categorias atingido",
  contas_iguais: "origem e destino são a mesma conta",
  conta_origem_invalida: "conta de origem inválida",
  conta_destino_invalida: "conta de destino inválida",
  data_invalida: "data inválida",
  transferencia_nao_encontrada: "transferência não encontrada",
  periodo_invalido: "mês inválido",
  cartao_duplicado: "já existia um cartão com esse nome",
  cartao_nao_encontrado: "cartão não encontrado",
  cartao_ambiguo: "mais de um cartão com esse nome",
  dia_invalido: "dia inválido (de 1 a 31)",
  limite_invalido: "limite inválido",
  nada_para_alterar: "nenhum campo para alterar",
  pagamento_nao_encontrado: "pagamento não encontrado",
  possivel_pagamento_ja_lancado: "esse pagamento parece já estar lançado (nada foi registrado)",
  item_duplicado: "categoria repetida na lista",
  itens_invalidos: "lista de categorias inválida",
  categoria_sem_planejamento: "forma de pagamento ou meta não tem esperado por categoria",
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
  if (m.includes("limite_de_chaves")) return MENSAGEM_LIMITE_CHAVES;
  if (m.includes("nome_invalido")) return "Dê um nome de até 60 caracteres para a chave.";
  if (m.includes("escopo_invalido")) return "Permissões inválidas.";
  if (m.includes("sem_workspace")) return "Sessão expirada. Entre de novo.";
  return "Não consegui concluir agora. Tenta de novo.";
}

// ---------------------------------------------------------------------------
// Botão "Conectar meu assistente" (Pacote B)
// ---------------------------------------------------------------------------

/** Nome padrão da chave criada pelo botão. Só chaves com este nome são trocadas pelo botão. */
export const NOME_CHAVE_ASSISTENTE = "Meu assistente";

export const LIMITE_CHAVES_ATIVAS = 10;

export const MENSAGEM_LIMITE_CHAVES =
  "Você já tem 10 chaves ativas. Revogue uma chave antiga na lista \"Suas chaves\", logo abaixo, e tente de novo.";

export const MENSAGEM_FALHA_CONECTAR = "Não consegui conectar agora. Tente de novo em alguns instantes.";

/** Chaves ativas criadas pelo botão (mesmo nome padrão). */
export function chavesDoAssistente(chaves: ChaveAgente[] | null | undefined): ChaveAgente[] {
  return (chaves ?? []).filter((c) => statusChave(c) === "ativa" && c.nome === NOME_CHAVE_ASSISTENTE);
}

/**
 * Texto que a pessoa cola na conversa com o assistente dela. Primeira pessoa, sem jargão.
 * NUNCA recebe nem contém a chave: ela vai pelo cofre seguro do assistente.
 */
export function textoProntoAssistente(origin: string): string {
  const { llms } = enderecos(origin);
  return [
    "Quero que você opere o meu FocoFinanceiro para mim: lançar os meus gastos e entradas, consultar quanto falta em cada categoria e me ajudar a organizar o mês.",
    "",
    "Antes de lançar qualquer coisa, leia o manual completo neste endereço e siga as regras dele:",
    llms,
    "",
    "Para entrar no meu FocoFinanceiro você precisa da minha chave de acesso, mas ela não vai nesta conversa. Peça a chave pelo cofre seguro e guarde ela só lá. Nunca me peça para colar a chave aqui e nunca escreva a chave em nenhuma mensagem.",
    "",
    "Para começar, faça um teste: lance um gasto pequeno de R$ 1,00 com a observação \"teste\" e me conte o que lançou. Eu confiro no programa e, se estiver certo, você me pergunta se pode apagar o lançamento de teste.",
  ].join("\n");
}

export interface ResultadoConectar<N> {
  nova: N;
  /** Chaves antigas do assistente que foram revogadas ao trocar. */
  revogadas: string[];
  /** Chaves antigas que não deu para revogar (a nova já funciona; a lista mostra as sobras). */
  falhasRevogacao: string[];
}

/**
 * Fluxo do botão: cria a chave nova com o nome padrão e permissão "Consultar e lançar".
 * Se for uma troca, cria PRIMEIRO a nova e só então revoga as antigas do assistente,
 * para uma falha no meio nunca deixar a pessoa sem chave nenhuma.
 * Erros viram mensagens em português simples (nunca o erro técnico do banco).
 */
export async function conectarAssistente<N extends { id: string; chave: string }>(
  chaves: ChaveAgente[] | null | undefined,
  dep: { gerar: (nome: string, podeLancar: boolean) => Promise<N>; revogar: (id: string) => Promise<void> },
  opcoes: { trocar?: boolean } = {},
): Promise<ResultadoConectar<N>> {
  const antigas = opcoes.trocar ? chavesDoAssistente(chaves) : [];
  let nova: N;
  try {
    nova = await dep.gerar(NOME_CHAVE_ASSISTENTE, true);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    // gerarChave já devolve mensagem amigável; se vier algo cru, troca pela genérica.
    const amigavel = msg === MENSAGEM_LIMITE_CHAVES || msg.includes("Sessão expirada");
    throw new Error(amigavel ? msg : MENSAGEM_FALHA_CONECTAR);
  }
  const revogadas: string[] = [];
  const falhasRevogacao: string[] = [];
  for (const antiga of antigas) {
    if (antiga.id === nova.id) continue;
    try {
      await dep.revogar(antiga.id);
      revogadas.push(antiga.id);
    } catch {
      falhasRevogacao.push(antiga.id);
    }
  }
  return { nova, revogadas, falhasRevogacao };
}

export interface AreaTransferencia {
  writeText?: (texto: string) => Promise<void>;
}

/** Copia para a área de transferência. Devolve true se copiou e false se falhou (sem lançar erro). */
export async function copiarParaAreaDeTransferencia(
  texto: string,
  clipboard: AreaTransferencia | null | undefined,
): Promise<boolean> {
  if (!clipboard || typeof clipboard.writeText !== "function") return false;
  try {
    await clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

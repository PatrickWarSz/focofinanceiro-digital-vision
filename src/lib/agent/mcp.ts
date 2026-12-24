import {
  AgentError,
  agentCategorias,
  agentCriarLancamento,
  agentMe,
  agentMes,
  carregarEstado,
  hojeBrasilia,
  type AgentDeps,
  type AgentResult,
} from "./core";
import { agentDividas, agentMetas, agentPagarDivida } from "./ops";
import { agentApagarCategoria, agentCriarCategoria, agentRenomearCategoria } from "./categorias";
import { agentAjustarFaturaInicial, agentApagarPagamentoFatura, agentCartoes, agentCriarCartao, agentEditarCartao, agentRegistrarPagamentoFatura } from "./cartoes";
import { agentAjustarPlanejamento, agentAjustarSaldoInicial, agentPlanejamento, agentSaldoInicial } from "./saldo";
import { agentApagarTransferencia, agentCriarTransferencia, agentListarTransferencias } from "./transferencias";
import { norm } from "./resolve";

// Servidor MCP (Streamable HTTP, sem sessão, respostas JSON) que expõe as mesmas
// operações da API REST como ferramentas. Sem dependências externas: o protocolo
// usado aqui é só JSON-RPC 2.0 com initialize, tools/list e tools/call.

export const MCP_VERSOES = ["2025-06-18", "2025-03-26", "2024-11-05"];

type Args = Record<string, unknown>;

interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  somenteLeitura: boolean;
  /** Apaga ou muda dado existente: o cliente do assistente pode pedir confirmação. */
  destrutiva?: boolean;
  run(deps: AgentDeps, key: string, args: Args): Promise<AgentResult>;
}

const str = (descricao: string) => ({ type: "string", description: descricao });
const num = (descricao: string) => ({ type: ["number", "string"], description: descricao });

const CAMPOS_LANCAMENTO = {
  valor: num("Valor em reais, ex.: 38.90 ou \"38,90\"."),
  categoria: str("Categoria do que foi comprado (nome ou id). NUNCA Pix, Débito ou nome de cartão: isso é forma de pagamento."),
  descricao: str("Descrição curta, ex.: nome do estabelecimento."),
  data: str("AAAA-MM-DD. Se omitida, usa hoje (horário de Brasília)."),
  forma_pagamento: str("Pix, Débito, Dinheiro etc. Use esta OU cartao."),
  cartao: str("Nome do cartão, para compra no cartão. Use este OU forma_pagamento."),
  observacao: str("Observação livre (até 500 caracteres)."),
  parcela_atual: { type: "integer", description: "Número da parcela do mês (junto com parcela_total)." },
  parcela_total: { type: "integer", description: "Total de parcelas." },
  idempotency_key: str("OBRIGATÓRIO na prática: chave única da mensagem original, ex.: wa-<id da mensagem>. Reenviar com a mesma chave não duplica."),
};

function lancamento(tipo: "entrada" | "saida"): Tool["run"] {
  return (deps, key, args) => {
    const { tipo: _ignorado, ...resto } = args;
    return agentCriarLancamento(deps, key, { ...resto, tipo }, null);
  };
}

async function resolverDivida(deps: AgentDeps, key: string, entrada: string): Promise<string> {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entrada)) return entrada;
  const state = await carregarEstado(deps, key, Number(hojeBrasilia(deps).slice(0, 4)));
  const n = norm(entrada);
  const ativas = state.snowball.filter((d) => d.valorAtual > 0);
  const exatas = ativas.filter((d) => norm(d.nome) === n);
  const achadas = exatas.length ? exatas : ativas.filter((d) => norm(d.nome).includes(n));
  if (achadas.length === 1) return achadas[0].id;
  if (achadas.length > 1) {
    throw new AgentError(422, "divida_ambigua", "Mais de uma dívida combina com esse nome. Use o id.", {
      candidatas: achadas.map((d) => ({ id: d.id, nome: d.nome, saldo_atual: d.valorAtual })),
    });
  }
  throw new AgentError(404, "divida_nao_encontrada", `Não encontrei uma dívida em aberto chamada "${entrada}".`, {
    dividas: ativas.map((d) => d.nome),
  });
}

export const FERRAMENTAS: Tool[] = [
  {
    name: "listar_categorias",
    description:
      "Lista as categorias (com grupo e regra de uso), as formas de pagamento e os cartões do usuário. Chame antes de lançar para escolher a categoria certa.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    somenteLeitura: true,
    run: (deps, key) => agentCategorias(deps, key),
  },
  {
    name: "lancar_gasto",
    description:
      "Registra uma SAÍDA (gasto) no mês do usuário. A categoria é o que foi comprado; Pix/Débito/cartão vão em forma_pagamento ou cartao. Devolve o lançamento e quanto falta na categoria.",
    inputSchema: {
      type: "object",
      properties: CAMPOS_LANCAMENTO,
      required: ["valor", "categoria", "descricao", "idempotency_key"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    run: lancamento("saida"),
  },
  {
    name: "lancar_entrada",
    description: "Registra uma ENTRADA (dinheiro recebido) usando uma categoria de entrada.",
    inputSchema: {
      type: "object",
      properties: CAMPOS_LANCAMENTO,
      required: ["valor", "categoria", "descricao", "idempotency_key"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    run: lancamento("entrada"),
  },
  {
    name: "consultar_mes",
    description:
      "Planejamento do mês: estimado, real e falta por categoria, fatura dos cartões, dívidas, contribuições, saldos e a lista de lançamentos.",
    inputSchema: {
      type: "object",
      properties: { periodo: str("AAAA-MM. Se omitido, o mês atual.") },
      additionalProperties: false,
    },
    somenteLeitura: true,
    run: (deps, key, args) => {
      const periodo = typeof args.periodo === "string" && args.periodo ? args.periodo : hojeBrasilia(deps).slice(0, 7);
      return agentMes(deps, key, periodo);
    },
  },
  {
    name: "consultar_dividas",
    description: "Bola de Neve: dívidas ordenadas do menor para o maior saldo, com parcela, acordo e a dívida foco.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    somenteLeitura: true,
    run: (deps, key) => agentDividas(deps, key),
  },
  {
    name: "registrar_pagamento_divida",
    description:
      "Registra pagamento (ou quitação) de uma dívida. Baixa o saldo na Bola de Neve e lança a saída do mês uma única vez. Informe valor OU quitar=true.",
    inputSchema: {
      type: "object",
      properties: {
        divida: str("Nome ou id da dívida."),
        valor: num("Valor pago. Não pode passar do saldo."),
        quitar: { type: "boolean", description: "true para pagar o saldo todo." },
        data: str("AAAA-MM-DD do pagamento. Padrão: hoje."),
        categoria: str("Categoria do pagamento. Padrão: a categoria de dívida do usuário."),
        forma_pagamento: str("Pix, Débito etc. Padrão: Pix."),
        observacao: str("Observação livre."),
        idempotency_key: str("Chave única da mensagem original. Reenviar com a mesma chave não duplica o pagamento."),
      },
      required: ["divida", "idempotency_key"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    run: async (deps, key, args) => {
      const { divida, ...resto } = args;
      if (typeof divida !== "string" || !divida.trim()) {
        throw new AgentError(400, "requisicao_invalida", "Informe a dívida (nome ou id).");
      }
      const id = await resolverDivida(deps, key, divida.trim());
      return agentPagarDivida(deps, key, id, resto, null);
    },
  },
  {
    name: "consultar_metas",
    description: "Metas do usuário: alvo, guardado, quanto falta e percentual.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    somenteLeitura: true,
    run: (deps, key) => agentMetas(deps, key),
  },
  {
    name: "criar_categoria",
    description:
      "Cria uma categoria nova (o que foi comprado ou recebido, ex.: \"Manutenção pessoal\"). Não cria forma de pagamento nem contribuição de meta. Se já existir uma igual no grupo (sem acento nem caixa), devolve a existente na resposta de erro: use essa.",
    inputSchema: {
      type: "object",
      properties: {
        nome: str("Nome da categoria, até 60 caracteres."),
        grupo: { type: "string", enum: ["entrada", "essencial", "nao_essencial"], description: "entrada = dinheiro que entra; essencial/nao_essencial = gastos." },
      },
      required: ["nome", "grupo"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    run: (deps, key, args) => agentCriarCategoria(deps, key, args),
  },
  {
    name: "renomear_categoria",
    description:
      "Muda só o nome de uma categoria. O grupo e todos os lançamentos continuam como estão. Não aceita nome repetido no mesmo grupo.",
    inputSchema: {
      type: "object",
      properties: {
        categoria: str("Nome ou id da categoria a renomear."),
        nome: str("Novo nome, até 60 caracteres."),
      },
      required: ["categoria", "nome"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    destrutiva: true,
    run: (deps, key, args) => {
      const { categoria, ...resto } = args;
      if (typeof categoria !== "string" || !categoria.trim()) {
        throw new AgentError(400, "requisicao_invalida", "Informe a categoria (nome ou id).");
      }
      return agentRenomearCategoria(deps, key, categoria, resto);
    },
  },
  {
    name: "apagar_categoria",
    description:
      "Apaga uma categoria. Se ela tiver lançamentos, informe destino (outra categoria do mesmo tipo): os lançamentos são MOVIDOS para lá, nunca apagados. Sem destino e com lançamentos, a operação é recusada e nada é apagado.",
    inputSchema: {
      type: "object",
      properties: {
        categoria: str("Nome ou id da categoria a apagar."),
        destino: str("Nome ou id da categoria que recebe os lançamentos. Obrigatório se a categoria tiver lançamentos."),
      },
      required: ["categoria"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    destrutiva: true,
    run: (deps, key, args) => {
      const { categoria, destino } = args;
      if (typeof categoria !== "string" || !categoria.trim()) {
        throw new AgentError(400, "requisicao_invalida", "Informe a categoria (nome ou id).");
      }
      return agentApagarCategoria(deps, key, categoria, typeof destino === "string" ? destino : null);
    },
  },
  {
    name: "registrar_transferencia",
    description:
      "Registra uma transferência entre contas do próprio usuário (ex.: Asaas para Itaú). É NEUTRA: não é entrada nem saída, não aparece no donut nem muda o saldo do mês. Use isto, e não lancar_entrada, para dinheiro que só mudou de conta.",
    inputSchema: {
      type: "object",
      properties: {
        valor: num("Valor transferido, ex.: 46.54."),
        conta_origem: str("Conta de onde o dinheiro saiu, ex.: Asaas."),
        conta_destino: str("Conta para onde o dinheiro foi, ex.: Itaú."),
        data: str("AAAA-MM-DD. Se omitida, usa hoje (horário de Brasília)."),
        descricao: str("Descrição curta (até 160 caracteres)."),
        observacao: str("Observação livre (até 500 caracteres)."),
        idempotency_key: str("Chave única da mensagem original. Reenviar com a mesma chave não duplica."),
      },
      required: ["valor", "conta_origem", "conta_destino", "idempotency_key"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    run: (deps, key, args) => agentCriarTransferencia(deps, key, args, null),
  },
  {
    name: "consultar_saldo_inicial",
    description:
      "Mostra o saldo inicial do mês (o que havia na conta no dia 1), se foi informado, e o saldo final em caixa. Se ainda não foi informado, diz isso: nunca assuma zero.",
    inputSchema: {
      type: "object",
      properties: { periodo: str("AAAA-MM. Se omitido, o mês atual.") },
      additionalProperties: false,
    },
    somenteLeitura: true,
    run: (deps, key, args) => agentSaldoInicial(deps, key, typeof args.periodo === "string" ? args.periodo : null),
  },
  {
    name: "ajustar_saldo_inicial",
    description:
      "Define o saldo inicial do mês. Aceita valor NEGATIVO (conta no vermelho). Envie null para voltar a \"não informado\". Só use um valor que o usuário disse; nunca invente.",
    inputSchema: {
      type: "object",
      properties: {
        periodo: str("AAAA-MM do mês."),
        valor: { type: ["number", "null"], description: "Saldo em reais, ex.: -159.48. null = não informado." },
      },
      required: ["periodo", "valor"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    destrutiva: true,
    run: (deps, key, args) => {
      if (typeof args.periodo !== "string") throw new AgentError(400, "requisicao_invalida", "Informe o periodo (AAAA-MM).");
      return agentAjustarSaldoInicial(deps, key, args.periodo, { valor: args.valor });
    },
  },
  {
    name: "consultar_planejamento",
    description:
      "Mostra o esperado (planejado) do mês por categoria, inclusive as categorias com esperado zero, com o real e o que falta, mais os totais do mês.",
    inputSchema: {
      type: "object",
      properties: { periodo: str("AAAA-MM. Se omitido, o mês atual.") },
      additionalProperties: false,
    },
    somenteLeitura: true,
    run: (deps, key, args) => agentPlanejamento(deps, key, typeof args.periodo === "string" ? args.periodo : null),
  },
  {
    name: "ajustar_planejamento",
    description:
      "Define o esperado de uma ou mais categorias do mês (entradas previstas também são categorias de entrada). Zero limpa. Tudo ou nada: se um item for inválido, nenhum é gravado. Só preencha com valores que o usuário aprovou.",
    inputSchema: {
      type: "object",
      properties: {
        periodo: str("AAAA-MM do mês."),
        itens: {
          type: "array",
          description: "Lista de categorias e valores esperados (máximo 100).",
          items: {
            type: "object",
            properties: { categoria: str("Nome ou id da categoria."), estimado: num("Valor esperado no mês, zero ou maior.") },
            required: ["categoria", "estimado"],
            additionalProperties: false,
          },
        },
      },
      required: ["periodo", "itens"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    destrutiva: true,
    run: (deps, key, args) => {
      if (typeof args.periodo !== "string") throw new AgentError(400, "requisicao_invalida", "Informe o periodo (AAAA-MM).");
      return agentAjustarPlanejamento(deps, key, args.periodo, { itens: args.itens });
    },
  },
  {
    name: "listar_cartoes",
    description:
      "Lista os cartões com fechamento, vencimento, limite (total, usado e disponível, na mesma conta da tela) e a fatura do mês com os campos da tabela da tela: fatura anterior, pago, restante anterior, compras do mês, total em aberto e os pagamentos registrados.",
    inputSchema: {
      type: "object",
      properties: { periodo: str("AAAA-MM. Se omitido, o mês atual.") },
      additionalProperties: false,
    },
    somenteLeitura: true,
    run: (deps, key, args) => agentCartoes(deps, key, typeof args.periodo === "string" ? args.periodo : null),
  },
  {
    name: "criar_cartao",
    description:
      "Cria um cartão de crédito (nome obrigatório; fechamento, vencimento e limite são opcionais). Não repete nome de cartão que já existe.",
    inputSchema: {
      type: "object",
      properties: {
        nome: str("Nome do cartão, até 60 caracteres."),
        dia_fechamento: { type: ["integer", "null"], description: "Dia do mês em que a fatura fecha (1 a 31)." },
        dia_vencimento: { type: ["integer", "null"], description: "Dia do mês em que a fatura vence (1 a 31)." },
        limite: { type: ["number", "null"], description: "Limite total em reais, maior que zero." },
      },
      required: ["nome"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    run: (deps, key, args) => agentCriarCartao(deps, key, args),
  },
  {
    name: "editar_cartao",
    description:
      "Corrige nome, dia de fechamento, dia de vencimento ou limite de um cartão. Só muda o que for enviado; null limpa fechamento, vencimento ou limite.",
    inputSchema: {
      type: "object",
      properties: {
        cartao: str("Nome ou id do cartão."),
        nome: str("Novo nome."),
        dia_fechamento: { type: ["integer", "null"], description: "1 a 31, ou null para limpar." },
        dia_vencimento: { type: ["integer", "null"], description: "1 a 31, ou null para limpar." },
        limite: { type: ["number", "null"], description: "Reais, maior que zero, ou null para limpar." },
      },
      required: ["cartao"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    destrutiva: true,
    run: (deps, key, args) => {
      const { cartao, ...resto } = args;
      if (typeof cartao !== "string" || !cartao.trim()) throw new AgentError(400, "requisicao_invalida", "Informe o cartão (nome ou id).");
      return agentEditarCartao(deps, key, cartao, resto);
    },
  },
  {
    name: "registrar_pagamento_fatura",
    description:
      "Registra um pagamento (total ou parcial) de fatura de um cartão. É UM registro só: conta uma vez nas saídas do mês em que foi pago e baixa o restante da fatura anterior desse mês. NÃO lance o mesmo pagamento também como lançamento comum. Se já existir um lançamento parecido, a operação é recusada e nada é registrado.",
    inputSchema: {
      type: "object",
      properties: {
        cartao: str("Nome ou id do cartão."),
        valor: num("Valor pago, maior que zero."),
        data: str("AAAA-MM-DD em que o dinheiro saiu. Se omitida, hoje (Brasília)."),
        mes: str("AAAA-MM do mês em que o pagamento conta (coluna Pago da tela). Se omitido, o mês da data."),
        idempotency_key: str("Chave única da mensagem original. Reenviar com a mesma chave não duplica."),
        confirmar_duplicidade: { type: "boolean", description: "Só use true se o usuário confirmou que é outro pagamento." },
      },
      required: ["cartao", "valor", "idempotency_key"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    run: (deps, key, args) => {
      const { cartao, ...resto } = args;
      if (typeof cartao !== "string" || !cartao.trim()) throw new AgentError(400, "requisicao_invalida", "Informe o cartão (nome ou id).");
      return agentRegistrarPagamentoFatura(deps, key, cartao, resto, null);
    },
  },
  {
    name: "apagar_pagamento_fatura",
    description: "Apaga UM pagamento de fatura (pelo id que vem em listar_cartoes). O pago e a saída do mês voltam, porque os dois vêm desse registro.",
    inputSchema: {
      type: "object",
      properties: { cartao: str("Nome ou id do cartão."), id: str("Id do pagamento.") },
      required: ["cartao", "id"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    destrutiva: true,
    run: (deps, key, args) => {
      if (typeof args.cartao !== "string" || typeof args.id !== "string") throw new AgentError(400, "requisicao_invalida", "Informe cartao e id do pagamento.");
      return agentApagarPagamentoFatura(deps, key, args.cartao, args.id);
    },
  },
  {
    name: "ajustar_fatura_inicial",
    description:
      "Define a fatura inicial de um cartão em um mês (o ponto de partida do que já se devia). Só vale quando o mês anterior não tem fatura rastreada; a resposta avisa se o valor não será usado. Zero limpa.",
    inputSchema: {
      type: "object",
      properties: { cartao: str("Nome ou id do cartão."), periodo: str("AAAA-MM do mês."), valor: num("Valor em reais, zero ou maior.") },
      required: ["cartao", "periodo", "valor"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    destrutiva: true,
    run: (deps, key, args) => {
      if (typeof args.cartao !== "string" || typeof args.periodo !== "string") throw new AgentError(400, "requisicao_invalida", "Informe cartao e periodo (AAAA-MM).");
      return agentAjustarFaturaInicial(deps, key, args.cartao, args.periodo, { valor: args.valor });
    },
  },
  {
    name: "consultar_transferencias",
    description: "Lista as transferências entre contas de um mês (neutras: não entram em entradas nem saídas).",
    inputSchema: {
      type: "object",
      properties: { periodo: str("AAAA-MM. Se omitido, o mês atual.") },
      additionalProperties: false,
    },
    somenteLeitura: true,
    run: (deps, key, args) =>
      agentListarTransferencias(deps, key, typeof args.periodo === "string" ? args.periodo : null),
  },
  {
    name: "apagar_transferencia",
    description: "Apaga uma transferência registrada por engano. Não mexe em nenhum lançamento.",
    inputSchema: {
      type: "object",
      properties: { id: str("Id da transferência (veja consultar_transferencias).") },
      required: ["id"],
      additionalProperties: false,
    },
    somenteLeitura: false,
    destrutiva: true,
    run: (deps, key, args) => {
      if (typeof args.id !== "string") throw new AgentError(400, "requisicao_invalida", "Informe o id da transferência.");
      return agentApagarTransferencia(deps, key, args.id);
    },
  },
];

// ---------------------------------------------------------------------------
// JSON-RPC
// ---------------------------------------------------------------------------
export interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}
export interface RpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const erroRpc = (id: RpcResponse["id"], code: number, message: string, data?: unknown): RpcResponse => ({
  jsonrpc: "2.0",
  id,
  error: { code, message, ...(data !== undefined ? { data } : {}) },
});

const INSTRUCOES =
  "Operador do FocoFinanceiro. Categoria é o que foi comprado; Pix, Débito e cartão são forma de pagamento. " +
  "Chame listar_categorias antes de lançar; se faltar a categoria, use criar_categoria. " +
  "Dinheiro que só mudou de conta própria é registrar_transferencia, nunca entrada. " +
  "Envie sempre idempotency_key nas gravações. " +
  "Manual completo: /llms.txt.";

/** Processa uma mensagem JSON-RPC. Devolve null para notificações (sem resposta). */
export async function tratarMensagemMcp(deps: AgentDeps, key: string, msg: RpcRequest): Promise<RpcResponse | null> {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return erroRpc(msg && typeof msg === "object" && msg.id !== undefined ? msg.id : null, -32600, "Requisição JSON-RPC inválida.");
  }
  const ehNotificacao = msg.id === undefined || msg.id === null;
  const id = msg.id ?? null;

  switch (msg.method) {
    case "initialize": {
      // Valida a chave logo no início (e deixa a chamada na auditoria).
      await agentMe(deps, key);
      const pedida = typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : "";
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: MCP_VERSOES.includes(pedida) ? pedida : MCP_VERSOES[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "focofinanceiro", version: "1.0.0" },
          instructions: INSTRUCOES,
        },
      };
    }
    case "ping":
      return ehNotificacao ? null : { jsonrpc: "2.0", id, result: {} };

    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: FERRAMENTAS.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
            annotations: { readOnlyHint: t.somenteLeitura, destructiveHint: !!t.destrutiva },
          })),
        },
      };

    case "tools/call": {
      const nome = msg.params?.name;
      const ferramenta = FERRAMENTAS.find((t) => t.name === nome);
      if (!ferramenta) return erroRpc(id, -32602, `Ferramenta desconhecida: ${String(nome)}`);
      const args = (msg.params?.arguments ?? {}) as Args;
      if (typeof args !== "object" || Array.isArray(args)) {
        return erroRpc(id, -32602, "arguments deve ser um objeto.");
      }
      try {
        const r = await ferramenta.run(deps, key, args);
        return {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify({ ok: true, ...r.body }) }], isError: false },
        };
      } catch (e) {
        if (e instanceof AgentError && e.status !== 401) {
          const corpo = { ok: false, codigo: e.codigo, mensagem: e.message, ...e.extra };
          return {
            jsonrpc: "2.0",
            id,
            result: { content: [{ type: "text", text: JSON.stringify(corpo) }], isError: true },
          };
        }
        throw e; // 401 e erros inesperados sobem para a camada HTTP
      }
    }

    default:
      if (msg.method.startsWith("notifications/") || ehNotificacao) return null;
      return erroRpc(id, -32601, `Método não suportado: ${msg.method}`);
  }
}

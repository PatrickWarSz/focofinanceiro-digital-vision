import { z } from "zod";
import {
  NOTA_TRANSFERENCIA,
  chamar,
  falhaDoBanco,
  hojeBrasilia,
  parsePeriodo,
  transferenciasDoAno,
  type AgentDeps,
  type AgentResult,
  type TransferenciaOut,
} from "./core";
import { dataSchema, dinheiroSchema, exigirUuid, idemSchema, lerCorpo } from "./ops";
import { r2 } from "./month";

// Transferência entre contas próprias (ex.: Asaas -> Itaú). É um registro NEUTRO, separado
// dos lançamentos: não entra em entradas, saídas, categorias, donut nem saldo do mês.
// Regras no banco: db/20261220_agent_transferencias.sql.

const contaSchema = (campo: string) =>
  z
    .string({ required_error: `${campo} é obrigatória`, invalid_type_error: `${campo} deve ser texto` })
    .trim()
    .min(1, `${campo} é obrigatória`)
    .max(60, `${campo} deve ter até 60 caracteres`);

export const transferenciaSchema = z.object({
  valor: dinheiroSchema,
  conta_origem: contaSchema("conta_origem"),
  conta_destino: contaSchema("conta_destino"),
  data: dataSchema.optional(),
  descricao: z.string().trim().max(160, "descricao deve ter até 160 caracteres").optional(),
  observacao: z.string().trim().max(500, "observacao deve ter até 500 caracteres").optional(),
  idempotency_key: idemSchema.optional(),
});

function normalizar(t: Record<string, unknown>): TransferenciaOut {
  return {
    id: String(t.id),
    data: String(t.data),
    valor: Number(t.valor),
    conta_origem: String(t.conta_origem),
    conta_destino: String(t.conta_destino),
    descricao: (t.descricao as string | null) ?? null,
    observacao: (t.observacao as string | null) ?? null,
    origem: String(t.origem ?? "manual"),
  };
}

export async function agentCriarTransferencia(
  deps: AgentDeps,
  key: string,
  corpo: unknown,
  idempotencyHeader?: string | null,
): Promise<AgentResult> {
  const d = lerCorpo(transferenciaSchema, corpo);
  const idem = d.idempotency_key ?? (idempotencyHeader?.trim() || undefined);
  const resp = await chamar<{
    ok: boolean;
    criado?: boolean;
    transferencia?: Record<string, unknown>;
    avisos?: unknown[];
  }>(deps, "finan_agent_criar_transferencia", {
    p_key: key,
    p_dados: {
      valor: d.valor,
      conta_origem: d.conta_origem,
      conta_destino: d.conta_destino,
      data: d.data,
      descricao: d.descricao,
      observacao: d.observacao,
      idempotency_key: idem,
    },
  });
  if (!resp.ok) falhaDoBanco(resp);
  return {
    status: resp.criado ? 201 : 200,
    body: {
      criado: !!resp.criado,
      transferencia: normalizar(resp.transferencia ?? {}),
      avisos: resp.avisos ?? [],
      nota: NOTA_TRANSFERENCIA,
    },
  };
}

export async function agentApagarTransferencia(deps: AgentDeps, key: string, id: string): Promise<AgentResult> {
  exigirUuid(id);
  const resp = await chamar<{ ok: boolean; transferencia?: Record<string, unknown> }>(
    deps,
    "finan_agent_apagar_transferencia",
    { p_key: key, p_id: id },
  );
  if (!resp.ok) falhaDoBanco(resp);
  return { status: 200, body: { apagada: true, transferencia: normalizar(resp.transferencia ?? {}) } };
}

export async function agentListarTransferencias(
  deps: AgentDeps,
  key: string,
  periodo?: string | null,
): Promise<AgentResult> {
  const p = periodo?.trim() || hojeBrasilia(deps).slice(0, 7);
  const { ano } = parsePeriodo(p);
  const lista = await transferenciasDoAno(deps, key, ano);
  const doMes = lista.filter((t) => t.data.slice(5, 7) === p.slice(5, 7));
  return {
    status: 200,
    body: {
      periodo: p,
      transferencias: doMes,
      total_movimentado: r2(doMes.reduce((s, t) => s + t.valor, 0)),
      nota: NOTA_TRANSFERENCIA,
    },
  };
}

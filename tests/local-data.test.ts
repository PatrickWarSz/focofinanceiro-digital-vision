import { describe, expect, test } from "bun:test";
import {
  CHAVE_ACESSO_LIBERADO,
  CHAVE_COACH_ANTIGO,
  CHAVE_FILA_OUTBOX,
  PREFIXO_ANO_ABERTO,
  PREFIXO_SNAPSHOT,
  limparDadosLocais,
  type AdaptadorStorage,
} from "@/lib/local-data";
import { MENSAGEM_PENDENCIAS, executarSaida, type DependenciasSaida } from "@/lib/logout-flow";

function storageFalso(inicial: Record<string, string>): AdaptadorStorage & { dados: Record<string, string> } {
  const dados = { ...inicial };
  return {
    dados,
    get length() { return Object.keys(dados).length; },
    key: (i) => Object.keys(dados)[i] ?? null,
    removeItem: (k) => void delete dados[k],
  };
}
function idbFalso(inicial: Record<string, unknown>) {
  const dados = { ...inicial };
  return { dados, keys: async () => Object.keys(dados), del: async (k: string) => void delete dados[k] };
}

describe("limpeza de dados locais no logout", () => {
  const montar = () => ({
    idb: idbFalso({
      [`${PREFIXO_SNAPSHOT}2026`]: { transacoes: [1] },
      [`${PREFIXO_SNAPSHOT}2025`]: { transacoes: [2] },
      [CHAVE_FILA_OUTBOX]: [{ op: "x" }],
      "outra-lib:chave": "fica",
    }),
    local: storageFalso({
      [CHAVE_ACESSO_LIBERADO]: "1",
      [CHAVE_COACH_ANTIGO]: "[conversa]",
      "focofinanceiro:theme": "dark",
      "finan_seed_essenciais_v2_ws1": "1",
      "finan_rules_ws1": "[]",
    }),
    session: storageFalso({ [`${PREFIXO_ANO_ABERTO}2026`]: "2026", "outra": "fica" }),
  });

  test("apaga snapshot offline de todos os anos, fila de envio, cache de acesso, conversa do coach e ano aberto", async () => {
    const a = montar();
    await limparDadosLocais(a);
    expect(Object.keys(a.idb.dados)).toEqual(["outra-lib:chave"]);
    expect(a.local.dados[CHAVE_ACESSO_LIBERADO]).toBeUndefined();
    expect(a.local.dados[CHAVE_COACH_ANTIGO]).toBeUndefined();
    expect(a.session.dados[`${PREFIXO_ANO_ABERTO}2026`]).toBeUndefined();
  });

  test("mantém o que não é dado financeiro: tema, seed de categorias, regras locais e dados de outras bibliotecas", async () => {
    const a = montar();
    await limparDadosLocais(a);
    expect(a.local.dados["focofinanceiro:theme"]).toBe("dark");
    expect(a.local.dados["finan_seed_essenciais_v2_ws1"]).toBe("1");
    expect(a.local.dados["finan_rules_ws1"]).toBe("[]");
    expect(a.session.dados["outra"]).toBe("fica");
    expect(a.idb.dados["outra-lib:chave"]).toBe("fica");
  });

  test("sessão que cai sozinha: limpa o resto mas preserva a fila de lançamentos ainda não enviados", async () => {
    const a = montar();
    await limparDadosLocais(a, { manterFilaPendente: true });
    expect(a.idb.dados[CHAVE_FILA_OUTBOX]).toBeDefined();
    expect(a.idb.dados[`${PREFIXO_SNAPSHOT}2026`]).toBeUndefined();
  });

  test("armazenamento indisponível ou quebrado nunca lança erro (não trava o logout)", async () => {
    await expect(limparDadosLocais({ idb: null, local: null, session: null })).resolves.toEqual([]);
    const quebrado = {
      keys: async () => { throw new Error("idb negado"); },
      del: async () => { throw new Error("x"); },
    };
    const storageQuebrado = {
      length: 1,
      key: () => { throw new Error("storage negado"); },
      removeItem: () => { throw new Error("storage negado"); },
    };
    await expect(limparDadosLocais({ idb: quebrado, local: storageQuebrado, session: storageQuebrado })).resolves.toBeDefined();
  });
});

describe("fluxo de saída", () => {
  function deps(over: Partial<DependenciasSaida> = {}) {
    const ordem: string[] = [];
    const d: DependenciasSaida = {
      drenarFila: async () => void ordem.push("drenar"),
      temPendencias: async () => false,
      confirmar: () => (ordem.push("confirmar"), true),
      encerrarSessao: async () => void ordem.push("sessao"),
      esquecerFilaEmMemoria: () => void ordem.push("esquecer"),
      limparDadosLocais: async () => void ordem.push("limpar"),
      ...over,
    };
    return { d, ordem };
  }

  test("caminho normal: tenta enviar, encerra a sessão e apaga os dados locais", async () => {
    const { d, ordem } = deps();
    expect(await executarSaida(d)).toBe("saiu");
    expect(ordem).toEqual(["drenar", "sessao", "esquecer", "limpar"]);
  });

  test("com lançamentos pendentes pergunta antes; se a pessoa desistir, não sai nem apaga nada", async () => {
    let msg = "";
    const { d, ordem } = deps({ temPendencias: async () => true, confirmar: (m) => ((msg = m), false) });
    expect(await executarSaida(d)).toBe("cancelado");
    expect(msg).toBe(MENSAGEM_PENDENCIAS);
    expect(ordem).toEqual(["drenar"]);
  });

  test("com pendências e confirmação, sai e descarta", async () => {
    const { d, ordem } = deps({ temPendencias: async () => true });
    expect(await executarSaida(d)).toBe("saiu");
    expect(ordem).toContain("limpar");
  });

  test("rede ruim não prende o logout: tempo limite no envio, e falha no encerramento da sessão não impede a limpeza", async () => {
    const { d, ordem } = deps({
      drenarFila: () => new Promise<void>(() => {}), // nunca termina
      encerrarSessao: async () => { throw new Error("sem rede"); },
    });
    expect(await executarSaida(d, 20)).toBe("saiu");
    expect(ordem).toEqual(["esquecer", "limpar"]);
  });
});

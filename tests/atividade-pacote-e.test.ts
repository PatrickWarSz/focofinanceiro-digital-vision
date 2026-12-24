import { describe, expect, test } from "bun:test";
import { descricaoCodigo, descricaoOperacao } from "../src/lib/finance/integracoes";

describe("atividade recente traduz saldo inicial, planejamento e cartões (Pacote E)", () => {
  test("nenhuma operação nova aparece como texto técnico", () => {
    const esperado: Record<string, string> = {
      ajustar_saldo_inicial: "Ajustou o saldo inicial do mês",
      ajustar_planejamento: "Ajustou o esperado do mês",
      criar_cartao: "Criou um cartão",
      editar_cartao: "Editou um cartão",
      registrar_pagamento_fatura: "Registrou um pagamento de fatura",
      apagar_pagamento_fatura: "Apagou um pagamento de fatura",
      ajustar_fatura_inicial: "Ajustou a fatura inicial de um cartão",
      fatura_pagamentos: "Consultou pagamentos de fatura",
    };
    for (const [op, texto] of Object.entries(esperado)) {
      expect(descricaoOperacao(op)).toBe(texto);
      expect(descricaoOperacao(op)).not.toContain("_");
    }
  });
  test("recusas novas viram frase em português", () => {
    for (const c of [
      "periodo_invalido", "item_duplicado", "itens_invalidos", "categoria_sem_planejamento", "cartao_duplicado", "cartao_nao_encontrado",
      "cartao_ambiguo", "dia_invalido", "limite_invalido", "nada_para_alterar", "pagamento_nao_encontrado", "possivel_pagamento_ja_lancado",
    ]) {
      const d = descricaoCodigo(c);
      expect(d).toBeTruthy();
      expect(d).not.toContain("_");
    }
    expect(descricaoCodigo("possivel_pagamento_ja_lancado")).toContain("nada foi registrado");
  });
});

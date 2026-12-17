import { describe, expect, test } from "bun:test";
import {
  compromissosDoMes,
  estaAtrasada,
  hojeLocalISO,
  inicioDoProximoMes,
  mapCompromisso,
  type Compromisso,
} from "../src/lib/finance/compromissos";

const base = (o: Partial<Compromisso>): Compromisso => ({
  id: "1", tipo: "saida", nome: "Cheque", valor: 3000, data: "2026-12-20", status: "previsto", observacao: null, ...o,
});

describe("compromissos no calendário", () => {
  test("mapeia a linha do banco (numeric vem como texto)", () => {
    expect(mapCompromisso({ id: "a", tipo: "entrada", nome: "13º", valor: "550.00", data: "2026-12-20T00:00:00Z", status: "pago" })).toEqual({
      id: "a", tipo: "entrada", nome: "13º", valor: 550, data: "2026-12-20", status: "pago", observacao: null,
    });
    expect(mapCompromisso({ id: "b", tipo: "xyz", nome: "n", valor: 1, data: "2026-01-01", status: "???" }).status).toBe("previsto");
  });

  test("filtra o mês, ignora cancelados e ordena por dia", () => {
    const lista = [
      base({ id: "1", data: "2026-12-20", nome: "B" }),
      base({ id: "2", data: "2026-12-05", nome: "A" }),
      base({ id: "3", data: "2027-01-05" }),
      base({ id: "4", data: "2026-12-10", status: "cancelado" }),
    ];
    const r = compromissosDoMes(lista, "2026-12", "2026-12-16");
    expect(r.map((c) => [c.sourceId, c.dia])).toEqual([["2", 5], ["1", 20]]);
    expect(r[0].id).toBe("cmp-2");
  });

  test("atrasado só para saída prevista com data vencida (em qualquer mês)", () => {
    const r = compromissosDoMes(
      [
        base({ id: "venc", data: "2026-12-10" }),
        base({ id: "futuro", data: "2026-12-20" }),
        base({ id: "pago", data: "2026-12-10", status: "pago" }),
        base({ id: "entrada", data: "2026-12-10", tipo: "entrada" }),
      ],
      "2026-12",
      "2026-12-16",
    );
    const por = Object.fromEntries(r.map((c) => [c.sourceId, c]));
    expect(por.venc.atrasado).toBe(true);
    expect(por.futuro.atrasado).toBe(false);
    expect(por.pago.atrasado).toBe(false);
    expect(por.pago.pago).toBe(true);
    expect(por.entrada.atrasado).toBe(false);
    // mês passado ainda previsto continua atrasado
    expect(compromissosDoMes([base({ data: "2026-10-05" })], "2026-10", "2026-12-16")[0].atrasado).toBe(true);
  });

  test("regra de atrasada do calendário", () => {
    expect(estaAtrasada({ pago: false, dia: 5 }, true, 10)).toBe(true); // conta comum vencida no mês corrente
    expect(estaAtrasada({ pago: false, dia: 5 }, false, 10)).toBe(false); // mês diferente
    expect(estaAtrasada({ pago: true, dia: 5 }, true, 10)).toBe(false);
    expect(estaAtrasada({ pago: false, dia: 25, atrasado: true }, false, 10)).toBe(true); // compromisso decide sozinho
    expect(estaAtrasada({ pago: false, dia: 5, atrasado: false }, true, 10)).toBe(false);
    expect(estaAtrasada({ pago: false, dia: 5, tipo: "entrada" }, true, 10)).toBe(false);
  });

  test("início do próximo mês, com virada de ano", () => {
    expect(inicioDoProximoMes("2026-11")).toBe("2026-12-01");
    expect(inicioDoProximoMes("2026-12")).toBe("2027-01-01");
    expect(inicioDoProximoMes("2026-01")).toBe("2026-02-01");
  });
  test("hoje local", () => {
    expect(hojeLocalISO(new Date(2026, 11, 5))).toBe("2026-12-05");
  });
});

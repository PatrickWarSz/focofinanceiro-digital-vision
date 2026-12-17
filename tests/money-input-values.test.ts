import { expect, test } from "bun:test";
import { parseDecimalBR, roundMoney } from "../src/lib/finance/format";

test("contribuição mensal tem centavos arredondados", () => {
  expect(roundMoney(900 / 11)).toBe(81.82);
});
test("vírgula decimal pt-BR preserva o valor", () => {
  expect(parseDecimalBR("81,82")).toBe(81.82);
  expect(parseDecimalBR("1.234,56")).toBe(1234.56);
});
test("entrada monetária inválida não vira um valor truncado", () => {
  expect(parseDecimalBR("81,82abc")).toBeNull();
  expect(parseDecimalBR("81,825")).toBeNull();
});
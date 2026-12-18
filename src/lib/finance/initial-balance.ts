import { parseDecimalBR } from "./format";

/** Saldo de abertura pode ser devedor; não altera os inputs de gastos/aportes. */
export function parseInitialBalance(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const negative = trimmed.startsWith("-");
  const amount = parseDecimalBR(negative ? trimmed.slice(1) : trimmed);
  if (amount === null || (negative && !trimmed.slice(1).trim())) return null;
  return negative && amount !== 0 ? -amount : amount;
}
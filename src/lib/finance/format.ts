export const BRL = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

export function formatBRL(value: number | null | undefined): string {
  if (value == null || isNaN(value)) return "R$ 0,00";
  return BRL.format(value);
}

export function formatBRLSigned(value: number): string {
  if (value === 0) return "R$ 0,00";
  const s = BRL.format(Math.abs(value));
  return value < 0 ? `-${s}` : s;
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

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

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function parseDecimalBR(value: string): number | null {
  const normalized = value.trim().replace(/\s/g, "");
  if (!normalized) return 0;
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(normalized)) return null;
  const amount = Number(normalized.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(amount) ? roundMoney(amount) : null;
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export interface InvoiceLine {
  description: string;
  quantity: number;
  unit_amount: number;
}

/** Amounts are rounded to cents at each step so the PDF, the list and the database always agree. */
export function invoiceTotals(lines: InvoiceLine[], taxRatePercent: number) {
  const round = (value: number) => Math.round(value * 100) / 100;
  const subtotal = round(lines.reduce((sum, line) => sum + round(line.quantity * line.unit_amount), 0));
  const tax = round(subtotal * (taxRatePercent / 100));
  return { subtotal, tax, total: round(subtotal + tax) };
}

/** To the cent. Prices elsewhere are rounded to whole amounts, which a bill must never be. */
export function money(value: number, currency: string): string {
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(value); } catch { return `${currency} ${value.toFixed(2)}`; }
}

/** INV-2026-007 and so on, counted per calendar year. Quotes are Q-, certificates of authenticity COA-. */
export function nextNumber(existing: string[], year: number, kind: 'INV' | 'Q' | 'COA' = 'INV'): string {
  const prefix = `${kind}-${year}-`;
  const highest = existing
    .filter((number) => number.startsWith(prefix))
    .map((number) => Number(number.slice(prefix.length)))
    .filter(Number.isFinite)
    .reduce((max, value) => Math.max(max, value), 0);
  return `${prefix}${String(highest + 1).padStart(3, '0')}`;
}

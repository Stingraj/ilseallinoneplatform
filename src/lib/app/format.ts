/** Dates and prices as Ilse reads and writes them. */

const two = (n: number) => String(n).padStart(2, '0');
/** The date on this phone, not in London. */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const plusDays = (days: number, from = new Date()) => localDay(new Date(from.getFullYear(), from.getMonth(), from.getDate() + days));

export function dayName(day: string, today = localDay()): string {
  if (day === today) return 'Today';
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const [ty, tm, td] = today.split('-').map(Number);
  const away = Math.round((date.getTime() - new Date(ty, tm - 1, td).getTime()) / 86_400_000);
  if (away === 1) return 'Tomorrow';
  if (away === -1) return 'Yesterday';
  if (away > 1 && away < 7) return new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(date);
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', ...(y === ty ? {} : { year: 'numeric' }) }).format(date);
}
/** "10:42" today, "Yesterday", "3 March". */
export function moment(iso: string, now = new Date()): string {
  const date = new Date(iso);
  return localDay(date) === localDay(now) ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(date) : dayName(localDay(date), localDay(now));
}

export function money(amount: number, currency: string | null): string {
  const options = { style: 'currency' as const, currency: currency || 'USD', minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 };
  try { return new Intl.NumberFormat('en-US', options).format(amount); } catch { return `${amount} ${currency}`; }
}

/** "1,900", "1.900,50", "$ 1 900" and "1900" all mean what they look like. null: empty. NaN: not a price. */
export function parsePrice(text: string): number | null {
  let t = text.replace(/[\s'’$€£]/g, '').replace(/^[a-z]{2,3}|[a-z]{2,3}$/gi, '');
  if (!t) return text.trim() ? NaN : null; // words without a figure are not "no price"
  if (!/^\d[\d.,]*$/.test(t)) return NaN;
  const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  const mark = t[last];
  // One mark with three figures behind it separates thousands: nobody prices a painting in tenths of a cent.
  const decimals = last >= 0 && t.length - last - 1 <= 2 && t.indexOf(mark) === last;
  t = decimals ? `${t.slice(0, last).replace(/[.,]/g, '')}.${t.slice(last + 1)}` : t.replace(/[.,]/g, '');
  return Number(t);
}

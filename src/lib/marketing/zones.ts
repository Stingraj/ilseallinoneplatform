/** Wall-clock times for date fields: what people type is always meant in the workspace's own time zone, not the browser's. */
const parts = (ms: number, timeZone: string) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(ms).map((p) => [p.type, p.value]));
const wall = (ms: number, timeZone: string) => { const p = parts(ms, timeZone); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second); };

/** "2027-05-12T18:00" for an <input type="datetime-local">. */
export function toLocal(iso: string, timeZone: string): string { const p = parts(Date.parse(iso), timeZone); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; }
/** The moment a wall-clock time stands for. In the hour that is skipped in spring, the time after the gap is used. */
export function fromLocal(local: string, timeZone: string): string {
  const [, y, m, d, h, min] = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(local)!.map(Number);
  const asUtc = Date.UTC(y, m - 1, d, h, min);
  // The offsets a day before and a day after cover both sides of a clock change.
  const [before, after] = [-86_400_000, 86_400_000].map((shift) => asUtc - (wall(asUtc + shift, timeZone) - (asUtc + shift)));
  const right = [before, after].filter((ms) => wall(ms, timeZone) === asUtc);
  return new Date(right.length ? Math.min(...right) : Math.max(before, after)).toISOString();
}

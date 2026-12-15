/** Integer-cents and basis-point helpers. Never use floats for stored money. */

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const int = new Intl.NumberFormat('en-US');
const date = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

export const fmtCents = (c: number) => usd.format(c / 100);
export const fmtCentsWhole = (c: number) => usd0.format(Math.round(c / 100));
export const fmtBp = (bp: number) => pct.format(bp / 10000);
export const fmtInt = (n: number) => int.format(n);
export const fmtDate = (iso: string) => date.format(new Date(iso + 'T00:00:00Z'));

/** Parse a user-entered money string ("$1,234.5", "12") to integer cents, or null. */
export function parseCents(input: string): number | null {
  const s = input.trim().replace(/[$,\s]/g, '');
  const m = /^(-?)(\d+)(?:\.(\d{0,4}))?$/.exec(s);
  if (!m) return null;
  // Exact decimal arithmetic on the string: avoids 1.005 * 100 = 100.4999… float errors.
  const frac = (m[3] ?? '').padEnd(4, '0');
  let cents = Number(m[2]) * 100 + Number(frac.slice(0, 2));
  if (Number(frac.slice(2)) >= 50) cents += 1;
  if (!Number.isSafeInteger(cents)) return null;
  return m[1] === '-' ? -cents : cents;
}

/** Parse a percent string ("25", "7.5%", "0.25%") to integer basis points, or null. */
export function parseBp(input: string): number | null {
  const s = input.trim().replace(/[%\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

/** Round half away from zero. */
export function roundHalfUp(n: number): number {
  return Math.sign(n) * Math.round(Math.abs(n));
}

/** Round a positive amount of cents UP to the next multiple of `increment` cents. */
export function ceilTo(cents: number, increment: number): number {
  if (increment <= 1) return Math.ceil(cents);
  return Math.ceil(cents / increment) * increment;
}

export const todayIso = (now = new Date()) => now.toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

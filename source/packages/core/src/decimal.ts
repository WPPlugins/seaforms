/**
 * Fixed-point decimals for prices and expressions (§7.7): a BigInt scaled by 10^6.
 * Multiplication and division round half away from zero to 6 digits, so the browser,
 * the server and every renderer get the same cents. Never use floats for money.
 */

export type Dec = bigint;

export const SCALE_DIGITS = 6;
/**
 * 10^n as a BigInt. Not `10n ** BigInt(n)`: bundlers that target older browsers (Webflow's does)
 * rewrite `**` as Math.pow, which throws on BigInts.
 */
const pow10 = (n: number): bigint => BigInt(`1${"0".repeat(n)}`);
const SCALE = pow10(SCALE_DIGITS);

export const ZERO: Dec = 0n;
export const ONE: Dec = SCALE;

/** n / d rounded half away from zero. d must not be 0. */
function divRound(n: bigint, d: bigint): bigint {
  if (d < 0n) { n = -n; d = -d; }
  const q = n / d;
  const r = n % d;
  if (r === 0n) return q;
  const twice = (r < 0n ? -r : r) * 2n;
  return twice >= d ? q + (n < 0n ? -1n : 1n) : q;
}

/**
 * A decimal from its written form: "12", "-0.5", ".25", "1e-7", "1.5e+3".
 * Digits beyond the 6th are rounded half away from zero. Returns null for anything else.
 */
export function parseDec(text: string): Dec | null {
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text.trim());
  if (!m) return null;
  const [, sign, int = "", frac = "", exp = "0"] = m;
  if (int === "" && frac === "") return null;
  const digits = BigInt(`${int}${frac}` || "0");
  const shift = Number(exp) - frac.length + SCALE_DIGITS; // value = digits × 10^shift, in units of 10^-6
  if (!Number.isSafeInteger(shift) || Math.abs(shift) > 400) return null;
  const v = shift >= 0 ? digits * pow10(shift) : divRound(digits, pow10(-shift));
  return sign === "-" ? -v : v;
}

/** A JSON number, converted through its shortest string form (§7.7): 0.1 is exactly 0.1. */
export function fromNumber(n: number): Dec {
  if (!Number.isFinite(n)) throw new RangeError(`Not a finite number: ${n}`);
  return parseDec(String(n))!;
}

export const fromInt = (n: number | bigint): Dec => BigInt(n) * SCALE;

export const add = (a: Dec, b: Dec): Dec => a + b;
export const sub = (a: Dec, b: Dec): Dec => a - b;
export const neg = (a: Dec): Dec => -a;
export const abs = (a: Dec): Dec => (a < 0n ? -a : a);
export const mul = (a: Dec, b: Dec): Dec => divRound(a * b, SCALE);
/** a / b, or null when b is 0 (the expression is then invalid, §7.7). */
export const div = (a: Dec, b: Dec): Dec | null => (b === 0n ? null : divRound(a * SCALE, b));
export const cmp = (a: Dec, b: Dec): -1 | 0 | 1 => (a < b ? -1 : a > b ? 1 : 0);
export const min = (a: Dec, b: Dec): Dec => (a < b ? a : b);
export const max = (a: Dec, b: Dec): Dec => (a > b ? a : b);

/** Round half away from zero to `dp` decimal places (0–6). */
export function round(a: Dec, dp = 0): Dec {
  const step = pow10(SCALE_DIGITS - Math.max(0, Math.min(SCALE_DIGITS, dp)));
  return divRound(a, step) * step;
}

export function floor(a: Dec): Dec {
  const q = a / SCALE;
  return (a < 0n && a % SCALE !== 0n ? q - 1n : q) * SCALE;
}

export function ceil(a: Dec): Dec {
  const q = a / SCALE;
  return (a > 0n && a % SCALE !== 0n ? q + 1n : q) * SCALE;
}

/** Major units to integer minor units, rounded half away from zero: 82.5 AUD → 8250. */
export function toMinor(a: Dec, decimals: number): number {
  return Number(divRound(a, pow10(SCALE_DIGITS - decimals)));
}

/** Integer minor units back to major units: 8250 → 82.5. */
export const fromMinor = (minor: number, decimals: number): Dec => BigInt(minor) * pow10(SCALE_DIGITS - decimals);

/** The shortest exact string: 190, 82.5, -0.000001. */
export function toString(a: Dec): string {
  const sign = a < 0n ? "-" : "";
  const v = a < 0n ? -a : a;
  const int = v / SCALE;
  const frac = (v % SCALE).toString().padStart(SCALE_DIGITS, "0").replace(/0+$/, "");
  return `${sign}${int}${frac ? `.${frac}` : ""}`;
}

/** For display and tests only; never feed the result back into money maths. */
export const toNumber = (a: Dec): number => Number(toString(a));

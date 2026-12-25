/**
 * Format checks and normalising (§4.5, §7.5). The browser and the server run this same code,
 * which is how "the server is never stricter than the client" holds. No custom regular
 * expressions, no locale, no network.
 */
import type { PatternPresets } from "./schema.ts";

/** Something, @, a domain with at least one dot and a 2+ letter ending. "maya@" fails. */
export function isEmail(v: string): boolean {
  if (v.length > 254) return false;
  const at = v.lastIndexOf("@");
  if (at < 1 || at > 64) return false;
  const local = v.slice(0, at);
  const domain = v.slice(at + 1);
  if (/[\s@]/.test(local) || /[\s@]/.test(domain)) return false;
  const labels = domain.split(".");
  if (labels.length < 2 || labels.some((l) => l === "" || l.startsWith("-") || l.endsWith("-"))) return false;
  return /^[\p{L}]{2,}$/u.test(labels.at(-1)!) || /^xn--[a-z0-9-]+$/i.test(labels.at(-1)!);
}

/** 6–20 digits, with an optional leading +, and ( ) - . or spaces between (§4.5). */
export function isPhone(v: string): boolean {
  if (!/^\+?[\d\s().-]+$/.test(v)) return false;
  const digits = v.replace(/\D/g, "").length;
  return digits >= 6 && digits <= 20;
}

/**
 * Countries whose national numbers are dialled with a leading 0 that the international form drops
 * (0400 111 222 in Australia is +61 400 111 222), and the two dialled without one (NANP: ten digits).
 */
const TRUNK_ZERO: Record<string, string> = {
  AU: "61", NZ: "64", GB: "44", IE: "353", DE: "49", AT: "43", CH: "41", FR: "33", BE: "32", NL: "31", SE: "46", FI: "358",
  ZA: "27", IN: "91", JP: "81", KR: "82", MY: "60", ID: "62", PH: "63", TH: "66", VN: "84", TR: "90", IL: "972", EG: "20", NG: "234", KE: "254", BR: "55", AR: "54", PK: "92", BD: "880", TW: "886", CN: "86",
};
const NANP = new Set(["US", "CA"]);

/**
 * A phone answer as an international number (E.164: + and up to 15 digits), for integrations that
 * take only that (§9.4). Typed with a + it's used as it is; typed nationally, the question's
 * `defaultCountry` says where it's from. Best effort, never a rejection: null when it can't be told.
 */
export function toE164(raw: string, defaultCountry?: string): string | null {
  const s = raw.replace(/[\s().-]/g, "");
  const ok = (n: string) => (/^\+[1-9]\d{6,14}$/.test(n) ? n : null);
  if (s.startsWith("+")) return ok(s);
  if (s.startsWith("00")) return ok(`+${s.slice(2)}`);
  if (!/^\d+$/.test(s) || !defaultCountry) return null;
  if (NANP.has(defaultCountry)) return s.length === 10 ? ok(`+1${s}`) : s.length === 11 && s.startsWith("1") ? ok(`+${s}`) : null;
  const code = TRUNK_ZERO[defaultCountry];
  return code && /^0[1-9]/.test(s) ? ok(`+${code}${s.slice(1)}`) : null;
}

/**
 * A web address. "northwind.co" is accepted and stored as "https://northwind.co" (§4.5).
 * Only http and https; the host needs a dot. Returns the stored form, or null if it isn't one.
 */
export function normaliseUrl(v: string): string | null {
  if (/\s/.test(v)) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(v)?.[1]?.toLowerCase();
  let candidate = v;
  if (scheme === undefined || !v.slice(scheme.length + 1).startsWith("//")) {
    if (scheme !== undefined && !/^\d+$/.test(v.slice(scheme.length + 1).split(/[/?#]/)[0]!)) return null; // "mailto:x", not "host:8080"
    candidate = `https://${v}`;
  } else if (scheme !== "http" && scheme !== "https") return null;
  let host: string;
  try { host = new URL(candidate).hostname; } catch { return null; }
  const labels = host.split(".");
  if (labels.length < 2 || labels.some((l) => l === "")) return null;
  return candidate;
}

/** The ABN checksum: subtract 1 from the first digit, weight, and the sum divides by 89. */
function isAbn(v: string): boolean {
  const d = v.replace(/\s/g, "");
  if (!/^\d{11}$/.test(d)) return false;
  const w = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  const sum = [...d].reduce((s, c, i) => s + (Number(c) - (i === 0 ? 1 : 0)) * w[i]!, 0);
  return sum % 89 === 0;
}

const PATTERNS: Record<(typeof PatternPresets)[number], (v: string) => boolean> = {
  digits: (v) => /^\d+$/.test(v),
  letters: (v) => /^\p{L}+(?:[ '-]\p{L}+)*$/u.test(v),           // any alphabet; single spaces, hyphens, apostrophes between
  alphanumeric: (v) => /^[\p{L}\p{N}]+$/u.test(v),
  "postcode-au": (v) => /^\d{4}$/.test(v),
  "postcode-uk": (v) => /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/i.test(v),
  "zip-us": (v) => /^\d{5}(?:-\d{4})?$/.test(v),
  abn: isAbn,
  "vat-eu": (v) => /^[A-Z]{2}[0-9A-Z+*.]{2,13}$/i.test(v.replace(/\s/g, "")),
};

export const matchesPattern = (preset: (typeof PatternPresets)[number], v: string): boolean => PATTERNS[preset](v);

/** Characters as a person counts them (code points), so an emoji is one. */
export const charLength = (v: string): number => [...v].length;

// ── Dates and times ──────────────────────────────────────────────────────────
const DAY_MS = 86_400_000;

/** "2026-11-16" → days since 1970-01-01, or null if it isn't a real calendar date. */
export function dayNumber(v: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return Math.round(t / DAY_MS);
}

export function fromDayNumber(n: number): string {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** 0 is Sunday, as in `disabledWeekdays`. */
export const weekday = (day: number): number => (((day + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday

/**
 * A date limit: "2027-03-01", "today", "+5d", "-2w", "+3m", "+1y", resolved against `today`.
 * Months and years keep the day of the month, clamped to the month's end (Jan 31 + 1m = Feb 28).
 */
export function resolveDate(limit: string, today: string): number | null {
  const base = dayNumber(today);
  if (limit === "today") return base;
  const rel = /^([+-])(\d{1,4})([dwmy])$/.exec(limit);
  if (!rel) return dayNumber(limit);
  if (base === null) return null;
  const n = Number(rel[2]) * (rel[1] === "-" ? -1 : 1);
  if (rel[3] === "d") return base + n;
  if (rel[3] === "w") return base + 7 * n;
  const d = new Date(base * DAY_MS);
  const months = rel[3] === "m" ? n : 12 * n;
  const y = d.getUTCFullYear() + Math.floor((d.getUTCMonth() + months) / 12);
  const mo = (((d.getUTCMonth() + months) % 12) + 12) % 12;
  const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  return Math.round(Date.UTC(y, mo, Math.min(d.getUTCDate(), last)) / DAY_MS);
}

export const isRelativeDate = (limit: string): boolean => limit === "today" || /^[+-]/.test(limit);

/** "09:30" → minutes since midnight, or null. */
export function minutesOf(v: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

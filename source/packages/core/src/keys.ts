/**
 * Naming rules (§4.10): how keys and option values are made from labels, which names are
 * reserved, and how many decimals a currency allows. The builder, the AI drafter and the
 * template importer all use these, so a label always slugs the same way.
 */

/** A form's id: "frm_" and 10 lower-case base32 characters (§4). */
export const FormIdRe = /^frm_[a-z2-7]{10}$/;

/** Names nobody can use as a field key, variable or group id (§4.10). */
export const RESERVED_NAMES = new Set([
  "id", "meta", "answers", "files", "payment", "tags",
  "subtotal", "total", "deposit", "balance", "tax",
  "constructor",   // every JavaScript object has one, so a page would find an error that isn't there
]);

/** The price's tokens, available in text when something in the form has a price (§8). */
export const PRICING_TOKENS = ["subtotal", "total", "deposit", "balance", "tax"] as const;

/** The option value a choice uses for its "Something else" answer (§4.5.1). */
export const OTHER_VALUE = "other";

export const isReserved = (name: string) => name.startsWith("sf_") || RESERVED_NAMES.has(name);

/** Lower-case ASCII words from a label: "Café & Bar +" → ["cafe", "and", "bar", "plus"]. */
function words(label: string): string[] {
  return label
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")       // strip accents
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\+\s*$/g, " plus")            // "51+" → "51 plus"
    .replace(/\+/g, " plus ")
    .replace(/['’]/g, "")                   // "someone's" → "someones"
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function clip(parts: string[], sep: string, max: number): string {
  let out = "";
  for (const p of parts) {
    const next = out ? `${out}${sep}${p}` : p;
    if (next.length > max) break;
    out = next;
  }
  return out || (parts[0] ?? "").slice(0, max);
}

/** Option value from a label: "$10k–$25k" → "10k-25k", "51+" → "51-plus" (§4.10). */
export function optionValueFrom(label: string): string {
  const v = clip(words(label), "-", 64);
  return v || "option";
}

/** Field key from a label: "Work email" → "work_email"; must start with a letter (§4.10). */
export function keyFrom(label: string): string {
  let k = clip(words(label), "_", 48);
  if (!k) k = "field";
  if (!/^[a-z]/.test(k) || k.startsWith("sf_")) k = `q_${k}`.slice(0, 48);
  if (isReserved(k)) k = `${k}_field`;
  return k;
}

/** The longest key or id, and the longest option value (§4.10). */
export const KEY_MAX = 48, OPTION_VALUE_MAX = 64;

/** A name with its number, the name cut to leave room for it: a 48-character key's second is 46 and "_2". */
const numbered = (base: string, sep: string, n: string | number, max: number) => {
  const end = `${sep}${n}`;
  return `${base.slice(0, max - end.length)}${end}`;
};

/** The first free name: base, base_2, base_3… (or base-2 with sep "-"), never longer than `max`. */
export function unique(base: string, taken: ReadonlySet<string>, sep: "_" | "-" = "_", max = KEY_MAX): string {
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) {
    const candidate = numbered(base, sep, i, max);
    if (!taken.has(candidate)) return candidate;
  }
}

/** Whether `name` is `base`, or what `unique` made of it. */
export function madeFrom(name: string, base: string, sep: "_" | "-" = "_", max = KEY_MAX): boolean {
  const n = new RegExp(`${sep}(\\d+)$`).exec(name)?.[1];
  return name === base || (n !== undefined && name === numbered(base, sep, n, max));
}

/**
 * ISO 4217 minor units for the currencies that don't use 2. A fixed table rather than Intl, so the
 * browser and the server can't disagree because their ICU data differs (§7.9).
 */
const MINOR_UNITS: Record<string, number> = {
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0, PYG: 0, RWF: 0, UGX: 0, UYI: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
  BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
  CLF: 4, UYW: 4,
};

/** How many decimals a currency's amounts may have: AUD 2, JPY 0, KWD 3. */
export const currencyDecimals = (currency: string): number => MINOR_UNITS[currency.toUpperCase()] ?? 2;

/** Number of decimal places in a JSON number, from its shortest string form (§7.7). */
export function decimalsOf(n: number): number {
  const s = String(n);
  if (s.includes("e-")) return Number(s.split("e-")[1]) + (s.split("e-")[0]!.split(".")[1]?.length ?? 0);
  return s.split(".")[1]?.length ?? 0;
}

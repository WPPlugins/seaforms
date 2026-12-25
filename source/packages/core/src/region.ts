/**
 * Where a site and its forms are: a locale (how dates, times and prices are written, schema §4) and
 * a time zone (what "today" is, §7.9), and what follows from them: the currency to guess (§5.2) and
 * what tax is called. Kept here once for the server, the app, the builder and the checker.
 */

/**
 * What a form gets when nobody's browser has said where its site is (one made by an AI tool or the
 * API): UTC belongs to nobody, and en-US is how plain "en" is formatted everywhere, with every
 * currency marked so it can't be mistaken ("$", "A$", "£").
 */
export const NEUTRAL_LOCALE = "en-US";
export const NEUTRAL_TIMEZONE = "UTC";

/** A site's or a browser's locale and time zone; either can be missing. */
export interface Region { locale?: string; timezone?: string }

/** Whether a value is a language tag `Intl` can format with ("en-AU"; "en_AU" isn't one). */
export function isLocale(v: string): boolean {
  if (v.length < 2 || v.length > 35) return false;
  try { return Intl.getCanonicalLocales(v).length === 1; } catch { return false; }
}

/** Whether a value is a time zone's name ("Australia/Adelaide", "UTC"), never an offset ("+09:30"). */
export function isTimeZone(v: string): boolean {
  if (!/^[A-Za-z]/.test(v) || v.length > 64) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: v }); return true; } catch { return false; }
}

/** A locale as `Intl` writes it, from one written loosely ("en_us", "en-US@posix" from a Linux browser), or null. */
export function cleanLocale(v: string | undefined): string | null {
  const tag = v?.trim().split(/[.@]/)[0]!.replace(/_/g, "-");
  if (!tag || !isLocale(tag)) return null;
  return new Intl.Locale(tag).baseName;
}

/** The locale to format with: a form's own, or the neutral one when it isn't real, so nothing that formats ever throws. */
export const formatLocale = (locale: string): string => cleanLocale(locale) ?? NEUTRAL_LOCALE;

/** What this browser says about where it is, real values only: sent when it makes a site or a form. */
export function browserRegion(): Region {
  const locale = cleanLocale((globalThis as { navigator?: { language?: string } }).navigator?.language);
  let timezone: string | undefined;
  try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* a browser that won't say */ }
  return { ...(locale ? { locale } : {}), ...(timezone && isTimeZone(timezone) ? { timezone } : {}) };
}

/** Today in a time zone, as YYYY-MM-DD (§7.9): what the browser and the server both give the engine. */
export function todayIn(timezone: string, now: Date): string {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

// ── What follows from a region ───────────────────────────────────────────────

/** Regions (ISO 3166-1) by the currency they use, of those a form can charge in (currencies.ts). */
const REGIONS: Record<string, string> = {
  AED: "AE", AFN: "AF", ALL: "AL", AMD: "AM", AOA: "AO", ARS: "AR", AUD: "AU CC CX HM KI NF NR TV", AWG: "AW", AZN: "AZ", BAM: "BA", BBD: "BB", BDT: "BD",
  BIF: "BI", BMD: "BM", BND: "BN", BOB: "BO", BRL: "BR", BSD: "BS", BWP: "BW", BYN: "BY", BZD: "BZ", CAD: "CA", CDF: "CD", CHF: "CH LI", CLP: "CL", CNY: "CN",
  COP: "CO", CRC: "CR", CVE: "CV", CZK: "CZ", DJF: "DJ", DKK: "DK FO GL", DOP: "DO", DZD: "DZ", EGP: "EG", ETB: "ET",
  EUR: "AD AT AX BE BG BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA XK YT",
  FJD: "FJ", FKP: "FK", GBP: "GB GG IM JE", GEL: "GE", GIP: "GI", GMD: "GM", GNF: "GN", GTQ: "GT", GYD: "GY", HKD: "HK", HNL: "HN", HTG: "HT", HUF: "HU",
  IDR: "ID", ILS: "IL PS", INR: "IN", JMD: "JM", JPY: "JP", KES: "KE", KGS: "KG", KHR: "KH", KMF: "KM", KRW: "KR", KYD: "KY", KZT: "KZ", LAK: "LA", LBP: "LB",
  LKR: "LK", LRD: "LR", LSL: "LS", MAD: "EH MA", MDL: "MD", MKD: "MK", MMK: "MM", MNT: "MN", MOP: "MO", MUR: "MU", MVR: "MV", MWK: "MW", MXN: "MX", MYR: "MY",
  MZN: "MZ", NAD: "NA", NGN: "NG", NIO: "NI", NOK: "NO SJ", NPR: "NP", NZD: "CK NU NZ PN TK", PAB: "PA", PEN: "PE", PGK: "PG", PHP: "PH", PKR: "PK", PLN: "PL",
  PYG: "PY", QAR: "QA", RON: "RO", RSD: "RS", RUB: "RU", RWF: "RW", SAR: "SA", SBD: "SB", SCR: "SC", SEK: "SE", SGD: "SG", SHP: "SH", SLE: "SL", SOS: "SO",
  SRD: "SR", SZL: "SZ", THB: "TH", TJS: "TJ", TOP: "TO", TRY: "TR", TTD: "TT", TWD: "TW", TZS: "TZ", UAH: "UA",
  USD: "AS BQ EC FM GU IO MH MP PR PW SV TC TL UM US VG VI ZW", UYU: "UY", UZS: "UZ", VND: "VN", VUV: "VU", WST: "WS", XAF: "CF CG CM GA GQ TD",
  XCD: "AG AI DM GD KN LC MS VC", XCG: "CW SX", XOF: "BF BJ CI GW ML NE SN TG", XPF: "NC PF WF", YER: "YE", ZAR: "ZA", ZMW: "ZM",
};
const CURRENCY_BY_REGION = new Map(Object.entries(REGIONS).flatMap(([currency, regions]) => regions.split(" ").map((r) => [r, currency] as const)));

/** The region a locale names ("en-ZA" is ZA), or "" when it names none. */
export function regionOf(locale: string): string {
  const tag = cleanLocale(locale);
  return (tag && new Intl.Locale(tag).region) || "";
}

/** The currency a region uses, when a form can charge in it. */
export const regionCurrency = (region: string): string | undefined => CURRENCY_BY_REGION.get(region);

/** The region a time zone is in ("Africa/Johannesburg" is ZA), or "" when it's in none or this runtime can't say. */
function zoneRegion(timezone: string): string {
  const same = (z: string) => { try { return new Intl.DateTimeFormat("en", { timeZone: z }).resolvedOptions().timeZone; } catch { return z; } };
  const zone = same(timezone);
  for (const region of CURRENCY_BY_REGION.keys()) {
    const at = new Intl.Locale(`und-${region}`) as Intl.Locale & { getTimeZones?: () => string[] | undefined };
    if (!at.getTimeZones) return "";
    if (at.getTimeZones()?.some((z) => z === timezone || z === zone)) return region;
  }
  return "";
}

/**
 * The currency to guess for a site whose maker's browser says this: where its clock is, else where
 * its language is. The clock first, because browsers are so often left in US English elsewhere.
 */
export const guessCurrency = (r: Region): string | undefined =>
  (r.timezone && regionCurrency(zoneRegion(r.timezone))) || (r.locale && regionCurrency(regionOf(r.locale))) || undefined;

const GST = new Set("AU CA IN NZ SG".split(" "));
const VAT = new Set("AE AT BE BG CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IM IT KE LI LT LU LV MC MT NG NL NO PH PL PT RO RS SA SE SI SK TH TR UA VN ZA".split(" "));

/** What tax on a sale is called where a form is. */
export function taxName(locale: string): "GST" | "VAT" | "Sales tax" | "Tax" {
  const region = regionOf(locale);
  return GST.has(region) ? "GST" : VAT.has(region) ? "VAT" : region === "US" ? "Sales tax" : "Tax";
}

/** Whether prices shown to buyers usually include that tax already: GST and VAT do, but not in Canada. */
export const taxIncluded = (locale: string): boolean => regionOf(locale) !== "CA" && ["GST", "VAT"].includes(taxName(locale));

// ── Choosers ─────────────────────────────────────────────────────────────────

const LOCALES = [
  "en-AU", "en-CA", "en-HK", "en-IN", "en-IE", "en-KE", "en-NZ", "en-NG", "en-PH", "en-SG", "en-ZA", "en-AE", "en-GB", "en-US",
  "af-ZA", "ar-AE", "ar-EG", "ar-SA", "bg-BG", "ca-ES", "cs-CZ", "cy-GB", "da-DK", "de-AT", "de-CH", "de-DE", "el-GR", "es-AR", "es-CL", "es-CO", "es-ES", "es-MX", "es-US",
  "et-EE", "fi-FI", "fr-BE", "fr-CA", "fr-CH", "fr-FR", "he-IL", "hi-IN", "hr-HR", "hu-HU", "id-ID", "is-IS", "it-CH", "it-IT", "ja-JP", "ko-KR", "lt-LT", "lv-LV", "ms-MY",
  "nb-NO", "nl-BE", "nl-NL", "pl-PL", "pt-BR", "pt-PT", "ro-RO", "sk-SK", "sl-SI", "sr-RS", "sv-SE", "th-TH", "tr-TR", "uk-UA", "vi-VN", "zh-CN", "zh-HK", "zh-TW",
];

export interface RegionChoice { value: string; label: string; group: string }
const byLabel = (a: RegionChoice, b: RegionChoice) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label);
/** Every choice, and whichever is chosen now even if it isn't one of ours, so a chooser never shows another. */
const withCurrent = (values: string[], current: (string | null | undefined)[]) => [...new Set([...values, ...current.filter((v): v is string => !!v)])];

/** A locale in words: "English (South Africa)". */
export function localeName(locale: string, reader?: string): string {
  try { return new Intl.DisplayNames(reader ? [formatLocale(reader)] : undefined, { type: "language", languageDisplay: "standard" }).of(locale) ?? locale; } catch { return locale; }
}

/** The regions a chooser offers: English first. Site details and the builder's Settings both use it. */
export function localeChoices(...current: (string | null | undefined)[]): RegionChoice[] {
  return withCurrent(LOCALES, current).map((v) => ({ value: v, label: localeName(v), group: v.startsWith("en") ? "English" : "Other languages" })).sort(byLabel);
}

/** Cities Chrome still lists under a name they've left behind, by what people look for now. */
const CITY_NOW: Record<string, string> = {
  Asmera: "Asmara", Calcutta: "Kolkata", Coral_Harbour: "Atikokan", Enderbury: "Kanton", Faeroe: "Faroe", Godthab: "Nuuk",
  Katmandu: "Kathmandu", Kiev: "Kyiv", Ponape: "Pohnpei", Rangoon: "Yangon", Saigon: "Ho Chi Minh", Truk: "Chuuk",
};
const placeName = (part: string) => CITY_NOW[part] ?? part.replace(/_/g, " ");

/** A time zone in words: "Buenos Aires" for "America/Argentina/Buenos_Aires", "Kolkata" for "Asia/Calcutta". */
export const timeZoneName = (tz: string): string => placeName(tz.split("/").at(-1)!);

/** Every time zone this browser knows, by part of the world, with UTC last. */
export function timeZoneChoices(...current: (string | null | undefined)[]): RegionChoice[] {
  const known = (Intl as { supportedValuesOf?: (key: "timeZone") => string[] }).supportedValuesOf?.("timeZone") ?? [];
  const choices = withCurrent(known.filter((z) => z.includes("/")), current.filter((z) => z !== NEUTRAL_TIMEZONE))
    .map((v) => ({ value: v, label: v.split("/").slice(1).reverse().map(placeName).join(", ") || v, group: v.split("/")[0]! }));
  // One place under both its names (Asia/Kolkata chosen elsewhere, Asia/Calcutta on this browser's list) is one choice: the chosen one.
  const chosen = new Map(choices.filter((c) => current.includes(c.value)).map((c) => [`${c.group}/${c.label}`, c.value]));
  return [
    ...choices.filter((c) => (chosen.get(`${c.group}/${c.label}`) ?? c.value) === c.value).sort(byLabel),
    { value: NEUTRAL_TIMEZONE, label: NEUTRAL_TIMEZONE, group: "Other" },
  ];
}

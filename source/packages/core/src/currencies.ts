/**
 * The currencies a form can be priced and charged in (schema §5.2): the ISO 4217 codes Stripe takes
 * card payments in from every country it has accounts in, read from Stripe's own API
 * (`GET /v1/country_specs`, `supported_payment_currencies`, 24 Nov 2026: 45 countries, 134 codes
 * common to all of them). Kept here once: the form format, the server's site settings, the app's
 * Site details and the builder all read it.
 *
 * Left out, so nothing is ever charged a wrong amount:
 * - BHD, JOD, KWD, OMR and TND: three-decimal, and only for accounts in the United Arab Emirates,
 *   with Stripe's own rounding rules.
 * - ISK and UGX: Stripe takes them as two-decimal amounts ending in 00 (docs.stripe.com/currencies,
 *   "Special cases"), while ISO 4217 and our amounts are whole units.
 * - MGA: Stripe charges it as a zero-decimal currency, while ISO 4217 and our amounts have two decimals.
 */
export const CURRENCIES = [
  "AED", "AFN", "ALL", "AMD", "ANG", "AOA", "ARS", "AUD", "AWG", "AZN", "BAM", "BBD", "BDT", "BIF", "BMD", "BND", "BOB", "BRL", "BSD", "BWP",
  "BYN", "BZD", "CAD", "CDF", "CHF", "CLP", "CNY", "COP", "CRC", "CVE", "CZK", "DJF", "DKK", "DOP", "DZD", "EGP", "ETB", "EUR", "FJD", "FKP",
  "GBP", "GEL", "GIP", "GMD", "GNF", "GTQ", "GYD", "HKD", "HNL", "HTG", "HUF", "IDR", "ILS", "INR", "JMD", "JPY", "KES", "KGS", "KHR", "KMF",
  "KRW", "KYD", "KZT", "LAK", "LBP", "LKR", "LRD", "LSL", "MAD", "MDL", "MKD", "MMK", "MNT", "MOP", "MUR", "MVR", "MWK", "MXN", "MYR", "MZN",
  "NAD", "NGN", "NIO", "NOK", "NPR", "NZD", "PAB", "PEN", "PGK", "PHP", "PKR", "PLN", "PYG", "QAR", "RON", "RSD", "RUB", "RWF", "SAR", "SBD",
  "SCR", "SEK", "SGD", "SHP", "SLE", "SOS", "SRD", "STD", "SZL", "THB", "TJS", "TOP", "TRY", "TTD", "TWD", "TZS", "UAH", "USD", "UYU", "UZS",
  "VND", "VUV", "WST", "XAF", "XCD", "XCG", "XOF", "XPF", "YER", "ZAR", "ZMW",
] as const;

/** The ones most sites use, offered first wherever a currency is chosen. */
export const COMMON_CURRENCIES = ["AUD", "NZD", "USD", "CAD", "GBP", "EUR", "SGD", "JPY"] as const;

const KNOWN = new Set<string>(CURRENCIES);
/** Whether a form can be priced and charged in this currency (an upper-case ISO 4217 code). */
export const isCurrency = (code: string): boolean => KNOWN.has(code);

/**
 * The currencies as a chooser offers them: the common ones first, then every one, each named in the
 * reader's language ("AUD, Australian Dollar"). The app's Site details and the builder's Settings both use it.
 */
export function currencyChoices(locale?: string): { value: string; label: string; group: "Common" | "All currencies" }[] {
  let names: Intl.DisplayNames | null = null;
  try { names = new Intl.DisplayNames(locale ? [locale] : undefined, { type: "currency" }); } catch { /* no names: the codes alone */ }
  const label = (c: string) => { const n = names?.of(c); return n && n !== c ? `${c}, ${n}` : c; };
  return [
    ...COMMON_CURRENCIES.map((c) => ({ value: c, label: label(c), group: "Common" as const })),
    ...CURRENCIES.filter((c) => !(COMMON_CURRENCIES as readonly string[]).includes(c)).map((c) => ({ value: c, label: label(c), group: "All currencies" as const })),
  ];
}

/** What's said when one isn't: the same words wherever it's typed. */
export const notACurrency = (code: string): string => `“${code}” isn't a currency Stripe can take card payments in. Use a three-letter code such as AUD, USD or EUR.`;

/**
 * Where a form's money lives (schema §5): prices on its questions, a payment that charges the total
 * or a deposit on it, and the few things that apply to the whole order (charges, tax, a minimum). A
 * form has a price exactly when something in it has one, so there's nothing to switch on, and a
 * price always has a currency to be added up in: the form's own, else (once published) its site's.
 */
import type { CouponResult } from "./engine.ts";
import { currencyDecimals } from "./keys.ts";
import { regionCurrency, regionOf } from "./region.ts";
import type { Coupon, Deposit, Field, FormDefinition } from "./schema.ts";
import { allContent, allFields } from "./walk.ts";

/** The country endings a site's address is read by. Only these: ".co", ".io", ".me" and ".ai" are countries too, and say nothing about where a business is. */
const COUNTRY_ENDINGS: Record<string, string> = { AU: "AU", NZ: "NZ", US: "US", CA: "CA", UK: "GB", GB: "GB", SG: "SG", JP: "JP", IE: "IE", DE: "DE", FR: "FR", NL: "NL" };
/** The regions a definition with no currency is priced by; anywhere else is AUD (§5.2). Never added to: it would change what a form already says it charges. */
const PRICED_REGIONS = new Set(Object.values(COUNTRY_ENDINGS));
export const DEFAULT_CURRENCY = "AUD";

/** What a definition with no currency is priced in: its locale's region's ("en-NZ" is NZD), else Australian dollars (§5.2). */
export function currencyFor(locale: string): string {
  const region = regionOf(locale);
  return (PRICED_REGIONS.has(region) && regionCurrency(region)) || DEFAULT_CURRENCY;
}

/**
 * A site's currency before anyone picks one: from the country ending of its first address that has
 * one ("https://shop.co.nz" is NZD, ".co.uk" GBP), else the guess kept when its maker's browser
 * said where it is (region.ts guessCurrency), else Australian dollars (api.md §8.2).
 */
export function currencyForSite(domains: readonly string[], guess?: string | null): string {
  for (const d of domains) {
    let host = "";
    try { host = new URL(d).hostname; } catch { host = d; }
    const tld = host.split(".").at(-1)?.toUpperCase() ?? "";
    const region = COUNTRY_ENDINGS[tld];
    if (region) return regionCurrency(region)!;
  }
  return guess ?? DEFAULT_CURRENCY;
}

/** What the form is priced in: its own `currency` (a revision always has one), else its locale's (§5.2). */
export const currencyOf = (def: Pick<FormDefinition, "currency" | "locale">): string => def.currency ?? currencyFor(def.locale);

/** The form with the currency it publishes in: its own, else `fallback` (the site's). */
export const withCurrency = <T extends Pick<FormDefinition, "currency">>(def: T, fallback: string): T => (def.currency ? def : { ...def, currency: fallback });

/** Whether the form shows or charges money: something has a price, or a calculation is shown as money (§5.2). */
export const usesMoney = (def: FormDefinition): boolean => hasPrice(def) || !!def.variables?.some((v) => v.format === "money");

/**
 * The form as publishing writes it (§5.2): the site's currency written into a form that shows or
 * charges money and has none of its own. A form without money is left as it is, so a change to the
 * site's currency never asks for a contact form to be published again.
 */
export const withSiteCurrency = (def: FormDefinition, siteCurrency: string): FormDefinition => (usesMoney(def) ? withCurrency(def, siteCurrency) : def);

/** A question's own prices, with where each sits on it (a payment's fixed amount included). */
export function fieldPrices(f: Field): { value: number; path: string }[] {
  const out: { value: number; path: string }[] = [];
  if (f.type === "choice") f.options.forEach((o, i) => o.price !== undefined && out.push({ value: o.price, path: `options[${i}].price` }));
  if (f.type === "checkbox" && f.price !== undefined) out.push({ value: f.price, path: "price" });
  if ((f.type === "quantity" || f.type === "number") && f.unitPrice !== undefined) out.push({ value: f.unitPrice, path: "unitPrice" });
  if (f.type === "payment" && "fixed" in f.amount) out.push({ value: f.amount.fixed, path: "amount.fixed" });
  if (f.type === "payment" && "from" in f.amount && f.amount.deposit && "fixed" in f.amount.deposit) out.push({ value: f.amount.deposit.fixed, path: "amount.deposit.fixed" });
  return out;
}

/** A question whose answer adds to the price: an answer, tick box, number or quantity with a price (a payment's amount isn't one). */
export const isPricedField = (f: Field): boolean => fieldPrices(f).some((p) => !p.path.startsWith("amount."));

export type PaymentField = Extract<Field, { type: "payment" }>;

/** The form's payment question, if it takes one. */
export const paymentField = (def: FormDefinition): PaymentField | undefined => allFields(def).find((f): f is PaymentField => f.type === "payment");

/** The deposit the payment takes on the total, if it takes one (§5.7). */
export function depositOf(def: FormDefinition): Deposit | undefined {
  const a = paymentField(def)?.amount;
  return a && "from" in a ? a.deposit : undefined;
}

/** Whether visitors can enter a discount code: the form has a code box (§5.6). */
export const takesCodes = (def: FormDefinition): boolean => allContent(def).some((c) => c.type === "coupon");

/** The code someone typed, matched without regard to case or spaces round it, unless it has expired. */
export function findCoupon(coupons: readonly Coupon[] | undefined, code: string, now: Date): { coupon: Coupon } | { reason: "unknown" | "expired" } {
  const c = (coupons ?? []).find((x) => x.code.toUpperCase() === code.trim().toUpperCase());
  if (!c) return { reason: "unknown" };
  if (c.expiresAt && Date.parse(c.expiresAt) <= now.getTime()) return { reason: "expired" };
  return { coupon: c };
}

/** An accepted code as the engine takes it off the price. */
export const couponResult = (c: Coupon): CouponResult => ({ code: c.code.toUpperCase(), kind: c.kind, value: c.value, label: `Code ${c.code.toUpperCase()}` });

/** The total a code needs, in the currency's smallest unit, when it has a minimum and the form a price. */
export function couponMinimum(def: FormDefinition, c: Coupon): number | undefined {
  if (c.minSubtotal === undefined || !hasPrice(def)) return undefined;
  return Math.round(c.minSubtotal * 10 ** currencyDecimals(currencyOf(def)));
}

/**
 * Whether the form adds up a price (§5.2): an answer with a price, a payment, a charge, or a
 * calculation added to the price. Tax and a minimum add nothing on their own.
 */
export function hasPrice(def: FormDefinition): boolean {
  return allFields(def).some((f) => f.type === "payment" || isPricedField(f))
    || !!def.charges?.length
    || !!def.variables?.some((v) => v.addToPrice);
}

/**
 * What Stripe needs from a form to send a good receipt (§5.7): the billing email, and a line
 * saying what was bought. The checker, the server, the page and the builder all read these, so
 * they can't disagree about which question is the billing email.
 */
import type { Answers, PriceBreakdown } from "./engine.ts";
import type { Condition, Field, FormDefinition, Group, Step } from "./schema.ts";
import { fillTokens, formatMoney } from "./tokens.ts";
import { placedFields } from "./walk.ts";

type PaymentField = Extract<Field, { type: "payment" }>;
type EmailField = Extract<Field, { type: "email" }>;
interface Placed<F extends Field = Field> { field: F; step: Step; group?: Group }

/** Why an email question can't be the billing email: it could be left empty when payment is taken. */
export type BillingEmailBlock = "optional" | "after_payment" | "can_hide";
export interface BillingEmailOption { field: EmailField; blocked?: BillingEmailBlock }


const conjuncts = (c: Condition | undefined): Condition[] => (!c ? [] : "all" in c ? c.all.flatMap(conjuncts) : [c]);

/**
 * Whether a condition reads only answers. Those read the same anywhere after the question they
 * name. A price or variable is worked out on the answers so far, so the same condition can differ
 * between the email and the payment.
 */
const readsAnswersOnly = (c: Condition): boolean =>
  "all" in c ? c.all.every(readsAnswersOnly) : "any" in c ? c.any.every(readsAnswersOnly) : "not" in c ? readsAnswersOnly(c.not) : "field" in c;

/**
 * Whether the email always shows when the payment (or booking) does. Deliberately simple and on the
 * safe side: everything that could hide the email must also be something that hides it, word for word.
 */
function showsWith(email: Placed, pay: Placed): boolean {
  const hidesEmail = [
    ...(email.step === pay.step ? [] : conjuncts(email.step.visibleWhen)),
    ...(email.group && email.group !== pay.group ? conjuncts(email.group.visibleWhen) : []),
    ...conjuncts(email.field.visibleWhen),
  ];
  const hidesPayment = new Set([pay.step.visibleWhen, pay.group?.visibleWhen, pay.field.visibleWhen].flatMap(conjuncts).map((c) => JSON.stringify(c)));
  return hidesEmail.every((c) => readsAnswersOnly(c) && hidesPayment.has(JSON.stringify(c)));
}

/** Every email question on a form that takes payment, and why any of them can't be the billing email. */
export function billingEmailOptions(def: FormDefinition): BillingEmailOption[] {
  const all = placedFields(def);
  const at = all.findIndex((p) => p.field.type === "payment");
  if (at < 0) return [];
  const pay = all[at]!;
  return all.flatMap((p, i) => {
    if (p.field.type !== "email") return [];
    const blocked: BillingEmailBlock | undefined = i > at ? "after_payment" : p.field.required !== true ? "optional" : !showsWith(p, pay) ? "can_hide" : undefined;
    return [{ field: p.field as EmailField, ...(blocked ? { blocked } : {}) }];
  });
}

/**
 * Whether a booking always has the email the calendar books it under (Cal.com and Calendly take no
 * booking without one): `none` when the form never asks for it, `sometimes` when a visitor could
 * pick a time and leave it out. Where it's asked doesn't matter: the time is booked at Send.
 */
export function bookingEmailGap(def: FormDefinition): "none" | "sometimes" | null {
  const all = placedFields(def);
  const booking = all.find((p) => p.field.type === "booking");
  const emails = all.filter((p) => p.field.type === "email");
  if (!booking) return null;
  if (!emails.length) return "none";
  return emails.some((p) => p.field.required === true && showsWith(p, booking)) ? null : "sometimes";
}

/** The billing email question: the one chosen, or the first that can be. None if the choice can't be used. */
export function billingEmailField(def: FormDefinition): EmailField | undefined {
  const pay = placedFields(def).find((p) => p.field.type === "payment")?.field as PaymentField | undefined;
  const usable = billingEmailOptions(def).filter((o) => !o.blocked);
  return (pay?.receiptEmailField ? usable.find((o) => o.field.key === pay.receiptEmailField) : usable[0])?.field;
}

/** The visitor's billing email, from their answers. */
export function billingEmail(def: FormDefinition, answers: Answers): string | undefined {
  const key = billingEmailField(def)?.key;
  const v = key ? answers[key] : undefined;
  return typeof v === "string" && v !== "" ? v : undefined;
}

/** Stripe's limit on a payment's description. */
const DESCRIPTION_MAX = 1000;
/** Room for the title, so a long one can never crowd out what was bought. */
const TITLE_MAX = 200;

function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = s[max] === " " ? max : cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut.replace(/[\uD800-\uDBFF]$/, "")).trimEnd();
}

/**
 * What the receipt says was bought: "Pottery workshop: Adult seat × 2 $120.00, Discount -$10.00,
 * Deposit paid $55.00". Only the owner's words and prices. Tokens are never filled in, so nothing
 * a visitor typed can reach it; a coupon reads "Discount", because codes are kept private (§9.5).
 * A long list ends "and 3 more" between items, and what was charged always stays.
 */
export function receiptDescription(def: FormDefinition, formName: string, pricing: PriceBreakdown | undefined, charged: number): string {
  const pay = placedFields(def).find((p) => p.field.type === "payment")?.field as PaymentField | undefined;
  const words = (s: string | undefined) => (s ? fillTokens(s, {}).replace(/\s+/g, " ").trim() : "");
  const title = clip(words(pay?.description) || words(formName), TITLE_MAX);
  if (!pricing) return title;

  const money = (minor: number) => formatMoney(minor, pricing.currency, def.locale);
  const item = (label: string, minor: number) => [words(label), money(minor)].filter(Boolean).join(" ");
  const items = pricing.lines.map((l) => item(pricing.coupon && l.id === "coupon" ? "Discount" : l.label, l.amount));
  if (pricing.tax && def.tax) items.push(item(def.tax.label, pricing.tax));

  const isDeposit = !!pay && "from" in pay.amount && !!pay.amount.deposit && charged < pricing.total;
  const paid = isDeposit ? [`Deposit paid ${money(charged)}`] : items.length && charged !== pricing.total ? [`Paid ${money(charged)}`] : [];

  for (let shown = items.length; shown >= 0; shown--) {
    const left = items.length - shown;
    const parts = [...items.slice(0, shown), ...(left ? [`and ${left} more`] : []), ...paid];
    const text = parts.length ? `${title}: ${parts.join(", ")}` : title;
    if (text.length <= DESCRIPTION_MAX) return text;
  }
  return title;
}

/**
 * Validation and status copy (§4.7). The engine returns message keys with parameters; this turns
 * them into words. Precedence: the field's own `messages`, then the form's, then these defaults.
 * Shared by every renderer and the server's hosted pages, so a visitor reads the same sentence
 * whether the browser or the server caught the problem.
 */
import type { FieldError, MessageKey } from "./engine.ts";
import type { Field, FormDefinition } from "./schema.ts";
import { fillTokens } from "./tokens.ts";

/** English defaults. `{min}`, `{max}` and `{label}` are filled in; dates are formatted for the form's locale. */
export const defaultMessages: Record<MessageKey, string> = {
  required: "This is required.",
  invalid_email: "Enter a valid email address.",
  invalid_phone: "Enter a valid phone number.",
  invalid_url: "Enter a valid web address.",
  invalid_number: "Enter a number.",
  invalid_date: "Enter a valid date.",
  pattern: "This isn't in the right format.",
  too_short: "Use at least {min} characters.",
  too_long: "Use {max} characters or fewer.",
  too_small: "Enter {min} or more.",
  too_large: "Enter {max} or less.",
  too_few: "Choose at least {min}.",
  too_many: "Choose up to {max}.",
  file_type: "This type of file isn't accepted.",
  file_too_large: "Files can be up to {max} MB.",
  too_many_files: "Add up to {max} files.",
  date_too_early: "Choose {min} or later.",
  date_too_late: "Choose {max} or earlier.",
  date_unavailable: "This date isn't available.",
  slot_taken: "That time was just taken. Pick another.",
  payment_failed: "The payment didn't go through. Try again, or use another card.",
  payment_required: "Complete the payment to continue.",
  disposable_email: "Use a permanent email address.",
  blocked_email: "This email address can't be used.",
  closed: "This form is closed.",
  paused: "This form is paused for now.",
  rate_limited: "Too many attempts. Try again in a minute.",
  network: "You seem to be offline. Check your connection and try again.",
  server: "Something went wrong on our side. Try again.",
  price_changed: "The price has changed. Check the new total, then try again.",
};

/** What's wrong with a number that is one: the engine says which rule it broke in the error's `rule` (§7.5). */
const NUMBER_RULES: Record<string, string> = {
  whole: "Enter a whole number.",
  step: "Enter a number in steps of {step}, such as {low} or {high}.",
  point: "Use a point for decimals, such as 1.5.",
};

/**
 * What a visitor reads when a booking can't go ahead, the same from the server and every renderer:
 * `unavailable`, the form has no calendar it can book in (or it isn't answering); `notBooked`, the
 * time was picked on a page whose address isn't on the site's list, so the submission was kept in
 * Spam and nothing was booked.
 */
export const bookingMessages = {
  unavailable: "Booking isn't available right now. Try again later.",
  notBooked: "Your time couldn't be booked from this page. Get in touch with the business to book it.",
} as const;

/** Why a discount code was turned down, the same in the form and on the hosted page; `minimum` is the total it needs, as money. */
export const couponRefusal = (reason?: unknown, minimum?: string): string =>
  reason === "expired" ? "That code has expired."
    : reason === "used_up" ? "That code has been used up."
    : reason === "min_subtotal" && minimum ? `That code needs a total of ${minimum} or more.`
    : reason === "min_subtotal" ? "That code needs a higher total."
    : "That code isn't valid.";

const DATE_PARAM_KEYS = new Set<MessageKey>(["date_too_early", "date_too_late"]);

/** "2027-03-01" as "1 Mar 2027" in the form's locale. Anything else is returned as it is. */
export function formatDay(day: string, locale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  try {
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
  } catch {
    return day;
  }
}

/**
 * The words for one error. A check's error carries its own message, which the caller passes as
 * `checkMessage`. `tokens` fills what a label or a check's message says about the answers so far
 * ("You added {kids} kids"); without them, each shows its fallback (§8).
 */
export function messageText(def: Pick<FormDefinition, "locale" | "messages">, field: Pick<Field, "label" | "messages"> | undefined, err: FieldError, checkMessage?: string, tokens: Record<string, string> = {}): string {
  if (err.key === "check") return checkMessage === undefined ? defaultMessages.server : fillTokens(checkMessage, tokens);
  const rule = err.key === "invalid_number" ? NUMBER_RULES[String(err.params?.rule)] : undefined;
  const template = field?.messages?.[err.key] ?? def.messages?.[err.key] ?? rule ?? defaultMessages[err.key];
  const params: Record<string, string> = { label: fillTokens(field?.label ?? "", tokens) };
  for (const [k, v] of Object.entries(err.params ?? {})) {
    params[k] = DATE_PARAM_KEYS.has(err.key) && typeof v === "string" ? formatDay(v, def.locale) : String(v);
  }
  return template.replace(/\{(min|max|label|step|low|high)\}/g, (all, name: string) => params[name] ?? all);
}

/**
 * The messages one question can show with the settings it has, in the order a visitor would meet
 * them: what its Messages are in the builder. Those about the form as a whole (closed, offline) are
 * the form's own. What the engine answers with decides (messages.test.ts holds the two together).
 */
export function messageKeysFor(f: Field): MessageKey[] {
  const required: MessageKey[] = f.required || f.requiredWhen ? ["required"] : [];
  switch (f.type) {
    case "text": return [...required, ...(f.pattern ? ["pattern" as const] : []), ...(f.minLength ? ["too_short" as const] : []), "too_long"];
    case "textarea": return [...required, ...(f.minLength ? ["too_short" as const] : []), "too_long"];
    case "email": return [...required, "invalid_email", "disposable_email", "blocked_email"];
    case "phone": return [...required, "invalid_phone"];
    case "url": return [...required, "invalid_url"];
    case "number": return [...required, "invalid_number", ...(f.min !== undefined ? ["too_small" as const] : []), ...(f.max !== undefined ? ["too_large" as const] : [])];
    case "quantity": return ["invalid_number", "too_small", "too_large"];   // left alone it counts its fewest, so it's never empty
    case "choice": return [...required, ...(f.multiple && f.minSelected ? ["too_few" as const] : []), ...(f.multiple && f.maxSelected !== undefined ? ["too_many" as const] : []), ...(f.other ? ["too_long" as const] : [])];
    case "date": return [...required, "invalid_date", ...(f.min !== undefined ? ["date_too_early" as const] : []), ...(f.max !== undefined ? ["date_too_late" as const] : []), ...(f.disabledWeekdays?.length || f.blockedDates?.length ? ["date_unavailable" as const] : [])];
    case "time": return [...required, "invalid_date", ...(f.min !== undefined ? ["date_too_early" as const] : []), ...(f.max !== undefined ? ["date_too_late" as const] : []), ...(f.stepMinutes !== undefined ? ["date_unavailable" as const] : [])];
    case "file": return [...required, "file_type", "file_too_large", "too_many_files"];
    case "booking": return [...required, "slot_taken"];
    case "payment": return ["payment_required", "payment_failed"];   // asked for exactly when there's something to pay
    case "checkbox": case "consent": case "rating": return required;
    case "hidden": return [];   // never asked, so never wrong
  }
}

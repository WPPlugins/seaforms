/**
 * The form's analytics events (schema §11.9), sent from one place: `emit`. Every listener hears the
 * same event: the page (a DOM `CustomEvent` on the form), Google Tag Manager (the `dataLayer`) and
 * Plausible (the page's own `window.plausible`). A new analytics tool is one more listener here,
 * never another set of calls in the form.
 *
 * Nothing a visitor typed or chose ever reaches a listener: only ids, step numbers, the form's name
 * and titles the owner wrote, and money the server confirmed.
 */
import { currencyDecimals } from "@seaforms/core";

export type EventName = "seaforms:view" | "seaforms:start" | "seaforms:step" | "seaforms:error" | "seaforms:payment" | "seaforms:submit";

/** An amount in the currency's main unit (dollars, not cents), as analytics tools take it. */
export interface Money { amount: number; currency: string }

/** What the form knows about an event beyond its public detail, for the listeners that need it. Never answers. */
export interface EventFacts {
  formId: string;
  /** The form's name as the owner wrote it, from its published revision; none on one published before names were. */
  formName?: string;
  /** A demo (the builder's, the marketing site's): the page hears it, but nothing is counted in its analytics. */
  demo?: boolean;
  /** `seaforms:step`: the step's place in the form (1 is the first) and its title as the owner wrote it. */
  step?: { number: number; title?: string };
  /** `seaforms:submit`: the price shown on a priced form, the lead's value for GA4. */
  value?: Money;
  /** `seaforms:submit`: what Stripe confirmed the visitor paid, live payments only. */
  paid?: Money;
  /**
   * What this mount of the form has already counted (Plausible's started, steps, sent). One set a
   * mount, so a form drawn again after a client-side navigation counts again, as Plausible counts the
   * new page view. Without one, counting is per `<form>` element.
   */
  counted?: Set<string>;
}

export interface FormEvent { name: EventName; detail: Record<string, unknown>; facts: EventFacts }

type Listener = (form: HTMLFormElement, e: FormEvent) => void;

/** Minor units (cents) as the currency's main unit. */
export function mainUnits(minor: number, currency: string): Money {
  return { amount: minor / 10 ** currencyDecimals(currency), currency: currency.toUpperCase() };
}

// ── The page ───────────────────────────────────────────────────────────────────
const domEvent: Listener = (form, { name, detail }) => {
  form.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
};

// ── Google Tag Manager ─────────────────────────────────────────────────────────
const tagManager: Listener = (_form, { name, detail, facts }) => {
  const w = window as unknown as { dataLayer?: unknown[] };
  w.dataLayer = w.dataLayer ?? [];
  w.dataLayer.push({ event: name.replace(":", "_"), seaforms: detail });   // GA4 names can't contain ":"
  // GA4's own lead event, with the price shown when it's priced. A demo is no lead.
  if (name === "seaforms:submit" && !facts.demo) {
    w.dataLayer.push({ event: "generate_lead", ...(facts.value ? { value: facts.value.amount, currency: facts.value.currency } : {}) });
  }
};

// ── Plausible ──────────────────────────────────────────────────────────────────
/** The custom events a site adds as goals in Plausible. Stable: changing one breaks their goals. */
export const PLAUSIBLE_EVENTS = { started: "Form started", step: "Form step", sent: "Form sent" } as const;

type PlausibleOptions = { props: Record<string, string>; revenue?: Money };
type PlausibleFn = (name: string, options: PlausibleOptions) => void;

/** Counted per `<form>` element, for an event sent without its mount's own set. Never by id: ids repeat across pages. */
const byElement = new WeakMap<HTMLFormElement, Set<string>>();
/** Events from before the page's Plausible was there (its script loads after ours), sent once it is. */
const waiting: [string, PlausibleOptions][] = [];
const WAITING_MAX = 20;
let listening = false;

const pagePlausible = (): PlausibleFn | null => {
  const p = (window as unknown as { plausible?: unknown }).plausible;
  return typeof p === "function" ? (p as PlausibleFn) : null;
};

function sendWaiting(): void {
  const p = pagePlausible();
  if (!p) return;
  for (const [name, options] of waiting.splice(0)) p(name, options);
}

function toPlausible(name: string, options: PlausibleOptions): void {
  // Both of Plausible's snippets define `window.plausible` at once (its queue) before the script
  // arrives, so it's usually there. If not yet, hold the event and send it as the page finishes
  // loading, or with the next event. A page without Plausible keeps a few events and sends nothing.
  if (!pagePlausible()) {
    if (waiting.length < WAITING_MAX) waiting.push([name, options]);
    if (!listening && document.readyState !== "complete") {
      listening = true;
      window.addEventListener("load", () => { listening = false; sendWaiting(); }, { once: true });
    }
    return;
  }
  sendWaiting();
  pagePlausible()!(name, options);
}

/**
 * Started, then each step reached going forward (the first step is the start), then sent: each once
 * per mount of the form, so going back and forward counts a step once and a funnel adds up, and a
 * form drawn again on another page (a client-side navigation) counts afresh.
 */
const plausible: Listener = (form, { name, detail, facts }) => {
  if (facts.demo) return;
  const once = (key: string) => {
    let seen = facts.counted ?? byElement.get(form);
    if (!seen) byElement.set(form, (seen = new Set<string>()));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  // Every Plausible event names the form: its id, which never changes, and its name, as it was last published.
  const props: Record<string, string> = { form_id: facts.formId, ...(facts.formName ? { form: facts.formName } : {}) };
  // A visitor can press Continue before typing anything: reaching a step, or sending, is starting too.
  if (["seaforms:start", "seaforms:step", "seaforms:submit"].includes(name) && once("start")) toPlausible(PLAUSIBLE_EVENTS.started, { props });
  if (name === "seaforms:step" && facts.step && detail.direction === "forward" && once(`step:${facts.step.number}`)) {
    toPlausible(PLAUSIBLE_EVENTS.step, { props: { ...props, step: String(facts.step.number), ...(facts.step.title ? { step_name: facts.step.title } : {}) } });
  } else if (name === "seaforms:submit" && once("sent")) {
    toPlausible(PLAUSIBLE_EVENTS.sent, { props, ...(facts.paid ? { revenue: facts.paid } : {}) });
  }
};

const LISTENERS: Listener[] = [domEvent, tagManager, plausible];

/** Fire an analytics event to every listener. One that throws (a broken tag on the page) never stops the form or the others. */
export function emit(form: HTMLFormElement, name: EventName, detail: Record<string, unknown>, facts: EventFacts): void {
  const e: FormEvent = { name, detail, facts };
  for (const listen of LISTENERS) {
    try { listen(form, e); } catch { /* the page's own script failed: the form carries on */ }
  }
}

/** For tests: forget the events held for a Plausible that hasn't arrived. */
export function resetAnalytics(): void {
  waiting.length = 0;
  listening = false;
}

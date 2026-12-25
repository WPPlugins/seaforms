/**
 * "Newsletter sign-up only when they tick the box" (schema §9.4), defined once for the builder, the
 * AI tools, the checker and delivery. A tick box is a choice to hear from you only if the person
 * can really leave it empty and it asks nothing else: a box that must be ticked, starts ticked, can
 * be ticked for them by a link, adds to the price, or is about terms or privacy never counts.
 *
 * One mechanism for every kind: the integration's `when` is its opt-in. A newsletter adds only the
 * people it lets in. One that keeps everyone who sends the form (`KEEPS_PROFILES`: the CRMs, and
 * profile newsletters such as Klaviyo) takes everyone, and its `when` decides only who's marked
 * subscribed: with none, nobody is. That's decided once, when they send the form (`subscribes`), and kept on the
 * submission, so a delivery sent later never subscribes anyone because the opt-in changed meanwhile.
 */
import { appName } from "./apps.ts";
import { NEWSLETTER_PROVIDERS } from "./plans.ts";
import type { Issue } from "./check.ts";
import type { Condition, Field, FormDefinition, LiveConfig } from "./schema.ts";
import { allFields, fieldsByKey } from "./walk.ts";

type Steps = Pick<FormDefinition, "steps">;

/** The question's words, with keys split into words (`acceptTerms`, `privacy_ok`). */
const wordsOf = (f: Field, links: boolean) => {
  const raw = [f.key, f.label, f.type === "consent" ? f.body : ""].join(" ");
  return (links ? raw : raw.replace(/\]\([^)]*\)/g, "]")).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_/-]+/g, " ");
};
// Read with a link's address too: "I agree to [these](https://x.example/privacy)".
const ABOUT_TERMS = /\b(privacy|terms|t&cs?|conditions|polic(y|ies)|gdpr|ccpa|waiver|liability|disclaimer|cookies?|data (protection|processing))\b/i;
// What a box offering news says. Not plain "email" or "mail" ("Email me a copy" isn't a sign-up).
const ABOUT_NEWS = /\b(news|newsletters?|updates|keep me (posted|informed|updated)|stay in touch|tips|specials|offers|promotions?|subscribe|subscription|journal|mailing list|marketing|hear (from|about)|(future|upcoming|new|next) (events?|workshops?|classes|courses|dates))\b/i;

/** Why this question can't be someone's choice to join a newsletter, or null if it can. */
export function whyNotOptIn(f: Field): string | null {
  if (f.type !== "checkbox" && f.type !== "consent") return "it isn't a tick box";
  if (f.required || f.requiredWhen) return "it has to be ticked to send the form";
  if (f.type === "checkbox" && f.default === true) return "it starts ticked";
  if (f.prefill) return "a link can tick it for them";
  if ((f as { readOnly?: boolean }).readOnly) return "visitors can't change it";
  if (f.type === "checkbox" && f.price !== undefined) return "it adds to the price";
  if (ABOUT_TERMS.test(wordsOf(f, true))) return "it's about your terms or privacy";
  return null;
}

/** Every question someone could tick to join: what "Who's added" offers. */
export const optInQuestions = (def: Steps): Field[] => allFields(def).filter((f) => whyNotOptIn(f) === null);

/** The one that's clearly about hearing from you, if the form has one. */
export const newsletterOptIn = (def: Steps, usable: (f: Field) => boolean = () => true): Field | undefined =>
  optInQuestions(def).find((f) => usable(f) && ABOUT_NEWS.test(wordsOf(f, false)));

/**
 * A condition that lets someone in for ticking a box that isn't a real choice, with why, or null.
 * Reading it as ticked: `eq true`, `neq false`, or the opposite under a `not`. `answered` (or
 * `empty`) on a box is never a tick: an unticked box is answered too (it's `false`), so it would let
 * in everyone who sends the form.
 */
export function falseOptIn(when: Condition | undefined, def: Steps): { field: Field; why: string } | null {
  if (!when) return null;
  const byKey = fieldsByKey(def);
  const visit = (c: Condition, ticked: boolean): { field: Field; why: string } | null => {
    if ("all" in c) { for (const x of c.all) { const hit = visit(x, ticked); if (hit) return hit; } return null; }
    if ("any" in c) { for (const x of c.any) { const hit = visit(x, ticked); if (hit) return hit; } return null; }
    if ("not" in c) return visit(c.not, !ticked);
    if (!("field" in c)) return null;
    const f = byKey.get(c.field);
    if (!f || (f.type !== "checkbox" && f.type !== "consent")) return null;
    if (c.op === "answered" || c.op === "empty") return { field: f, why: "a rule that it's answered holds whether it's ticked or not" };
    const value = (c as { value?: unknown }).value;
    const positive = (c.op === "eq" && value === true) || (c.op === "neq" && value === false);
    const negative = (c.op === "eq" && value === false) || (c.op === "neq" && value === true);
    if (!(ticked ? positive : negative)) return null;
    const why = whyNotOptIn(f);
    return why ? { field: f, why } : null;
  };
  return visit(when, true);
}

/**
 * Integrations that keep everyone who sends the form (a CRM's person, a profile newsletter's profile)
 * and use their `when` only for who's subscribed. A provider of that kind adds itself here.
 */
export const KEEPS_PROFILES: ReadonlySet<string> = new Set(["hubspot", "pipedrive", "klaviyo"]);

/**
 * What a tick subscribes them to through one that keeps everyone, by the option naming it: HubSpot's
 * subscription type, Klaviyo's list (Pipedrive has one marketing status, so none). Kept on the
 * submission as they send the form (the server's outbox.ts `subscribesAtSubmit`), so a delivery sent
 * later never subscribes them to one chosen since.
 */
const SUBSCRIBES_TO: Readonly<Record<string, string>> = { hubspot: "subscription", klaviyo: "list" };
export function subscriptionOf(g: { provider: string; options?: Record<string, unknown> }): string | undefined {
  const key = SUBSCRIBES_TO[g.provider];
  const v = key ? g.options?.[key] : undefined;
  return typeof v === "string" && v.trim() && v.length <= 200 ? v : undefined;
}

/** Integrations whose `when` is someone's opt-in to hearing from you: the newsletters and those above. */
const OPTS_IN = (provider: string) => NEWSLETTER_PROVIDERS.has(provider) || KEEPS_PROFILES.has(provider);

/** Whether an opt-in's choice may be acted on at all: never on the strength of a box that isn't a choice. */
export const honoursOptIn = (g: { provider: string; when?: Condition }, def: Steps): boolean =>
  !OPTS_IN(g.provider) || !falseOptIn(g.when, def);

/**
 * The box `when` is, if it's exactly someone's tick on one box that's really their choice (`eq true`
 * or `neq false` on it, never `answered`, which an unticked box is too) and nothing else; else null. What an integration that keeps
 * everyone subscribes by: any other rule (a budget, an untick, several rules) is nobody's own opt-in.
 */
export function optInTick(when: Condition | undefined, def: Steps): Field | null {
  if (!when || !("field" in when)) return null;
  const f = fieldsByKey(def).get(when.field);
  if (!f || whyNotOptIn(f) !== null) return null;
  const value = (when as { value?: unknown }).value;
  return (when.op === "eq" && value === true) || (when.op === "neq" && value === false) ? f : null;
}

/**
 * A newsletter's `when` in the two parts people set: the box they tick, and any other rule that has
 * to hold too. A tick among several rules joined any other way is part of the rule, not a choice of box.
 */
export function optInParts(when: Condition | undefined, def: Steps): { tick?: Field; rest?: Condition } {
  if (!when) return {};
  const only = optInTick(when, def);
  if (only) return { tick: only };
  if ("all" in when) {
    const ticks = when.all.filter((c) => optInTick(c, def));
    const rest = when.all.filter((c) => c !== ticks[0]);
    if (ticks.length === 1 && rest.length) return { tick: optInTick(ticks[0], def)!, rest: rest.length === 1 ? rest[0]! : { all: rest } };
  }
  return { rest: when };
}
/** Those two parts as the one `when` that's saved: both have to hold. */
export function optInWhen(tick: string | undefined, rest: Condition | undefined): Condition | undefined {
  if (!tick) return rest;
  const box: Condition = { field: tick, op: "eq", value: true };
  return !rest ? box : { all: [box, ...("all" in rest ? rest.all : [rest])] };
}

/**
 * Whether this person is subscribed through `g`, as they send the form (`holds`: whether a condition
 * holds for their answers): only by their own tick on a box that's really their choice, its `when`
 * being exactly that tick (`optInTick`). Any other `when` subscribes nobody, and so does none: one
 * that keeps everyone (a CRM, or a profile newsletter such as Klaviyo) gets everyone's details from
 * the form, so the form itself is never anyone's yes to marketing.
 */
export function subscribes(g: { provider: string; when?: Condition }, def: Steps, holds: (c: Condition) => boolean): boolean {
  if (!KEEPS_PROFILES.has(g.provider) || !g.when) return false;
  return optInTick(g.when, def) !== null && holds(g.when);
}

/** What the checker says about an opt-in resting on such a box: nobody is added, or subscribed, through it. */
export function optInIssues(live: Pick<LiveConfig, "integrations">, def: Steps): Issue[] {
  const out: Issue[] = [];
  live.integrations?.forEach((g, i) => {
    if (!OPTS_IN(g.provider)) return;
    const bad = falseOptIn(g.when, def);
    if (bad) out.push({ code: "live_reference", severity: "warning", path: `integrations[${i}].when`, message: `"${bad.field.label}" can't be the ${NEWSLETTER_PROVIDERS.has(g.provider) ? "newsletter's" : `${appName(g.provider)}`} opt-in: ${bad.why}. Nobody is ${KEEPS_PROFILES.has(g.provider) ? "subscribed" : "added"} until you choose a question that only asks about hearing from you.` });
    // One that keeps everyone subscribes only on a tick: a rule of any other kind marks nobody.
    else if (KEEPS_PROFILES.has(g.provider) && g.when && !optInTick(g.when, def)) out.push({ code: "live_reference", severity: "warning", path: `integrations[${i}].when`, message: `${appName(g.provider)} marks people subscribed only when they tick a box about hearing from you, so this rule marks nobody. Choose that box instead.` });
  });
  return out;
}

/**
 * A newsletter on a form (schema §9.4), defined once for the builder, the AI tools, the checker and
 * delivery: Mailchimp, Kit and Klaviyo.
 *
 * - Who's added is the newsletter's opt-in (opt-in.ts): its `when`, the form's question about hearing
 *   from you, or everyone when the form has none.
 * - Klaviyo keeps a profile of everyone who sends the form (it's one of opt-in.ts' `KEEPS_PROFILES`):
 *   their email, name, phone and the answers the form keeps on it as properties. Its opt-in decides
 *   only who's subscribed to the list (`subscribes`, decided as they send it): someone who didn't
 *   tick the box gets a profile and no subscription.
 * - A mapping's `target` is `email`, `first_name` or `last_name`, and for Klaviyo also `phone_number`
 *   or `property:<name>`, a custom property named for the question (its heading, destinations.ts).
 */
import { questionHeaders } from "./destinations.ts";
import { KEEPS_PROFILES, newsletterOptIn, optInQuestions } from "./opt-in.ts";
import { personNameFields, personNameMapping } from "./person-name.ts";
import type { Field, FormDefinition, LiveConfig } from "./schema.ts";
import { allFields } from "./walk.ts";

type Integration = NonNullable<LiveConfig["integrations"]>[number];

/** A custom property's mapping target, and the property a target names (or null for one of the profile's own fields). */
export const PROPERTY_TARGET = "property:";
export const propertyTarget = (name: string) => `${PROPERTY_TARGET}${name}`;
export const propertyOf = (target: string): string | null => (target.startsWith(PROPERTY_TARGET) ? target.slice(PROPERTY_TARGET.length) || null : null);

/** The most custom properties one form sends, and the longest name one has. */
export const MAX_PROPERTIES = 50;
export const PROPERTY_NAME_MAX = 100;
/** A name starting `$` is one of Klaviyo's own (`$email`, `$consent`…), never a form's. */
const OWN_NAME = /^\$/;
/** A question's heading as a property's name: never one of Klaviyo's own, at most PROPERTY_NAME_MAX long, and with no space at either end. */
const nameFor = (header: string, max = PROPERTY_NAME_MAX) => header.replace(/^[\s$]+/, "").slice(0, max).trimEnd();

/**
 * The questions a profile can keep as properties: everything asked except what's taken (their email,
 * name and phone), the opt-in questions, whose answer is the subscription itself, and consent to terms,
 * which Seaforms keeps with its wording. Payments stay in Seaforms.
 */
export function propertyQuestions(def: Pick<FormDefinition, "steps">, taken: ReadonlySet<string> = new Set()): { key: string; header: string; name: string; field: Field }[] {
  const optIns = new Set(optInQuestions(def).map((f) => f.key));
  // Each its own property: a name cut short to the limit that's already used gets the question's key.
  const used = new Set<string>();
  return questionHeaders(def).filter((q) => !taken.has(q.key) && !optIns.has(q.key) && q.field.type !== "consent" && q.field.type !== "payment").map((q) => {
    let name = nameFor(q.header) || q.key.slice(0, PROPERTY_NAME_MAX);
    if (used.has(name)) name = `${nameFor(q.header, PROPERTY_NAME_MAX - q.key.length - 3)} (${q.key})`.trimStart();
    used.add(name);
    return { ...q, name };
  });
}

/**
 * A profile newsletter's mapping from what the form asks: the email, the person's name (the name
 * rule, person-name.ts), the first phone question, and every other answer as a property named for
 * its question. `usable`: what the server can check against (published questions).
 */
export function profileMapping(def: Pick<FormDefinition, "steps">, provider: string, usable: (f: Field) => boolean = () => true): { target: string; source: { field: string } }[] {
  const all = allFields(def).filter(usable);
  const email = all.find((f) => f.type === "email");
  const phone = all.find((f) => f.type === "phone");
  const { first, last } = personNameFields(def, usable);
  const taken = new Set([email?.key, phone?.key, first?.key, last?.key].filter((k): k is string => !!k));
  return [
    ...(email ? [{ target: "email", source: { field: email.key } }] : []),
    ...personNameMapping(def, provider, usable),
    ...(phone ? [{ target: "phone_number", source: { field: phone.key } }] : []),
    ...propertyQuestions(def, taken).filter((q) => usable(q.field)).slice(0, MAX_PROPERTIES)
      .map((q) => ({ target: propertyTarget(q.name), source: { field: q.key } })),
  ];
}

/**
 * A newsletter switched on for a form, from what it asks: email, name (and for Klaviyo, phone and the
 * rest as properties), and its question about hearing from you as the opt-in (never a required,
 * terms or privacy box). `picks`: Mailchimp's audience or Klaviyo's list (`list`), Kit's form and tag.
 * `usable`: what the server can check against, as a question only in the draft can't be the opt-in yet.
 */
export function newsletterIntegration(c: { id: string; provider: string }, def: Pick<FormDefinition, "steps">, picks: { list?: string | undefined; form?: string | undefined; tag?: string | undefined }, usable: (f: Field) => boolean = () => true): Integration {
  const email = allFields(def).find((f) => f.type === "email");
  const consent = newsletterOptIn(def, usable);
  return {
    id: `${c.provider}_${c.id.slice(-8).toLowerCase()}`, provider: c.provider, connectionId: c.id, action: "subscribe",
    ...(consent ? { when: { field: consent.key, op: "eq" as const, value: true } } : {}),
    mapping: KEEPS_PROFILES.has(c.provider) ? profileMapping(def, c.provider, usable) : [...(email ? [{ target: "email", source: { field: email.key } }] : []), ...personNameMapping(def, c.provider, usable)],
    options: c.provider === "mailchimp" ? { ...(picks.list ? { list: picks.list } : {}), doubleOptIn: true }
      : c.provider === "klaviyo" ? { ...(picks.list ? { list: picks.list } : {}) }
      : { ...(picks.form ? { form: picks.form } : {}), ...(picks.tag ? { tag: picks.tag } : {}) },
  };
}

/** Newsletters that can tag people by what they picked. Klaviyo keeps the answers themselves, as properties. */
export const TAGS_BY_ANSWER: ReadonlySet<string> = new Set(["mailchimp", "kit"]);
/** The longest name a tag is given. */
const TAG_MAX = 100;
/** The questions people can be tagged by: the ones with answers to pick. */
export const tagQuestions = (def: Pick<FormDefinition, "steps">): Field[] => allFields(def).filter((f) => f.type === "choice");

/**
 * The tags someone's own answers give them (`options.tagsFrom`): the words of each answer they picked on
 * that question. Only answers the owner wrote: what's typed for "Something else" is never a tag.
 */
export function answerTags(def: Pick<FormDefinition, "steps">, tagsFrom: unknown, answers: Record<string, unknown>): string[] {
  const f = tagQuestions(def).find((q) => q.key === tagsFrom);
  if (f?.type !== "choice") return [];
  const picked = new Set([answers[f.key]].flat());
  return f.options.filter((o) => picked.has(o.value)).map((o) => o.label.trim().slice(0, TAG_MAX).trim()).filter(Boolean);
}

/** Tags with each name once, however it's written: both tools take "News" and "news" as one tag. */
export const eachTagOnce = (tags: string[]): string[] => [...new Map(tags.map((t) => t.trim()).filter(Boolean).reverse().map((t) => [t.toLowerCase(), t])).values()].reverse();

/**
 * What's wrong with a profile newsletter's integration as it's saved, or null (the server's live
 * check, for the builder, the API and the AI tools alike): a list to subscribe them to, at most
 * MAX_PROPERTIES properties, each named in at most PROPERTY_NAME_MAX characters, none starting `$`
 * (Klaviyo's own, such as `$consent`, even after a space) or with a space at either end (one Klaviyo
 * might keep as another name, or read as its own once trimmed), and each its own name, as two answers under one name would
 * overwrite each other on the profile.
 */
export function profileProblem(g: Pick<Integration, "provider" | "mapping" | "options">): { path: string; message: string } | null {
  if (g.provider !== "klaviyo") return null;
  if (typeof g.options.list !== "string" || !g.options.list) return { path: "options.list", message: "Choose the Klaviyo list people are subscribed to (options.list) in the form's Integrations tab." };
  const named = g.mapping.map((m) => propertyOf(m.target)).filter((n): n is string => !!n);
  if (named.length > MAX_PROPERTIES) return { path: "mapping", message: `A form keeps at most ${MAX_PROPERTIES} answers on a Klaviyo profile.` };
  const long = named.find((n) => n.length > PROPERTY_NAME_MAX);
  if (long) return { path: "mapping", message: `The property name "${long.slice(0, 40)}…" is longer than ${PROPERTY_NAME_MAX} characters. Give it a shorter one.` };
  const own = named.find((n) => OWN_NAME.test(n.trim()));
  if (own) return { path: "mapping", message: `"${own.trim()}" starts with $, which Klaviyo keeps for its own properties. Give it a name without one.` };
  const spaced = named.find((n) => n !== n.trim());
  if (spaced) return { path: "mapping", message: `The property name "${spaced.trim().slice(0, 40)}" starts or ends with a space. Give it a name without one.` };
  const twice = named.find((n, j) => named.indexOf(n) !== j);
  if (twice) return { path: "mapping", message: `Two answers are kept as the property "${twice}". Give each its own name.` };
  return null;
}

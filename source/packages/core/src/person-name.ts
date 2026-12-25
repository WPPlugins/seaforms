/**
 * Which question holds the person's own name, for a newsletter's first and last name (schema §9.4),
 * defined once for the builder and the AI tools. Only a question that's clearly about the person
 * filling it in: never a company, business, pet, product, event, or someone else's name. When it
 * isn't clear, no name is sent: a list greeting "Hi Halden Studio" is worse than a plain "Hi".
 */
import { allFields } from "./walk.ts";
import type { Field, FormDefinition } from "./schema.ts";

type Kind = "full" | "first" | "last";

/** Whose name it is, if not theirs, whatever else the question says. Read in its key and its label. */
const SOMEONE_ELSE = /\b(compan(y|ies)|business(es)?|organi[sz]ations?|org|brand|employer|trading|site|website|domain|shop|store|venue|event|product|project|pets?|dog|cat|horse|team|school|club|group|charity|church|partner|spouse|husband|wife|fianc[eé]e?|child(ren)?|kids?|baby|son|daughter|parent|guardian|mother|father|friend|guest|attendee|recipient|referr(er|al)|emergency|manager|doctor|card|cardholder|bank|account|file|user|username|nickname|street|city|town|suburb|couple|names)\b/i;

const LABELS: Record<string, Kind> = Object.fromEntries(([
  ["full", ["name", "your name", "full name", "your full name", "whats your name", "what is your name", "contact name", "first and last name", "name and surname"]],
  ["first", ["first name", "your first name", "firstname", "given name", "forename"]],
  ["last", ["last name", "your last name", "lastname", "surname", "your surname", "family name"]],
] as const).flatMap(([kind, labels]) => labels.map((l) => [l, kind])));

const AUTOCOMPLETE: Record<string, Kind> = { name: "full", "given-name": "first", "family-name": "last" };

const words = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
const plainLabel = (s: string) => s.toLowerCase().replace(/[’'?.:*!]/g, "").replace(/\s+/g, " ").trim();

function kindOf(f: Field): Kind | null {
  if (f.type !== "text") return null;
  const label = f.label ?? "";
  if (SOMEONE_ELSE.test(words(`${f.key} ${label}`))) return null;
  // The browser's own word for it, the clearest signal a form has ("Main contact" is `name`, "Company" is
  // `organization`). "shipping name" and the like may be someone else's, so only the plain word counts.
  const hint = f.autocomplete?.trim().toLowerCase();
  if (hint && hint !== "on" && hint !== "off") return AUTOCOMPLETE[hint] ?? null;
  return LABELS[plainLabel(label)] ?? null;
}

/**
 * The person's name questions: a first name (with its last name), or one whole name, which goes in
 * as their first name. Two of the same could be anyone's (a second guest), so neither is used.
 */
export function personNameFields(def: Pick<FormDefinition, "steps">, usable: (f: Field) => boolean = () => true): { first?: Field; last?: Field } {
  const found = allFields(def).filter(usable).map((f) => ({ f, kind: kindOf(f) }));
  const of = (kind: Kind) => found.filter((x) => x.kind === kind).map((x) => x.f);
  const only = (kind: Kind) => { const all = of(kind); return all.length === 1 ? all[0] : undefined; };
  if (of("first").length) {
    const first = only("first");
    const last = only("last");
    return first ? { first, ...(last ? { last } : {}) } : {};
  }
  const full = only("full");
  return full ? { first: full } : {};
}

/** Mailchimp (LNAME) and Klaviyo have a last name; Kit has only a first name. */
const HAS_LAST_NAME: ReadonlySet<string> = new Set(["mailchimp", "klaviyo"]);

/** A newsletter's name mapping from what the form asks, empty when it isn't clear. */
export function personNameMapping(def: Pick<FormDefinition, "steps">, provider: string, usable?: (f: Field) => boolean): { target: "first_name" | "last_name"; source: { field: string } }[] {
  const { first, last } = personNameFields(def, usable);
  return [
    ...(first ? [{ target: "first_name" as const, source: { field: first.key } }] : []),
    ...(last && HAS_LAST_NAME.has(provider) ? [{ target: "last_name" as const, source: { field: last.key } }] : []),
  ];
}

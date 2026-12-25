/**
 * Where a submission's answers go in a table of the owner's own (schema §9.4): Google Sheets' columns,
 * a Notion database's properties and an Airtable table's fields. Defined once, so the builder, the
 * server and the AI tools match a question to a column the same way.
 *
 * - Every question has one heading: its label, or `Label (key)` when two share a label.
 * - A destination's columns each have a kind (text, a number, a date, a choice…). A question goes in
 *   a column whose name is its heading (ignoring case and spaces) and whose kind can hold its answer.
 * - Three things every submission has: when it came, its id, and its link in Seaforms. A column named
 *   for one of them gets it. A form asking first and last names separately has a fourth: the
 *   person's whole name, the two joined.
 * - A Notion page needs its title, and an Airtable record's first field names it: with no question
 *   named for it, the person's name (all of it), else the first short answer, fills it.
 * - A CRM's person has a few fields every form fills the same way, whatever the question is called
 *   (a column's `role`): their email, phone, first and last name (or whole name), and company. With
 *   no question named for one, it takes the form's email (or phone) question, the person's own name
 *   (person-name.ts: a whole name goes in as the first name), or a question asking for their company.
 *
 * The owner can change any of it in the form's Integrations tab; what's saved is what's sent.
 */
import { allFields } from "./walk.ts";
import { personNameFields } from "./person-name.ts";
import type { Field, FormDefinition, MetaKeys, Source } from "./schema.ts";

export const SUBMITTED_HEADER = "Submitted (UTC)";
export const ID_HEADER = "Submission ID";
export const LINK_HEADER = "Submission link";

/** What a column holds, in our words: each provider's types come down to these. */
export const COLUMN_KINDS = ["title", "text", "number", "select", "multi", "date", "email", "phone", "url", "checkbox", "files"] as const;
export type ColumnKind = (typeof COLUMN_KINDS)[number];

/** What a CRM's own person fields hold, filled from the form however its questions are worded. */
export type PersonRole = "email" | "phone" | "first_name" | "last_name" | "name" | "company";

/**
 * One column of the owner's table, or one field of a CRM's person: its id at the provider (what a
 * mapping's `target` names), its name and kind, and for a CRM's own fields, what it holds.
 */
export interface Column { id: string; name: string; kind: ColumnKind; role?: PersonRole }

/** A detail of the submission itself (the person's whole name only on a form asking first and last names apart). The server's columns.ts has the value of each. */
export type SubmissionFact = (typeof MetaKeys)[number];
/** One of the order's figures (schema §5.4). */
export type PriceSource = Extract<Source, { pricing: unknown }>["pricing"];
/** What can go into a column: a question, a detail of the submission, a calculation, one of the price's figures, or the owner's own words with answers in them. */
export type ColumnSource = { field: string } | { meta: SubmissionFact } | { variable: string } | { pricing: PriceSource } | { template: string };
/** A form as far as its columns need it: its questions, and its calculations where it has any. */
type Form = Pick<FormDefinition, "steps"> & Partial<Pick<FormDefinition, "variables">>;
/** The ones a column is given by its name, and the builder offers. The rest go where a mapping asks for them. */
export const SUBMISSION_FACTS: readonly { meta: SubmissionFact; name: string; alsoNamed: readonly string[] }[] = [
  { meta: "submitted_at", name: SUBMITTED_HEADER, alsoNamed: ["submitted", "submitted at", "date submitted", "created"] },
  { meta: "submission_id", name: ID_HEADER, alsoNamed: ["seaforms id"] },
  { meta: "inbox_url", name: LINK_HEADER, alsoNamed: ["link", "seaforms link", "submission"] },
  { meta: "person_name", name: "Name", alsoNamed: ["full name", "your name", "contact name"] },
];

/** The first and last name questions whose answers make the person's whole name, if the form asks them apart. */
export function wholeName(def: Pick<FormDefinition, "steps">): { first: Field; last: Field } | null {
  const { first, last } = personNameFields(def);
  return first && last ? { first, last } : null;
}

/**
 * The questions whose answers a source sends: its question, or for the person's whole name, both of
 * theirs. Words with answers in them send none: an answer is only part of them, so it still goes where
 * answers with no column do.
 */
export function sourceKeys(def: Pick<FormDefinition, "steps">, source: ColumnSource): string[] {
  if ("field" in source) return [source.field];
  if (!("meta" in source) || source.meta !== "person_name") return [];
  const n = wholeName(def);
  return n ? [n.first.key, n.last.key] : [];
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** The questions that send an answer (hidden ones are the form's own), each with its heading. */
export function questionHeaders(def: Pick<FormDefinition, "steps">): { key: string; header: string; field: Field }[] {
  const asked = allFields(def).filter((f) => f.type !== "hidden").map((f) => ({ field: f, key: f.key, label: (f.dataLabel ?? f.label ?? "").trim() || f.key }));
  const uses = new Map<string, number>();
  for (const q of asked) uses.set(norm(q.label), (uses.get(norm(q.label)) ?? 0) + 1);
  return asked.map((q) => ({ key: q.key, field: q.field, header: (uses.get(norm(q.label)) ?? 0) > 1 ? `${q.label} (${q.key})` : q.label }));
}

/** The kinds of column a question's answer fits, best first. Text always fits: it's how the answer reads. */
export function kindsFor(f: Field): ColumnKind[] {
  switch (f.type) {
    case "text": return ["text", "title"];
    case "textarea": return ["text", "title"];
    case "email": return ["email", "text", "title"];
    case "phone": return ["phone", "text", "title"];
    case "url": return ["url", "text", "title"];
    case "number": case "quantity": case "rating": return ["number", "text", "title"];
    case "choice": return f.multiple ? ["multi", "text", "title"] : ["select", "multi", "text", "title"];
    case "checkbox": case "consent": return ["checkbox", "text"];
    case "date": case "booking": return ["date", "text", "title"];
    case "file": return ["files", "text", "url"];
    default: return ["text", "title"];
  }
}

/** The columns each can go in. Every one is here, so a new one can't be accepted without a place to go. */
const FACT_KINDS: Record<SubmissionFact, ColumnKind[]> = {
  submitted_at: ["date", "text"],
  submission_id: ["text", "title"],
  inbox_url: ["url", "text"],
  person_name: ["title", "text"],
  revision: ["number", "text"],
  form_name: ["text", "title"],
  site: ["text", "title"],
  page_url: ["url", "text"],
  page_title: ["text", "title"],
  referrer: ["url", "text"],
  locale: ["text"], country: ["text"],
  utm_source: ["text"], utm_medium: ["text"], utm_campaign: ["text"], utm_term: ["text"], utm_content: ["text"],
  gclid: ["text"], fbclid: ["text"], msclkid: ["text"],
};

/** A number worked out goes in as a number, or as it reads ("$110.00") where a column holds words. */
const FIGURE_KINDS: readonly ColumnKind[] = ["number", "text", "title"];
const WORD_KINDS: readonly ColumnKind[] = ["text", "title"];

/** Whether a source can go into a column of this kind. */
export function fits(def: Form, source: ColumnSource, kind: ColumnKind): boolean {
  if ("variable" in source) return FIGURE_KINDS.includes(kind) && !!def.variables?.some((v) => v.name === source.variable);
  if ("pricing" in source) return FIGURE_KINDS.includes(kind);
  if ("template" in source) return WORD_KINDS.includes(kind);
  if ("meta" in source) return !!FACT_KINDS[source.meta]?.includes(kind) && (source.meta !== "person_name" || !!wholeName(def));
  const f = allFields(def).find((x) => x.key === source.field);
  return !!f && kindsFor(f).includes(kind);
}

/**
 * The columns filled for a form, worked out from names and kinds. Each question and fact goes into
 * at most one column, and each column takes at most one.
 */
export function autoMapping(def: Pick<FormDefinition, "steps">, columns: Column[]): { target: string; source: ColumnSource }[] {
  const out: { target: string; source: ColumnSource }[] = [];
  const used = new Set<string>();
  const questions = questionHeaders(def);
  const take = (c: Column, source: ColumnSource, id: string) => { out.push({ target: c.id, source }); used.add(id); };
  for (const c of columns) {
    const name = norm(c.name);
    const q = questions.find((x) => !used.has(x.key) && norm(x.header) === name && kindsFor(x.field).includes(c.kind));
    if (q) { take(c, { field: q.key }, q.key); continue; }
    const fact = SUBMISSION_FACTS.find((x) => !used.has(x.meta) && (norm(x.name) === name || x.alsoNamed.includes(name)) && fits(def, { meta: x.meta }, c.kind));
    if (fact) take(c, { meta: fact.meta }, fact.meta);
  }
  // A CRM's own fields no question is named for, by what they hold.
  for (const c of columns) {
    if (!c.role || out.some((m) => m.target === c.id)) continue;
    const pick = byRole(def, c, used);
    if (pick) take(c, pick.source, pick.id);
  }
  // A title no question is named for: the person's name (first and last together, when asked apart), else the first short answer.
  const title = columns.find((c) => c.kind === "title");
  if (title && !out.some((m) => m.target === title.id)) {
    const whole = wholeName(def);
    const name = personNameFields(def).first;
    // Half a name never titles a page: with either part sent elsewhere, the next short answer does.
    const parts = new Set(whole ? [whole.first.key, whole.last.key] : []);
    if (whole && !used.has("person_name") && ![...parts].some((k) => used.has(k))) take(title, { meta: "person_name" }, "person_name");
    else {
      const pick = !whole && name && !used.has(name.key) ? name : questions.map((q) => q.field).find((f) => !used.has(f.key) && !parts.has(f.key) && (f.type === "text" || f.type === "email"));
      if (pick) take(title, { field: pick.key }, pick.key);
    }
  }
  return out;
}

/** What asks for the person's company: never their name, or anything that isn't a short answer. */
const COMPANY = /\b(compan(y|ies)|business(es)?|organi[sz]ations?|employer|brand|studio|agency)\b/i;

/** The question (or fact) that fills a CRM's own field, by what it holds. `used`: questions and facts sent elsewhere already. */
function byRole(def: Pick<FormDefinition, "steps">, c: Column, used: Set<string>): { source: ColumnSource; id: string } | null {
  const free = (f: Field | undefined) => (f && !used.has(f.key) && kindsFor(f).includes(c.kind) ? { source: { field: f.key }, id: f.key } : null);
  const asked = questionHeaders(def).map((q) => q.field).filter((f) => !used.has(f.key));
  const names = personNameFields(def);
  switch (c.role) {
    case "email": return free(asked.find((f) => f.type === "email"));
    case "phone": return free(asked.find((f) => f.type === "phone"));
    case "first_name": return free(names.first);
    case "last_name": return free(names.last);
    case "name":
      // First and last asked apart are joined; a whole name is itself.
      if (wholeName(def)) return !used.has("person_name") && fits(def, { meta: "person_name" }, c.kind) ? { source: { meta: "person_name" }, id: "person_name" } : null;
      return free(names.first);
    case "company": return free(asked.find((f) => f.type === "text" && COMPANY.test(`${f.key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ")} ${f.label ?? ""}`)));
    default: return null;
  }
}

/** The questions a mapping sends nowhere, by heading: Notion puts them in the page, and the builder names them. */
export function unmappedQuestions(def: Pick<FormDefinition, "steps">, mapping: { source: Source }[]): { key: string; header: string }[] {
  const sent = new Set(mapping.flatMap((m) => ("const" in m.source ? [] : sourceKeys(def, m.source as ColumnSource))));
  return questionHeaders(def).filter((q) => !sent.has(q.key)).map(({ key, header }) => ({ key, header }));
}

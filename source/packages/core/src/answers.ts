/**
 * What a form's answers look like (schema §10.1, §16): each key a submission can have, the kind of
 * value under it and whether every submission has it, and the same printed as TypeScript for the
 * CLI (`npx seaforms pull` and `types` write `<name>.seaforms.d.ts` beside the form's file).
 *
 * It follows the engine, not a separate reading of the spec: values are what `normalise` keeps and
 * step 5 of `evaluate` stores (effective answers, §7.3), and "always there" is `alwaysRequired`'s
 * `alwaysRequired` plus the questions that always have a value when shown. A test feeds every
 * template's answers through `evaluate` and checks them against this, and against the printed types.
 */
import { BOOKING_PROVIDERS } from "./apps.ts";
import { alwaysRequired } from "./engine.ts";
import { OTHER_VALUE } from "./keys.ts";
import type { Field, FormDefinition } from "./schema.ts";
import { placedFields } from "./walk.ts";

export type AnswerType =
  | { type: "text"; format?: "email" | "phone" | "url" | "date" | "time" }
  | { type: "number" }
  | { type: "boolean" }
  | { type: "option"; values: string[] }    // one of a choice's option values
  | { type: "options"; values: string[] }   // several, in the form's order
  | { type: "files" }                       // FileRef[]
  | { type: "payment" }                     // PaymentRef
  | { type: "booking" };                    // BookingRef, or the time they picked if nothing was booked

export interface AnswerSlot {
  /** The answer's key: a field key, or `<key>__other` for a choice's "Something else" text. */
  key: string;
  /** What the owner calls the question (its data label, else its label). */
  label: string;
  value: AnswerType;
  /** Every complete submission has it. */
  always: boolean;
  /** For `<key>__other`: the choice it belongs to, and that choice's "Something else" label. */
  other?: { of: string; label: string };
}

function valueOf(f: Field): AnswerType {
  switch (f.type) {
    case "text": case "textarea": case "hidden": return { type: "text" };
    case "email": case "phone": case "url": case "date": case "time": return { type: "text", format: f.type };
    case "number": case "quantity": case "rating": return { type: "number" };
    case "checkbox": case "consent": return { type: "boolean" };
    case "choice": {
      const values = [...new Set([...f.options.map((o) => o.value), ...(f.other ? [OTHER_VALUE] : [])])];
      return { type: f.multiple ? "options" : "option", values };
    }
    case "file": return { type: "files" };
    case "payment": return { type: "payment" };
    case "booking": return { type: "booking" };
  }
}

/**
 * A value whenever the question shows: a checkbox or consent is true or false, a quantity falls
 * back to its default or minimum, and a hidden constant is never taken from the visitor.
 */
const alwaysValued = (f: Field) =>
  f.type === "checkbox" || f.type === "consent" || f.type === "quantity" || (f.type === "hidden" && "const" in f.source && f.source.const.trim() !== "");

/** Every answer a submission to this form can carry, in the form's order (the order it's stored in). */
export function answerShape(def: FormDefinition): AnswerSlot[] {
  // Required and always shown. Not a booking: a submission sent on from spam was never booked
  // (§12.2), so it can't promise one.
  const required = new Set(alwaysRequired(def));
  const out: AnswerSlot[] = [];
  const add = (f: Field, shown: boolean) => {
    const label = (f.dataLabel ?? f.label).trim();
    out.push({ key: f.key, label, value: valueOf(f), always: shown && (alwaysValued(f) || (required.has(f.key) && f.type !== "booking")) });
    if (f.type === "choice" && f.other) out.push({ key: `${f.key}__other`, label, value: { type: "text" }, always: false, other: { of: f.key, label: f.other.label } });
  };
  for (const { field, step, group } of placedFields(def)) add(field, !step.visibleWhen && !group?.visibleWhen && !field.visibleWhen);
  return out;
}

/** A type name from a form's name or file name: "project-enquiry" → "ProjectEnquiry". */
export function typeNameFor(name: string): string {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const joined = words.map((w) => w[0]!.toUpperCase() + w.slice(1)).join("");
  return /^[A-Za-z]/.test(joined) ? joined : `Form${joined}`;
}

/**
 * Text from the form, safe inside a `/** … *\/` comment: one line, no control or direction-changing
 * characters (which could hide what the file says from someone reading it), and it can't close the comment.
 */
const comment = (s: string) => s.replace(/\s+/g, " ").replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim().replace(/\*\//g, "*\\/").slice(0, 200);

const literal = (values: string[]) => values.map((v) => JSON.stringify(v)).join(" | ");

const HELPERS = {
  files: [
    "/** An uploaded file. Its link is in the webhook's `files`, by question. */",
    "export interface SeaformsFile { id: string; name: string; size: number; type: string }",
  ],
  payment: [
    "/** A payment that went through, in minor units: 8250 AUD is $82.50. */",
    "export interface SeaformsPayment { provider: string; ref: string; amount: number; currency: string; status: \"succeeded\" }",
  ],
  booking: [
    "/**",
    " * A booked time, with the offset the visitor saw it in. A booking question can also hold just the",
    " * time they picked (text), when nothing was booked: a submission caught as spam, then marked Not spam.",
    " */",
    `export interface SeaformsBooking { provider: ${BOOKING_PROVIDERS.map((p) => JSON.stringify(p)).join(" | ")}; ref: string; start: string; end: string; eventType: string; meetingUrl?: string; test?: boolean }`,
  ],
} as const;

function tsType(t: AnswerType): string {
  switch (t.type) {
    case "text": return "string";
    case "number": return "number";
    case "boolean": return "boolean";
    case "option": return literal(t.values);
    case "options": return `(${literal(t.values)})[]`;
    case "files": return "SeaformsFile[]";
    case "payment": return "SeaformsPayment";
    case "booking": return "SeaformsBooking | string";
  }
}

const FORMAT_HINT: Record<string, string> = { date: "YYYY-MM-DD", time: "HH:MM, 24-hour" };

/**
 * The form's answers, thank-yous and steps as TypeScript: `<Name>Answers`, `<Name>Ending` and
 * `<Name>Step`. `name` is the type name's start (see `typeNameFor`); `file` is the form file it's for.
 * The output depends only on the definition, so writing it again changes nothing in git.
 */
export function answerTypes(def: FormDefinition, o: { name: string; file: string }): string {
  const name = typeNameFor(o.name);
  const slots = answerShape(def);
  const lines: string[] = [
    `// Types for the answers to ${comment(o.file)}, ${def.revision > 0 ? `revision ${def.revision}` : "a draft (not published)"}.`,
    "// Made by the Seaforms CLI. Don't edit it: pull the form again after you publish a change.",
    "",
    "/**",
    " * A submission's answers, keyed by question, as webhooks and the Seaforms API send them. An answer",
    " * is optional when the question can be left blank or only shows sometimes. A webhook set to send",
    " * only some questions leaves the others out.",
    " */",
  ];
  if (!slots.length) lines.push(`export type ${name}Answers = Record<string, never>;`);
  else {
    lines.push(`export interface ${name}Answers {`);
    for (const s of slots) {
      const hint = s.value.type === "text" && s.value.format ? FORMAT_HINT[s.value.format] : undefined;
      const about = s.other ? `${s.label}: their own words, when they pick "${s.other.label}"` : hint ? `${s.label} (${hint})` : s.label;
      lines.push(`  /** ${comment(about)} */`, `  ${s.key}${s.always ? "" : "?"}: ${tsType(s.value)};`);
    }
    lines.push("}");
  }
  lines.push(
    "",
    "/** Which thank-you showed: `ending` in `onSubmitted`. */",
    `export type ${name}Ending = ${literal(def.endings.map((e) => e.id))};`,
    "",
    "/** The form's steps: `stepId` in `onStep`. */",
    `export type ${name}Step = ${literal(def.steps.map((s) => s.id))};`,
  );
  for (const kind of ["files", "payment", "booking"] as const) {
    if (slots.some((s) => s.value.type === kind)) lines.push("", ...HELPERS[kind]);
  }
  return `${lines.join("\n")}\n`;
}

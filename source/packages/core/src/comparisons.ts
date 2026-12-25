/**
 * Which comparisons each kind of question offers in a condition (§6.1), defined once: the builder
 * offers exactly these, in this order and in these words, and the publish checker refuses any
 * other. What was typed for a choice's "Something else" (`<key>__other`) compares like text.
 */
import type { BinaryOps, Field, UnaryOps } from "./schema.ts";

export type ComparisonOp = (typeof UnaryOps)[number] | (typeof BinaryOps)[number];
/** What a comparison is compared with, which decides how the builder asks for it. */
export type ComparisonValue = "none" | "option" | "options" | "text" | "number" | "range" | "date" | "time";
/**
 * One comparison as offered. `id` tells apart two that share an operator (a tick box's "is
 * ticked" and "isn't ticked" are `eq` and `neq` with `fixed: true`).
 */
export interface Comparison { id: string; op: ComparisonOp; label: string; value: ComparisonValue; fixed?: unknown }

/** Each operator in the words the builder shows it with. */
const WORDS: Record<ComparisonOp, string> = {
  eq: "is", neq: "is not", in: "is one of", notIn: "is none of",
  includes: "includes", excludes: "doesn't include", includesAny: "includes any of", includesAll: "includes all of",
  gt: "is more than", gte: "is at least", lt: "is less than", lte: "is at most", between: "is between",
  before: "is before", after: "is after", on: "is on",
  contains: "contains", startsWith: "starts with", endsWith: "ends with", answered: "is answered", empty: "is empty",
};
/** An operator in words ("is at least"), or the operator itself when it isn't one. */
export const opWords = (op: string): string => WORDS[op as ComparisonOp] ?? op;

const offer = (value: ComparisonValue, ...ops: ComparisonOp[]): Comparison[] => ops.map((op) => ({ id: op, op, label: WORDS[op], value }));
const PRESENCE = offer("none", "answered", "empty");

const TEXT = [...offer("text", "eq", "neq", "contains", "startsWith", "endsWith"), ...PRESENCE];
const ONE_CHOICE = [...offer("option", "eq", "neq"), ...offer("options", "in", "notIn"), ...PRESENCE];
const MANY_CHOICES = [...offer("option", "includes", "excludes"), ...offer("options", "includesAny", "includesAll"), ...PRESENCE];
/** A number that's always there: a calculation's, or one of the price's figures. */
const ALWAYS_NUMBER = [...offer("number", "eq", "neq", "gt", "gte", "lt", "lte"), ...offer("range", "between")];
const NUMBER = [...ALWAYS_NUMBER, ...PRESENCE];
const TICK: Comparison[] = [
  { id: "ticked", op: "eq", label: "is ticked", value: "none", fixed: true },
  { id: "unticked", op: "neq", label: "isn't ticked", value: "none", fixed: true },
];
const DATE = [...offer("date", "on", "before", "after"), ...PRESENCE];
const TIME = [...offer("time", "on", "before", "after"), ...PRESENCE];

/** The comparisons a question offers, or a calculation or a price ("number"), in the order the builder lists them. */
export function comparisonsFor(f: Field | "other-text" | "number"): Comparison[] {
  if (f === "other-text") return TEXT;
  if (f === "number") return ALWAYS_NUMBER;
  switch (f.type) {
    case "text": case "textarea": case "email": case "phone": case "url": case "hidden": return TEXT;
    case "number": case "quantity": case "rating": return NUMBER;
    case "choice": return f.multiple ? MANY_CHOICES : ONE_CHOICE;
    case "checkbox": case "consent": return TICK;
    case "date": return DATE;
    case "time": return TIME;
    default: return PRESENCE;
  }
}

const UNARY: ReadonlySet<string> = new Set(["answered", "empty"]);
/**
 * The operators that compare a question's answer with a value, for the checker. `answered` and
 * `empty` suit every question (a tick box doesn't list them: ticked or not already says it).
 */
export const operatorsFor = (f: Field | "other-text"): ComparisonOp[] => [...new Set(comparisonsFor(f).map((c) => c.op).filter((op) => !UNARY.has(op)))];

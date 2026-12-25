/**
 * Conditions in owners' words: the rows the simple editor shows, and a condition read back as a
 * sentence ("Topic is Sales and Budget is at least 5,000"). Which comparisons each kind of
 * question offers is core's (comparisonsFor), the same table the publish checker reads.
 */
import { comparisonsFor, opWords, OTHER_VALUE, type Comparison, type Condition, type Field, type FormDefinition, type PriceFigure } from "@seaforms/core";
import { field } from "../model.ts";

/**
 * What a row reads: a question, or what was typed for a choice's "Something else" (`topic__other`),
 * which compares like a text question. Undefined when it's not in the form.
 */
export function readOf(def: FormDefinition, key: string): { f: Field; name: string } | undefined {
  const f = field(def, key);
  if (f) return { f, name: f.label || f.key };
  if (!key.endsWith("__other")) return undefined;
  const base = field(def, key.slice(0, -"__other".length));
  if (base?.type !== "choice" || !base.other) return undefined;
  const name = `${base.label || base.key}: ${base.other.label}`;
  return { f: { kind: "field", key, label: name, type: "text" } as Field, name };
}

/** A choice's answers as a row offers them, with "Something else" when it has one. */
export const answersOf = (f: Field): { value: string; label: string }[] =>
  f.type === "choice" ? [...f.options.map((o) => ({ value: o.value, label: o.label })), ...(f.other ? [{ value: OTHER_VALUE, label: f.other.label }] : [])] : [];

/** A value as words, for a comparison that can't be edited as it is (its question is gone, or the comparison no longer fits). */
export const valueWords = (v: unknown): string =>
  v === undefined ? "" : Array.isArray(v) ? v.map((x) => valueWords(x)).join(", ") : typeof v === "string" ? `“${v}”` : typeof v === "boolean" ? (v ? "ticked" : "not ticked") : String(v);

/** One comparison: a question's answer, a calculation, or a figure of the price. */
export type Atom = { op: string; value?: unknown } & ({ field: string } | { variable: string } | { pricing: PriceFigure });
/** Rows inside a rule, joined the other way to the rule's own: "Rush, and any of Sydney or Perth". */
export interface RowGroup { rows: Atom[] }
export type Row = Atom | RowGroup;
type Join = "all" | "any";
export const isGroup = (r: Row): r is RowGroup => "rows" in r;
const isAtom = (c: Condition): c is Condition & Atom => "field" in c || "variable" in c || "pricing" in c;

/**
 * A condition as the editor shows it: rows joined by "and" or "or", some of them groups joined the
 * other way, or "unless" all of that (`not`). Null if it's deeper than that: it's then read back as
 * a sentence, never flattened.
 */
export function asRows(c: Condition | undefined): { join: Join; rows: Row[]; not?: true } | null {
  if (!c) return { join: "all", rows: [] };
  if ("not" in c) { const inner = asRows(c.not); return inner && inner.rows.length && !inner.not ? { ...inner, not: true } : null; }
  if (isAtom(c)) return { join: "all", rows: [c] };
  const join: Join = "all" in c ? "all" : "any";
  const rows: Row[] = [];
  for (const x of listOf(c, join)!) {
    const inner = listOf(x, join === "all" ? "any" : "all");
    if (isAtom(x)) rows.push(x);
    else if (inner?.every(isAtom)) rows.push({ rows: inner as Atom[] });
    else return null;
  }
  return { join, rows };
}

/** What a condition joins this way, or undefined when it doesn't. */
function listOf(c: Condition, join: Join): Condition[] | undefined {
  return join === "all" ? ("all" in c ? c.all : undefined) : "any" in c ? c.any : undefined;
}
const joined = (join: Join, list: Condition[]): Condition => (join === "all" ? { all: list } : { any: list });

/** The rows as a condition. A group keeps its own brackets even with one row in it, so it stays a group while it's being filled in. */
export function fromRows(join: Join, rows: Row[], not?: boolean): Condition | undefined {
  const done = rows.flatMap((r): Condition[] => (!isGroup(r) ? [r as Condition] : r.rows.length ? [joined(join === "all" ? "any" : "all", r.rows as Condition[])] : []));
  if (done.length === 0) return undefined;
  const c = done.length === 1 ? done[0]! : joined(join, done);
  return not ? { not: c } : c;
}

/** The figures of the price, as a rule names them. */
export const PRICE_WORDS: Record<PriceFigure, string> = { subtotal: "Subtotal", total: "Total", deposit: "Deposit" };

/** What a comparison reads, as one name for a list of them. */
export const sourceOf = (a: Atom): string => ("field" in a ? a.field : "variable" in a ? `variable:${a.variable}` : `pricing:${a.pricing}`);

/** The comparisons this row can make, in order; none when its question or calculation is gone. */
export function comparisonsOf(def: FormDefinition, a: Atom): Comparison[] {
  if ("variable" in a) return def.variables?.some((v) => v.name === a.variable) ? comparisonsFor("number") : [];
  if ("pricing" in a) return comparisonsFor("number");
  const f = readOf(def, a.field)?.f;
  if (!f) return [];
  const list = comparisonsFor(f);
  // A tick box doesn't list "is answered" (ticked or not already says it), but one written elsewhere works and is kept.
  return (a.op === "answered" || a.op === "empty") && !list.some((o) => o.op === a.op) ? [...list, { id: a.op, op: a.op, label: opWords(a.op), value: "none" }] : list;
}

/**
 * Which of a question's comparisons this row is. A tick box's are "is" and "is not" ticked; one
 * written elsewhere as "is false" or "is not false" is the same thing the other way round.
 */
export function opOf(def: FormDefinition, a: Atom): Comparison | undefined {
  const same = (op: string, value: unknown) => comparisonsOf(def, a).find((o) => o.op === op && (o.fixed === undefined || o.fixed === value));
  return same(a.op, a.value) ?? (a.value === false ? same(a.op === "eq" ? "neq" : a.op === "neq" ? "eq" : a.op, true) : undefined);
}

const REL = /^([+-])0*(\d+)([dwmy])$/;
/** A day counted from the visitor's own, as a number of days (negative before today); undefined for a set date, or one counted in weeks, months or years. */
export function relativeDays(v: unknown): number | undefined {
  if (v === "today") return 0;
  const m = typeof v === "string" ? REL.exec(v) : null;
  return m?.[3] === "d" ? Number(m[2]) * (m[1] === "-" ? -1 : 1) || 0 : undefined;
}
/** A number of days from today, as it's kept. */
export const daysFromToday = (n: number): string => (n === 0 ? "today" : `${n < 0 ? "-" : "+"}${Math.min(9999, Math.abs(Math.round(n)))}d`);
/** About as many days as an offset in weeks, months or years, to carry on from when it's changed. */
export function roughDays(v: unknown): number {
  const m = typeof v === "string" ? REL.exec(v) : null;
  return m ? Number(m[2]) * { d: 1, w: 7, m: 30, y: 365 }[m[3] as "d"] * (m[1] === "-" ? -1 : 1) : 0;
}
/** A day counted from the visitor's own ("+14d"), in words: "14 days from today". Undefined for a set date. */
export function relativeDay(v: unknown): string | undefined {
  if (v === "today") return "today";
  const m = typeof v === "string" ? REL.exec(v) : null;
  if (!m) return undefined;
  const unit = { d: "day", w: "week", m: "month", y: "year" }[m[3] as "d"];
  return `${m[2]} ${unit}${m[2] === "1" ? "" : "s"} ${m[1] === "+" ? "from today" : "ago"}`;
}

/** A row for a newly picked question: its first comparison, with a sensible value. */
export function startRow(f: Field): Atom {
  const op = comparisonsFor(f)[0]!;
  return { field: f.key, op: op.op, ...valueFor(f, op) };
}
/** A row for a question that starts out as "is answered", or "is ticked": what a new check or thank-you begins with, as it's true for someone. */
export const answeredRow = (f: Field): Atom => (comparisonsFor(f).some((o) => o.op === "answered") ? { field: f.key, op: "answered" } : startRow(f));
/** A row for a calculation or a figure of the price: "is at least", as that's what they're nearly always for. */
export const startNumber = (on: { variable: string } | { pricing: PriceFigure }): Atom => ({ ...on, op: "gte", value: 0 });

export function valueFor(f: Field | undefined, op: Comparison, current?: unknown): { value?: unknown } {
  if (op.fixed !== undefined) return { value: op.fixed };
  switch (op.value) {
    case "none": return {};
    case "option": { const v = typeof current === "string" ? current : Array.isArray(current) ? current[0] : undefined; return { value: v ?? (f?.type === "choice" ? f.options[0]?.value ?? "" : "") }; }
    case "options": return { value: Array.isArray(current) ? current : typeof current === "string" ? [current] : f?.type === "choice" ? [f.options[0]?.value ?? ""] : [] };
    case "text": return { value: typeof current === "string" ? current : "" };
    case "number": return { value: typeof current === "number" ? current : Array.isArray(current) ? Number(current[0]) || 0 : 0 };
    case "range": return { value: Array.isArray(current) && current.length === 2 && current.every((x) => typeof x === "number") ? current : [0, typeof current === "number" ? current : 10] };
    case "date": return { value: typeof current === "string" && (/^\d{4}-\d{2}-\d{2}$/.test(current) || relativeDay(current)) ? current : new Date().toISOString().slice(0, 10) };
    case "time": return { value: typeof current === "string" && /^\d{2}:\d{2}$/.test(current) ? current : "09:00" };
  }
}

const quote = (s: string) => `“${s}”`;
const short = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** What a comparison reads, in words: its question, its calculation or the price. Undefined when that's gone. */
export function nameOf(def: FormDefinition, a: Atom): string | undefined {
  if ("pricing" in a) return PRICE_WORDS[a.pricing];
  if ("variable" in a) { const v = def.variables?.find((x) => x.name === a.variable); return v && (v.label || v.name); }
  return readOf(def, a.field)?.name;
}
/** The name something gone was known by in the form: all that's left of it. */
export const goneName = (a: Atom): string => ("field" in a ? a.field.replace(/__other$/, "") : "variable" in a ? a.variable : a.pricing);

function atomWords(def: FormDefinition, a: Atom): string {
  const known = nameOf(def, a);
  if (known === undefined) return `${quote(goneName(a))} (a ${"field" in a ? "question" : "calculation"} that's gone) ${opWords(a.op)} ${valueWords(a.value)}`.trim();
  const name = "pricing" in a ? `the ${known.toLowerCase()}` : short(known);
  const f = "field" in a ? readOf(def, a.field)!.f : undefined;
  const op = opOf(def, a);
  const label = op?.label ?? opWords(a.op);
  const optionLabel = (v: unknown) => (f && answersOf(f).find((o) => o.value === v)?.label) ?? String(v);
  const list = (v: unknown) => (Array.isArray(v) ? v.map(optionLabel).join(", ") : optionLabel(v));
  switch (op?.value) {
    case "none": return `${name} ${label}`;
    case "option": return `${name} ${label} ${optionLabel(a.value)}`;
    case "options": return `${name} ${label} ${list(a.value)}`;
    case "text": { const t = String(a.value ?? ""); return t ? `${name} ${label} ${quote(t)}` : `${name} ${label} …`; }
    case "range": { const [lo, hi] = (a.value as [number, number]) ?? [0, 0]; return `${name} ${label} ${lo.toLocaleString()} and ${hi.toLocaleString()}`; }
    case "number": return `${name} ${label} ${Number(a.value).toLocaleString()}`;
    case "date": return `${name} ${label} ${relativeDay(a.value) ?? String(a.value ?? "")}`.trim();
    default: return `${name} ${label} ${valueWords(a.value)}`.trim();
  }
}

/** A condition read back as a sentence. */
export function describe(def: FormDefinition, c: Condition): string {
  if ("all" in c) return c.all.map((x) => wrap(def, x)).join(" and ");
  if ("any" in c) return c.any.map((x) => wrap(def, x)).join(" or ");
  if ("not" in c) return `not (${describe(def, c.not)})`;
  return atomWords(def, c);
}
const wrap = (def: FormDefinition, c: Condition) => (("all" in c && c.all.length > 1) || ("any" in c && c.any.length > 1) ? `(${describe(def, c)})` : describe(def, c));

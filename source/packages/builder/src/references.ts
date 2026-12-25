/**
 * Where a form uses a question and its answers, and how an edit carries them along (#159).
 *
 * A question is named by the Show when and Required when of what comes after it, its thank-yous,
 * its charges and discounts, its calculations (those added to the price too), its steps' checks, its formulas and its
 * text; an answer by every comparison with it and every `selected(…)`. Renaming follows all of them.
 * Each of these is on the definition itself, the form's only copy of its logic.
 *
 * Taking a question or an answer away, or making a question another kind, never quietly drops a
 * rule that decides who sees what or what they pay:
 * - a comparison that means exactly the same for every visitor afterwards is rewritten to say so
 *   ("is not Press", once Press is gone, is "is answered");
 * - one that still makes sense is converted ("is Sales", once the choice is a text box, is
 *   "is “Sales”");
 * - anything else stays as it was. The publish check shows what's wrong where it lives, and the
 *   condition editor still shows the comparison, so the owner can change it rather than lose it.
 */
import { allFields, comparesAnswer, conditionRefs, exprRefs, isPricedField, mapAtoms, operatorsFor, OTHER_VALUE, parseExpr, PRICING_TOKENS, tokensIn, type Atom, type Block, type Condition, type Field, type FormDefinition, type Step } from "@seaforms/core";

const isAtom = (c: Condition): c is Atom => "field" in c;
/** The question a condition's field names: `topic__other` (its "Something else" text) is `topic`'s. */
export const questionOf = (field: string): string => field.replace(/__other$/, "");
const NUMERIC = new Set<Field["type"]>(["number", "quantity", "rating"]);

const question = (def: FormDefinition, key: string) => allFields(def).find((f) => f.key === key);

// ── Every condition and formula in a form ────────────────────────────────────
/** Something that holds a condition, and how to name it to the owner. */
export interface Site {
  /** A Show when or Required when; the rest are named, because they live in Settings or on a step. */
  rule: boolean;
  /** "the thank-you “Thanks, {name}.”", "the charge “Rush fee”". */
  name: string;
  when: Condition;
  /** Whether "no condition" means "always" here, so a condition that's now always true can simply go. */
  optional: boolean;
  set(c: Condition | undefined): void;
}

const named = (what: string, label: string) => `the ${what} “${label.length > 40 ? `${label.slice(0, 39)}…` : label}”`;

/**
 * Visits every condition: each step's and block's Show when and each question's Required when, then
 * thank-yous, charges and discounts, calculations (those added to the price too), and checks.
 */
export function eachCondition(def: FormDefinition, visit: (s: Site) => void) {
  const own = (t: Step | Block) => {
    if (t.visibleWhen) visit({ rule: true, name: "a rule", when: t.visibleWhen, optional: true, set: (c) => { if (c) t.visibleWhen = c; else delete t.visibleWhen; } });
    // No Required when is "never required", so one that's now always true stays.
    if ("kind" in t && t.kind === "field" && t.requiredWhen) visit({ rule: true, name: "a rule", when: t.requiredWhen, optional: false, set: (c) => { if (c) t.requiredWhen = c; } });
  };
  for (const s of def.steps) {
    own(s);
    for (const b of s.blocks) { own(b); if (b.kind === "group") b.blocks.forEach(own); }
  }
  for (const e of def.endings) if (e.when) visit({ rule: false, name: named("thank-you", e.title), when: e.when, optional: false, set: (c) => { if (c) e.when = c; } });
  for (const a of def.charges ?? []) if (a.when) visit({ rule: false, name: named(a.kind === "discount" ? "discount" : "charge", a.label), when: a.when, optional: true, set: (c) => { if (c) a.when = c; else delete a.when; } });
  for (const v of def.variables ?? []) if (v.when) visit({ rule: false, name: named("calculation", v.label ?? v.name), when: v.when, optional: true, set: (c) => { if (c) v.when = c; else delete v.when; } });
  for (const s of def.steps) for (const c of s.checks ?? []) {
    visit({ rule: false, name: named("check", c.message), when: c.assert, optional: false, set: (x) => { if (x) c.assert = x; } });
    if (c.when) visit({ rule: false, name: named("check", c.message), when: c.when, optional: true, set: (x) => { if (x) c.when = x; else delete c.when; } });
  }
}

export interface Formula { name: string; expr: string; set(e: string): void }

/** Visits every formula: calculations, charges worked out by formula, and a payment's amount. */
export function eachFormula(def: FormDefinition, visit: (f: Formula) => void) {
  for (const v of def.variables ?? []) visit({ name: named("calculation", v.label ?? v.name), expr: v.expr, set: (e) => { v.expr = e; } });
  for (const a of def.charges ?? []) if ("expr" in a.amount) visit({ name: named(a.kind === "discount" ? "discount" : "charge", a.label), expr: a.amount.expr, set: (e) => { a.amount = { expr: e }; } });
  for (const f of allFields(def)) if (f.type === "payment" && "expr" in f.amount) visit({ name: named("payment", f.label), expr: f.amount.expr, set: (e) => { f.amount = { expr: e }; } });
}

/** Visits every piece of text that can show an answer ({name}), with what it's on, as the owner knows it. */
export function eachText(def: FormDefinition, visit: (text: string, on: string) => string) {
  const at = (on: string, o: object | undefined, ...keys: string[]) => {
    const t = o as Record<string, unknown> | undefined;
    for (const k of keys) { const v = t?.[k]; if (typeof v === "string") { const next = visit(v, on); if (next !== v) t![k] = next; } }
  };
  const summary = ["title", "emptyText"];
  const block = (b: Block) => {
    if (b.kind === "group") { at(b.title ? named("group", b.title) : "a group", b, "title", "description"); b.blocks.forEach((c) => block(c as Block)); return; }
    if (b.kind === "content") { at("a text block", b, "body", "intro"); at("the price summary", b.summary, ...summary); return; }
    const on = named("question", b.label);
    at(on, b, "label", "help", "placeholder", "intro", "body", "description", "unitLabel", "minLabel", "maxLabel");
    if (b.type === "choice") { for (const o of b.options) at(on, o, "label", "description"); at(on, b.other, "label", "placeholder"); }
    if (b.type === "payment" && "from" in b.amount) at(on, b.amount.deposit, "label");
  };
  def.steps.forEach((s, i) => {
    at(s.title ? named("step", s.title) : `step ${i + 1}`, s, "title", "description", "nextLabel");
    for (const c of s.checks ?? []) at(named("check", c.message), c, "message");
    s.blocks.forEach(block);
  });
  for (const e of def.endings) at(named("thank-you", e.title), e, "title", "body");
  at("a button’s words", def.presentation.labels, "next", "back", "submit", "submitting", "saveLater");
  at("the price summary", def.presentation.summary, ...summary);
  for (const c of def.charges ?? []) at(named("charge", c.label), c, "label");
  for (const v of def.variables ?? []) at(named("calculation", v.label ?? v.name), v, "label");
  at("the tax", def.tax, "label");
  at("the minimum charge", def.minimum, "label");
}

/** The question a token names: `{name__first}` is `name`'s, `{topic__other}` is `topic`'s. */
const tokenOf = (token: string): string => token.replace(/__(?:first|other)$/, "");

/** Whether a question or calculation shows in the form's own text: its steps', not its thank-yous' or its buttons'. */
export function shownInSteps(def: FormDefinition, name: string): boolean {
  let shown = false;
  eachText({ ...def, endings: [], presentation: { ...def.presentation, labels: {} as never, summary: undefined }, charges: undefined, variables: undefined, tax: undefined, minimum: undefined }, (t) => { shown ||= tokensIn(t).includes(name); return t; });
  return shown;
}

/**
 * The questions a calculation waits for: those its formula and its condition read, and those the
 * calculations they read wait for in turn. One that reads the price waits for every priced question.
 */
export function waitsFor(def: FormDefinition, name: string): Set<string> {
  const out = new Set<string>(), seen = new Set<string>();
  const read = (raw: string) => {
    const key = questionOf(raw);
    if (seen.has(key)) return;
    seen.add(key);
    const v = def.variables?.find((x) => x.name === key);
    if (!v) {
      if ((PRICING_TOKENS as readonly string[]).includes(key)) price(); else out.add(key);
      return;
    }
    try { const r = exprRefs(parseExpr(v.expr)); [...r.bare, ...r.viaFunction].forEach(read); } catch { /* unreadable: its own problem */ }
    if (v.when) condition(v.when);
  };
  const condition = (c: Condition) => { const r = conditionRefs(c); [...r.fields, ...r.variables].forEach(read); if (r.pricing) price(); };
  const price = () => {
    for (const f of allFields(def)) if (isPricedField(f)) out.add(f.key);
    for (const v of def.variables ?? []) if (v.addToPrice) read(v.name);
    for (const c of def.charges ?? []) { if (c.when) condition(c.when); }
  };
  read(name);
  return out;
}

/** Whether a calculation reads another one, through any others between them. */
export function readsCalculation(def: FormDefinition, name: string, other: string): boolean {
  const seen = new Set<string>();
  const reads = (n: string): boolean => {
    if (seen.has(n)) return false;
    seen.add(n);
    const v = def.variables?.find((x) => x.name === n);
    if (!v) return false;
    const on = new Set<string>(v.when ? conditionRefs(v.when).variables : []);
    try { for (const k of exprRefs(parseExpr(v.expr)).bare) on.add(k); } catch { /* unreadable: its own problem */ }
    return on.has(other) || [...on].some(reads);
  };
  return reads(name);
}

// ── Comparisons ──────────────────────────────────────────────────────────────
export function atomsOf(c: Condition): Atom[] {
  if ("all" in c) return c.all.flatMap(atomsOf);
  if ("any" in c) return c.any.flatMap(atomsOf);
  if ("not" in c) return atomsOf(c.not);
  return isAtom(c) ? [c] : [];
}

const valueOf = (a: Atom): unknown => ("value" in a ? a.value : undefined);

interface Folded { c: Condition; never?: boolean; always?: boolean }

/**
 * A condition once `value` isn't one of `key`'s answers any more, worked out so that it means the
 * same for every visitor: "is not Press" is "is answered" (nobody can pick Press now), and "is one
 * of Press, Sales" is "is Sales". A comparison that can't come true any more ("is Press") is left
 * as it is and marked `never`, for the owner to change; "unless it's Press" is then always true.
 */
export function withoutAnswer(c: Condition, key: string, value: string): Folded {
  if ("all" in c) {
    const parts = c.all.map((x) => withoutAnswer(x, key, value));
    if (parts.some((p) => p.never)) return { c: { all: parts.map((p) => p.c) }, never: true };
    const kept = parts.filter((p) => !p.always);
    if (!kept.length) return { c, always: true };
    return { c: kept.length === 1 ? kept[0]!.c : { all: kept.map((p) => p.c) } };
  }
  if ("any" in c) {
    const parts = c.any.map((x) => withoutAnswer(x, key, value));
    if (parts.some((p) => p.always)) return { c, always: true };
    return { c: { any: parts.map((p) => p.c) }, never: parts.every((p) => p.never) };
  }
  if ("not" in c) {
    const inner = withoutAnswer(c.not, key, value);
    return { c: { not: inner.c }, never: !!inner.always, always: !!inner.never };
  }
  if (!isAtom(c) || !comparesAnswer(c, key, value)) return { c };
  const v = valueOf(c);
  const rest = Array.isArray(v) ? (v as unknown[]).filter((x) => x !== value) : [];
  const answered: Condition = { field: key, op: "answered" };
  switch (c.op) {
    case "neq": case "excludes": return { c: answered };
    case "notIn": return { c: rest.length ? ({ ...c, value: rest } as Condition) : answered };
    case "in": case "includesAny": return rest.length ? { c: { ...c, value: rest } as Condition } : { c, never: true };
    default: return { c, never: true };   // "is", "includes", "includes all of": can't come true any more
  }
}

/**
 * Comparisons on a choice after "More than one" is switched on or off: "is" and "includes", "is
 * not" and "doesn't include", "is one of" and "includes any of" mean the same thing either way.
 */
export function multipleIn(c: Condition, key: string, multiple: boolean): Condition {
  return mapAtoms(c, (a) => {
    if (a.field !== key || !("value" in a)) return a;
    const v = a.value;
    const one = Array.isArray(v) && v.length === 1 ? v[0] : undefined;
    const to = multiple
      ? ({ eq: "includes", neq: "excludes", in: "includesAny" } as Record<string, string>)[a.op] ?? (a.op === "notIn" && one !== undefined ? "excludes" : undefined)
      : ({ includes: "eq", excludes: "neq", includesAny: "in" } as Record<string, string>)[a.op] ?? (a.op === "includesAll" && one !== undefined ? "eq" : undefined);
    if (!to) return a;
    const value = (a.op === "notIn" || a.op === "includesAll") ? one : v;
    return { field: key, op: to, value } as Condition;
  });
}

const TEXTY = new Set<Field["type"]>(["text", "textarea", "email", "url", "phone", "hidden"]);

/**
 * Comparisons on a question after it becomes another kind. A choice that becomes a text box keeps
 * what still makes sense: "is Sales" is "is “Sales”" (text compares without minding capitals), "is
 * one of" is "is" any of its answers' words, "includes Sales" is "contains “Sales”", and what was typed for
 * "Something else" is now the whole answer. Everything else stays as it was, to be changed.
 */
export function retypeIn(c: Condition, old: Field, fresh: Field): Condition {
  if (old.type !== "choice" || !TEXTY.has(fresh.type)) return c;
  const words = (v: unknown) => (v === OTHER_VALUE && old.other ? old.other.label : old.options.find((o) => o.value === v)?.label ?? v);
  return mapAtoms(c, (a) => {
    if (a.field === `${old.key}__other`) return { ...a, field: old.key };
    if (a.field !== old.key || !("value" in a)) return a;
    const v = a.value;
    switch (a.op) {
      case "eq": case "neq": return { ...a, value: words(v) } as Condition;
      // Text has no "is one of": it's "is" any of those words, and "is none of" is "is not" each.
      case "in": case "notIn": {
        if (!Array.isArray(v) || v.length === 0) return a;
        const each = (v as unknown[]).map((x) => ({ field: old.key, op: a.op === "in" ? "eq" : "neq", value: words(x) }) as Condition);
        return each.length === 1 ? each[0]! : a.op === "in" ? { any: each } : { all: each };
      }
      case "includes": return { field: old.key, op: "contains", value: words(v) } as Condition;
      default: return a;
    }
  });
}

// ── What's left to change ────────────────────────────────────────────────────
/** Whether a comparison still works on the form as it is. (The publish check has the whole story; this is enough to count.) */
export function fits(def: FormDefinition, a: Atom): boolean {
  const other = a.field.endsWith("__other");
  const f = question(def, questionOf(a.field));
  if (!f || (other && !(f.type === "choice" && f.other))) return false;
  if (a.op === "answered" || a.op === "empty") return true;
  if (!(operatorsFor(other ? "other-text" : f) as string[]).includes(a.op)) return false;
  const v = valueOf(a);
  if (other || TEXTY.has(f.type)) return typeof v === "string";
  if (NUMERIC.has(f.type)) return a.op === "between" ? Array.isArray(v) && v.length === 2 && v.every((y) => typeof y === "number") : typeof v === "number";
  if (f.type === "checkbox" || f.type === "consent") return typeof v === "boolean";
  if (f.type === "date" || f.type === "time") return typeof v === "string";
  if (f.type !== "choice") return true;
  const values = new Set(f.options.map((o) => o.value));
  if (f.other) values.add(OTHER_VALUE);
  return (Array.isArray(v) ? v : [v]).every((x) => typeof x === "string" && values.has(x));
}

/** Whether a formula still reads these questions as it can. */
function formulaFits(def: FormDefinition, expr: string, keys: ReadonlySet<string>): boolean {
  let r: ReturnType<typeof exprRefs>;
  try { r = exprRefs(parseExpr(expr)); } catch { return true; }   // unreadable text is its own problem
  const calc = new Set((def.variables ?? []).map((v) => v.name));
  for (const k of r.bare) if (keys.has(k) && !calc.has(k)) { const f = question(def, k); if (!f || !NUMERIC.has(f.type)) return false; }
  for (const k of r.viaFunction) if (keys.has(k) && !question(def, k)) return false;
  for (const { key, value } of r.options) if (keys.has(key)) { const f = question(def, key); if (f?.type === "choice" && !f.options.some((o) => o.value === value) && !(f.other && value === OTHER_VALUE)) return false; }
  return true;
}

/** Choice questions' answers' labels, by the question's key, then the answer's value. */
export type Answers = Map<string, Map<string, string>>;

/**
 * Adds a version of the form's answer labels to those remembered, over any older label for the same
 * answer. A rule that still compares an answer that's gone is then shown with the label the owner
 * knew ("New business"), not the value it's stored under ("new-business").
 */
export function remember(answers: Answers, def: FormDefinition | null): Answers {
  if (!def) return answers;
  for (const f of allFields(def)) {
    if (f.type !== "choice") continue;
    let labels = answers.get(f.key);
    if (!labels) answers.set(f.key, labels = new Map());
    for (const o of f.options) if (o.label) labels.set(o.value, o.label);
  }
  return answers;
}

/** What still uses something that's gone or changed, and no longer works: rules are counted, the rest named. */
export interface Uses { rules: number; named: string[] }
export const NO_USES: Uses = { rules: 0, named: [] };
export const usesCount = (u: Uses) => u.rules + u.named.length;

/** The conditions and formulas that compare this question's answers, or this one answer. */
export function comparing(def: FormDefinition, key: string, value?: string): Uses {
  let count = 0;
  const names = new Set<string>();
  eachCondition(def, (s) => { if (atomsOf(s.when).some((a) => comparesAnswer(a, key, value))) { if (s.rule) count++; else names.add(s.name); } });
  eachFormula(def, (f) => {
    let r: ReturnType<typeof exprRefs>;
    try { r = exprRefs(parseExpr(f.expr)); } catch { return; }
    if (r.options.some((o) => o.key === key && (value === undefined || o.value === value))) names.add(f.name);
  });
  return { rules: count, named: [...names] };
}

/** Whether a token still has something to show: a question (a short answer, for its first word), a "Something else", or a calculation. */
function tokenFits(def: FormDefinition, token: string): boolean {
  if (question(def, token) || def.variables?.some((v) => v.name === token)) return true;
  const f = question(def, tokenOf(token));
  return token.endsWith("__first") ? f?.type === "text" : f?.type === "choice" && !!f.other;
}

/** The conditions, formulas and text that read these questions (or their "Something else" text) and no longer work with them. */
export function brokenBy(def: FormDefinition, keys: ReadonlySet<string>): Uses {
  let count = 0;
  const names = new Set<string>();
  const gone = (v: string) => keys.has(v) && !def.variables?.some((x) => x.name === v);
  const broken = (c: Condition) => atomsOf(c).some((a) => keys.has(questionOf(a.field)) && !fits(def, a)) || [...conditionRefs(c).variables].some(gone);
  // Only reads: nothing here calls `set`, so the form doesn't change.
  eachCondition(def, (s) => { if (broken(s.when)) { if (s.rule) count++; else names.add(s.name); } });
  eachFormula(def, (f) => { if (!formulaFits(def, f.expr, keys)) names.add(f.name); });
  eachText(def, (t, on) => { if (tokensIn(t).some((k) => keys.has(tokenOf(k)) && !tokenFits(def, k))) names.add(on); return t; });
  return { rules: count, named: [...names] };
}

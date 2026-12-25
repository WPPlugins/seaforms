/**
 * Publish validation (§14.1) and the cross-checks between a definition and its live config.
 * The zod schema checks shape; this module checks meaning: references, positions, operators,
 * tokens, money and payment rules. Every problem is an Issue with a stable `code`, so the
 * builder can show it next to the right control and tests can assert on it.
 */
import { z } from "zod";
import {
  FormDefinition as FormDefinitionSchema,
  LiveConfig as LiveConfigSchema,
  type Block, type Condition, type FeatureFlag, type Field, type FormDefinition, type LiveConfig, type Source,
} from "./schema.ts";
import { appName } from "./apps.ts";
import { opWords, operatorsFor } from "./comparisons.ts";
import { SCALE_DIGITS } from "./decimal.ts";
import { DEFAULT_MAX_LENGTH } from "./engine.ts";
import { ExprError, exprRefs, hasLiteralZeroDivisor, parseExpr } from "./expr.ts";
import { FILE_LIMIT_MB, isFileRule } from "./files.ts";
import { dayNumber, fromDayNumber, isRelativeDate, minutesOf, resolveDate, weekday } from "./formats.ts";
import { OTHER_VALUE, PRICING_TOKENS, currencyDecimals, decimalsOf, isReserved } from "./keys.ts";
import { currencyOf, depositOf, fieldPrices, hasPrice, isPricedField, paymentField, takesCodes } from "./money.ts";
import { crmIssues } from "./crm.ts";
import { TAGS_BY_ANSWER } from "./newsletters.ts";
import { optInIssues } from "./opt-in.ts";
import { TOKEN_RE } from "./tokens.ts";
import { isLocale, isTimeZone } from "./region.ts";
import { placedFields } from "./walk.ts";
import { billingEmailField, bookingEmailGap } from "./receipt.ts";
import { INTEGRATION_ACTION, slackMention, unsentMapping } from "./mappings.ts";
import { can, FEATURE_PLAN, FREE_NEWSLETTERS, higherPlan, LIVE_PLAN, planIncludes, NEWSLETTER_PROVIDERS, type Plan, PRO_PROVIDERS, STARTER_PROVIDERS } from "./plans.ts";

export type Severity = "error" | "warning";
export type IssueCode =
  | "schema" | "duplicate" | "reserved_name" | "unknown_reference" | "forward_reference"
  | "operator" | "value" | "unknown_option" | "unknown_token" | "token_in_link" | "bad_link"
  | "no_price" | "price_precision" | "priced_number_min" | "payment" | "endings"
  | "expression" | "cycle" | "limit" | "choice" | "range" | "content" | "check_scope"
  | "visitor_price" | "coupon_leak" | "live_reference" | "size" | "prefill_moves"
  | "unreachable" | "stuck" | "empty_step" | "ending_unused";

export interface Issue { code: IssueCode; severity: Severity; path: string; message: string }

export type Result<T> = { ok: true; value: T; issues: Issue[] } | { ok: false; issues: Issue[] };

// ── Limits (§17) ─────────────────────────────────────────────────────────────
export const LIMITS = {
  steps: 50, blocks: 300, options: 24, dropdownOptions: 500, variables: 50, lines: 50,
  conditionDepth: 8, sizeWarnBytes: 64 * 1024, sizeMaxBytes: 256 * 1024,
} as const;

// ── Index: where everything sits in document order ───────────────────────────
interface Placed { order: number; stepIndex: number; path: string }
interface PlacedField extends Placed { field: Field; groupId?: string }

export interface FormIndex {
  fields: Map<string, PlacedField>;
  fieldOrder: PlacedField[];
  blocks: Map<string, Placed & { block: Block }>;
  steps: Map<string, Placed>;
  variables: Map<string, number>; // name → effective order (latest dependency)
  lineIds: Set<string>;
}

const NUMERIC = new Set(["number", "quantity", "rating"]);
const TEXTY = new Set(["text", "textarea", "email", "phone", "url", "hidden"]);

function blocksOf(def: FormDefinition) {
  const out: { block: Block; stepIndex: number; path: string; inGroup?: string }[] = [];
  def.steps.forEach((s, si) => s.blocks.forEach((b, bi) => {
    const path = `steps[${si}].blocks[${bi}]`;
    out.push({ block: b, stepIndex: si, path });
    if (b.kind === "group") b.blocks.forEach((c, ci) => out.push({ block: c, stepIndex: si, path: `${path}.blocks[${ci}]`, inGroup: b.id }));
  }));
  return out;
}

/** Every condition in a definition, with where it lives. */
function conditionsOf(def: FormDefinition): { cond: Condition; path: string }[] {
  const out: { cond: Condition; path: string }[] = [];
  def.steps.forEach((s, si) => {
    if (s.visibleWhen) out.push({ cond: s.visibleWhen, path: `steps[${si}].visibleWhen` });
    s.checks?.forEach((c, ci) => {
      out.push({ cond: c.assert, path: `steps[${si}].checks[${ci}].assert` });
      if (c.when) out.push({ cond: c.when, path: `steps[${si}].checks[${ci}].when` });
    });
  });
  for (const { block, path } of blocksOf(def)) {
    if (block.visibleWhen) out.push({ cond: block.visibleWhen, path: `${path}.visibleWhen` });
    if (block.kind === "field" && block.requiredWhen) out.push({ cond: block.requiredWhen, path: `${path}.requiredWhen` });
  }
  def.variables?.forEach((v, i) => v.when && out.push({ cond: v.when, path: `variables[${i}].when` }));
  def.charges?.forEach((a, i) => a.when && out.push({ cond: a.when, path: `charges[${i}].when` }));
  def.endings.forEach((e, i) => e.when && out.push({ cond: e.when, path: `endings[${i}].when` }));
  return out;
}

type Atom = Exclude<Condition, { all: unknown } | { any: unknown } | { not: unknown }>;

function walkCondition(c: Condition, path: string, visit: (a: Atom, path: string) => void, depth = 1, onDepth?: (d: number, path: string) => void): void {
  onDepth?.(depth, path);
  if ("all" in c) c.all.forEach((x, i) => walkCondition(x, `${path}.all[${i}]`, visit, depth + 1, onDepth));
  else if ("any" in c) c.any.forEach((x, i) => walkCondition(x, `${path}.any[${i}]`, visit, depth + 1, onDepth));
  else if ("not" in c) walkCondition(c.not, `${path}.not`, visit, depth + 1, onDepth);
  else visit(c, path);
}

export function conditionRefs(c: Condition): { fields: Set<string>; variables: Set<string>; pricing: boolean } {
  const r = { fields: new Set<string>(), variables: new Set<string>(), pricing: false };
  walkCondition(c, "", (a) => {
    if ("field" in a) r.fields.add(a.field);
    else if ("variable" in a) r.variables.add(a.variable);
    else if ("pricing" in a) r.pricing = true;
  });
  return r;
}

/**
 * What hangs on the price (§6.2): a condition that compares it, directly or through a variable, and
 * a question shown or hidden by one. A charge, a discount or a calculation added to the price can't
 * read any of these, because it would be deciding the price it changes. `suppose` asks what would if
 * these questions did too.
 */
export function dependsOnPrice(def: FormDefinition, suppose: readonly string[] = []): { condition: (c: Condition) => boolean; field: (key: string) => boolean } {
  const variables = new Map((def.variables ?? []).map((v) => [v.name, v]));
  const shownBy = new Map<string, Condition[]>();
  for (const { field: f, step, group } of placedFields(def)) shownBy.set(f.key, [step.visibleWhen, group?.visibleWhen, f.visibleWhen].filter((c): c is Condition => !!c));
  const read = (src: string) => { try { const r = exprRefs(parseExpr(src)); return [...r.bare, ...r.viaFunction]; } catch { return []; } };
  const known = new Map<string, boolean>(suppose.map((k) => [k, true]));
  const name = (raw: string): boolean => {
    const key = raw.replace(/__other$/, "");
    const seen = known.get(key);
    if (seen !== undefined) return seen;
    known.set(key, false); // variables that loop are their own error
    const v = variables.get(key);
    const out = (shownBy.get(key) ?? []).some(condition) || (!!v && ((!!v.when && condition(v.when)) || read(v.expr).some(name)));
    known.set(key, out);
    return out;
  };
  const condition = (c: Condition): boolean => {
    const r = conditionRefs(c);
    return r.pricing || [...r.fields, ...r.variables].some(name);
  };
  return { condition, field: name };
}

/** The figures of the price a condition can compare (§6.1). */
export type PriceFigure = "subtotal" | "total" | "deposit";
/** What a condition is on, for which figures it may compare: a question, group or content block (its Required when apart), a step, something that changes the price, or anything read once the form is filled in (a check, a thank-you, the live settings). */
export type ConditionOn = { block: string; required?: boolean } | { step: string } | "price" | "after";

/** The steps where the whole price is known: the one that takes the payment, and the last (§6.2). */
const knowsPrice = (def: FormDefinition, stepIndex: number) => stepIndex === def.steps.length - 1 || stepIndex === placedFields(def).find((p) => p.field.type === "payment")?.stepIndex;

/** Whether the price would change with any of these: a charge, a discount or a calculation added to the price reads one, through whatever is between them. */
function decidesPrice(def: FormDefinition, names: readonly string[]): boolean {
  const on = dependsOnPrice(def, names);
  const reads = (src: string) => { try { const r = exprRefs(parseExpr(src)); return [...r.bare, ...r.viaFunction].some(on.field); } catch { return false; } };
  return (def.charges ?? []).some((c) => (c.when && on.condition(c.when)) || ("expr" in c.amount && reads(c.amount.expr))) || (def.variables ?? []).some((v) => v.addToPrice && on.field(v.name));
}

/** Whether showing or hiding these questions would change the price: one is priced, or the price reads one. */
const changesPrice = (def: FormDefinition, own: Field[]): boolean => own.some(isPricedField) || decidesPrice(def, own.map((f) => f.key));

/** Whether a calculation is part of the price, or decides something that is (it shows a priced question, say): then it can't read the price itself. */
export function makesPrice(def: FormDefinition, name: string): boolean {
  const on = dependsOnPrice(def, [name]);
  return decidesPrice(def, [name]) || placedFields(def).some((p) => isPricedField(p.field) && on.field(p.field.key));
}

/**
 * Which figures of the price a condition here may compare: none where the price isn't known yet,
 * where the condition would change the price it compares, or where a Show when would read it before
 * a priced question further down the step is counted. The checker refuses the first two.
 */
export function pricesFor(def: FormDefinition, on: ConditionOn): PriceFigure[] {
  if (!hasPrice(def) || on === "price") return [];
  if (on !== "after") {
    if ("step" in on) return [];
    const si = def.steps.findIndex((s) => s.blocks.some((b) => (b.kind === "field" ? b.key : b.id) === on.block || (b.kind === "group" && b.blocks.some((c) => (c.kind === "field" ? c.key : c.id) === on.block))));
    if (si < 0 || !knowsPrice(def, si)) return [];
    if (!on.required) {
      // Showing it can't change the price it compares, and the price it reads is only what the
      // questions before it make (§6.2): one priced after it would be missing from the figure.
      const placed = placedFields(def), order = blocksOf(def).map(({ block: b }) => (b.kind === "field" ? b.key : b.id));
      const at = order.indexOf(on.block);
      if (changesPrice(def, placed.filter((p) => p.field.key === on.block || p.group?.id === on.block || order.indexOf(p.field.key) > at).map((p) => p.field))) return [];
    }
  }
  return depositOf(def) ? ["subtotal", "total", "deposit"] : ["subtotal", "total"];
}

const LINK_RE = /\[[^\]]*\]\(([^)]*)\)/g;

export function tokensIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(TOKEN_RE)) if (m[1]) out.push(m[1]);
  return out;
}

// ── Definition checks ────────────────────────────────────────────────────────
class Ctx {
  issues: Issue[] = [];
  add(code: IssueCode, path: string, message: string, severity: Severity = "error") { this.issues.push({ code, severity, path, message }); }
}

export function zodIssues(error: z.ZodError, prefix = ""): Issue[] {
  return error.issues.map((i) => ({
    code: "schema" as const,
    severity: "error" as const,
    path: prefix + i.path.map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`)).join("").replace(/^\./, ""),
    message: i.message,
  }));
}

export function buildIndex(def: FormDefinition, ctx = new Ctx()): FormIndex {
  const fields = new Map<string, PlacedField>();
  const fieldOrder: PlacedField[] = [];
  const blocks = new Map<string, Placed & { block: Block }>();
  const steps = new Map<string, Placed>();
  const names = new Map<string, string>(); // shared namespace: keys, __other, variables, group ids → path
  const claim = (name: string, path: string, what: string) => {
    if (isReserved(name)) ctx.add("reserved_name", path, `"${name}" is reserved. Pick another ${what}.`);
    const prev = names.get(name);
    if (prev) ctx.add("duplicate", path, `"${name}" is already used at ${prev}. Keys, variable names and group ids share one namespace.`);
    else names.set(name, path);
  };

  let order = 0;
  for (const { block, stepIndex, path, inGroup } of blocksOf(def)) {
    order++;
    if (block.kind === "field") {
      const placed: PlacedField = { order, stepIndex, path, field: block, ...(inGroup ? { groupId: inGroup } : {}) };
      claim(block.key, `${path}.key`, "key");
      if (block.key.endsWith("__other")) ctx.add("reserved_name", `${path}.key`, `"${block.key}" can't be a key: one ending in __other holds what's typed for a choice's "Something else", so its answers would be lost. Pick another key.`);
      if (block.type === "choice" && block.other) claim(`${block.key}__other`, `${path}.other`, "key");
      fields.set(block.key, placed);
      fieldOrder.push(placed);
    } else {
      if (blocks.has(block.id)) ctx.add("duplicate", `${path}.id`, `Block id "${block.id}" is used twice.`);
      if (block.kind === "group") claim(block.id, `${path}.id`, "group id");
      blocks.set(block.id, { order, stepIndex, path, block });
    }
  }
  // A content block's id is one namespace with the question keys: what shows is kept by either (§4.10).
  for (const [id, { block, path }] of blocks) {
    const same = block.kind === "content" ? fields.get(id) : undefined;
    if (same) ctx.add("duplicate", `${path}.id`, `${capital(blockName(block))} has the id "${id}", which is also the key of the question ${blockName(same.field)}, so showing or hiding one would change the other. Give it another id, or delete it and add it again.`);
  }
  // Step positions in the same numbering as blocks: a step sits just before its first block.
  let running = 0;
  def.steps.forEach((s, si) => {
    if (steps.has(s.id)) ctx.add("duplicate", `steps[${si}].id`, `Step id "${s.id}" is used twice.`);
    steps.set(s.id, { order: running + 0.5, stepIndex: si, path: `steps[${si}]` });
    running += s.blocks.reduce((n, b) => n + 1 + (b.kind === "group" ? b.blocks.length : 0), 0);
  });

  def.variables?.forEach((v, i) => claim(v.name, `variables[${i}].name`, "variable name"));

  // The price's lines (§5.4): priced answers by key, calculations added to the price by name, charges by id.
  const lineIds = new Set<string>();
  def.variables?.forEach((v) => { if (v.addToPrice) lineIds.add(v.name); });
  def.charges?.forEach((a, i) => {
    if (lineIds.has(a.id) || fields.has(a.id) || names.has(a.id)) ctx.add("duplicate", `charges[${i}].id`, `The charge “${a.label}” has the id "${a.id}", which is already used in the form.`);
    lineIds.add(a.id);
  });

  // Variable positions: the latest position of anything a variable reads (§6.2).
  const variables = new Map<string, number>();
  const varDefs = new Map((def.variables ?? []).map((v, i) => [v.name, { v, i }] as const));
  const visiting = new Set<string>();
  const resolve = (name: string): number => {
    const known = variables.get(name);
    if (known !== undefined) return known;
    const entry = varDefs.get(name);
    if (!entry) return -1;
    if (visiting.has(name)) { ctx.add("cycle", `variables[${entry.i}]`, `Variable "${name}" depends on itself.`); return Infinity; }
    visiting.add(name);
    let latest = 0;
    const deps = new Set<string>();
    try { const r = exprRefs(parseExpr(entry.v.expr)); r.bare.forEach((k) => deps.add(k)); r.viaFunction.forEach((k) => deps.add(k)); } catch { /* reported by checkExpressions */ }
    if (entry.v.when) { const r = conditionRefs(entry.v.when); r.fields.forEach((k) => deps.add(k)); r.variables.forEach((k) => deps.add(k)); }
    for (const d of deps) latest = Math.max(latest, fields.get(d)?.order ?? (varDefs.has(d) ? resolve(d) : 0));
    visiting.delete(name);
    variables.set(name, latest);
    return latest;
  };
  for (const name of varDefs.keys()) resolve(name);

  return { fields, fieldOrder, blocks, steps, variables, lineIds };
}

/** Where a condition or token sits decides what it may read (§6.2). */
type Scope =
  | { kind: "anything" }
  | { kind: "before"; order: number; stepIndex: number; sameStep?: boolean; pricingOk: boolean }
  | { kind: "earlierSteps"; stepIndex: number }
  | { kind: "stepAndEarlier"; stepIndex: number };

function visible(scope: Scope, target: { order: number; stepIndex: number }): boolean {
  switch (scope.kind) {
    case "anything": return true;
    case "before": return target.order < scope.order || (!!scope.sameStep && target.stepIndex === scope.stepIndex);
    case "earlierSteps": return target.stepIndex < scope.stepIndex;
    case "stepAndEarlier": return target.stepIndex <= scope.stepIndex;
  }
}

const DATE_LIT = /^(today|[+-]\d{1,4}[dwmy]|\d{4}-\d{2}-\d{2})$/;
const TIME_LIT = /^([01]\d|2[0-3]):[0-5]\d$/;

// ── Where things are, and what they compare, in owners' words ───────────────
const short = (s: string, n = 40) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const quoted = (s: string) => `“${short(s)}”`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A question by its label (its key when it has none), or a group or content block by what it is. */
function blockName(b: Block): string {
  if (b.kind === "field") return quoted(b.label || b.key);
  if (b.kind === "group") return b.title ? `the group ${quoted(b.title)}` : "a group";
  return { text: b.body ? `the text ${quoted(b.body)}` : "a text block", image: "the image", divider: "the divider", summary: "the price summary", review: "the review of answers", coupon: "the discount code box" }[b.type];
}

/** Why something that shows or compares the price has nothing to work with (§5.2). */
const NOTHING_PRICED = "nothing in the form has a price";
/** What gives a form a price, as the way out of that. */
const GIVE_A_PRICE = "Give an answer a price";
/** Where a deposit is set, for one that's needed and missing. */
const NO_DEPOSIT = (def: FormDefinition) => (paymentField(def) ? "the payment takes no deposit. Set one on the Payment question" : "the form takes no deposit. Add a Payment question that takes one");

const stepName = (def: FormDefinition, i: number) => { const t = def.steps[i]?.title; return t ? `step ${i + 1} (${quoted(t)})` : `step ${i + 1}`; };

function blockAt(def: FormDefinition, si: string, bi: string, ci?: string): Block | undefined {
  const b = def.steps[Number(si)]?.blocks[Number(bi)];
  return ci !== undefined && b?.kind === "group" ? (b.blocks[Number(ci)] as Block | undefined) : b;
}

/**
 * Where a condition, formula or piece of text lives, as the start of a sentence: "The Show when on
 * “Message”", "The thank-you “Thanks, {name}.”", "The charge “Rush fee”". The builder pins each
 * problem in place, but the count of problems is form-wide, and API and AI users only get the path.
 */
export function placeOf(def: FormDefinition, path: string): string {
  let m: RegExpExecArray | null;
  if ((m = /^steps\[(\d+)\]\.blocks\[(\d+)\](?:\.blocks\[(\d+)\])?(?:\.(visibleWhen|requiredWhen))?/.exec(path))) {
    const b = blockAt(def, m[1]!, m[2]!, m[3]);
    if (!b) return "Something in the form";
    if (m[4]) return `The ${m[4] === "requiredWhen" ? "Required when" : "Show when"} on ${blockName(b)}`;
    return capital(b.kind === "field" && b.type === "payment" ? `the payment ${blockName(b)}` : blockName(b));
  }
  if ((m = /^steps\[(\d+)\]\.checks\[(\d+)\]/.exec(path))) {
    const c = def.steps[Number(m[1])]?.checks?.[Number(m[2])];
    return `The check ${c ? `${quoted(c.message)} ` : ""}on ${stepName(def, Number(m[1]))}`;
  }
  if ((m = /^steps\[(\d+)\]\.visibleWhen/.exec(path))) return `The Show when on ${stepName(def, Number(m[1]))}`;
  if ((m = /^steps\[(\d+)\]/.exec(path))) return capital(stepName(def, Number(m[1])));
  if ((m = /^endings\[(\d+)\]/.exec(path))) { const e = def.endings[Number(m[1])]; return e ? `The thank-you ${quoted(e.title)}` : "A thank-you"; }
  if ((m = /^charges\[(\d+)\]/.exec(path))) { const a = def.charges?.[Number(m[1])]; return a ? `The ${a.kind === "discount" ? "discount" : "charge"} ${quoted(a.label)}` : "A charge"; }
  if (path.startsWith("tax")) return def.tax ? quoted(def.tax.label) : "The tax";
  if (path.startsWith("minimum")) return "The minimum charge";
  if (path.startsWith("presentation.summary")) return "The price summary beside the form";
  if ((m = /^variables\[(\d+)\]/.exec(path))) { const v = def.variables?.[Number(m[1])]; return v ? `The calculation ${quoted(v.label ?? v.name)}` : "A calculation"; }
  if ((m = /^presentation\.labels\.(\w+)/.exec(path))) return BUTTONS[m[1]!] ?? "A button";
  if (path.startsWith("notifications")) return "An email alert";
  if (path.startsWith("confirmations")) return "The thank-you email";
  if (path.startsWith("integrations")) return "A connected app";
  if (path.startsWith("booking")) return "A booking route";
  return "This rule";
}

/** The form's buttons, by the words Settings shows them with. */
const BUTTONS: Record<string, string> = { next: "The Next button", back: "The Back button", submit: "The Send button", submitting: "The Send button, while sending", saveLater: "The Save and finish later button" };


/** What kind of answer a question takes, for "doesn't work for …". */
function answerKind(f: Field, other: boolean): string {
  if (other || TEXTY.has(f.type)) return "text";
  if (NUMERIC.has(f.type)) return "a number";
  switch (f.type) {
    case "choice": return f.multiple ? "a question that takes more than one answer" : "a question that takes one answer";
    case "checkbox": case "consent": return "a tick box";
    case "date": return "a date";
    case "time": return "a time";
    case "file": return "an upload";
    case "booking": return "a booking";
    default: return `a ${f.type} question`;
  }
}

function checkFieldAtom(ctx: Ctx, idx: FormIndex, a: Extract<Atom, { field: string }>, path: string, where: string) {
  const isOther = a.field.endsWith("__other");
  const base = isOther ? a.field.slice(0, -"__other".length) : a.field;
  const placed = idx.fields.get(base);
  const f = placed?.field;
  if (!f) {
    ctx.add("unknown_reference", `${path}.field`, `${where} depends on a question that's no longer in the form (“${base}”). Pick another question, or take that condition out.`);
    return;
  }
  const name = quoted(f.label || f.key);
  if (isOther && !(f.type === "choice" && f.other)) {
    ctx.add("unknown_reference", `${path}.field`, `${where} depends on the “Something else” answer of ${name}, which it no longer offers. Pick another question, or take that condition out.`);
    return;
  }
  if (a.op === "answered" || a.op === "empty") return;
  const ops = operatorsFor(isOther ? "other-text" : f);
  if (!(ops as string[]).includes(a.op)) {
    const fix = ops.length ? "Pick another comparison." : "It can only check whether it's answered.";
    ctx.add("operator", `${path}.op`, `${where} asks whether ${isOther ? `the words typed for ${name}` : name} ${opWords(a.op)} something, which doesn't work for ${answerKind(f, isOther)}. ${fix}`);
    return;
  }
  const v = "value" in a ? a.value : undefined;
  const bad = (msg: string) => ctx.add("value", `${path}.value`, `${where} ${msg}`);
  if (f.type === "choice" && !isOther) {
    const values = new Set(f.options.map((o) => o.value));
    if (f.other) values.add(OTHER_VALUE);
    const list = Array.isArray(v) ? v : [v];
    const many = a.op === "in" || a.op === "notIn" || a.op === "includesAny" || a.op === "includesAll";
    if (many !== Array.isArray(v)) return bad(many ? `needs a list of answers to ${name} for “${opWords(a.op)}”.` : `needs one answer to ${name} for “${opWords(a.op)}”, not a list.`);
    if (many && list.length === 0) ctx.add("value", `${path}.value`, `${where} depends on ${name} without saying which answers. Pick at least one.`, "warning");
    for (const x of list) if (typeof x !== "string" || !values.has(x)) ctx.add("unknown_option", `${path}.value`, `${where} depends on an answer ${name} doesn't have (“${String(x)}”). Pick one of its answers.`);
    return;
  }
  if (f.type === "checkbox" || f.type === "consent") { if (typeof v !== "boolean") bad(`compares the tick box ${name} with something other than ticked or not ticked.`); return; }
  if (NUMERIC.has(f.type)) {
    if (a.op === "between") { if (!Array.isArray(v) || v.length !== 2 || typeof v[0] !== "number" || typeof v[1] !== "number" || v[0] > v[1]) bad(`needs two numbers for ${name}, the lower one first.`); }
    else if (typeof v !== "number") bad(`compares the number ${name} with something that isn't a number.`);
    return;
  }
  if (f.type === "date") { if (typeof v !== "string" || !DATE_LIT.test(v)) bad(`needs a date like 2026-12-01, “today” or “+7d” to compare ${name} with.`); return; }
  if (f.type === "time") { if (typeof v !== "string" || !TIME_LIT.test(v)) bad(`needs a time like 09:30 to compare ${name} with.`); return; }
  if (typeof v !== "string") bad(`compares ${name} with something that isn't text.`);
}

function checkCondition(ctx: Ctx, idx: FormIndex, def: FormDefinition, cond: Condition, path: string, scope: Scope) {
  const where = placeOf(def, path);
  walkCondition(cond, path, (a, p) => {
    if ("field" in a) {
      checkFieldAtom(ctx, idx, a, p, where);
      const base = a.field.replace(/__other$/, "");
      const placed = idx.fields.get(base);
      if (placed && !visible(scope, placed)) ctx.add("forward_reference", `${p}.field`, forwardMessage(scope, where, quoted(placed.field.label || base)));
    } else if ("variable" in a) {
      const order = idx.variables.get(a.variable);
      const v = def.variables?.find((x) => x.name === a.variable);
      if (order === undefined) ctx.add("unknown_reference", `${p}.variable`, `${where} depends on a calculation that's no longer in the form (“${a.variable}”).`);
      else if (scope.kind === "before" && order >= scope.order && !scope.sameStep) ctx.add("forward_reference", `${p}.variable`, `${where} depends on the calculation ${quoted(v?.label ?? a.variable)}, which uses later answers, so it can't decide this yet.`);
    } else if ("pricing" in a) {
      if (!hasPrice(def)) ctx.add("no_price", p, `${where} compares the ${a.pricing}, but ${NOTHING_PRICED}. ${GIVE_A_PRICE}, or take that condition out.`);
      else if (a.pricing === "deposit" && !depositOf(def)) ctx.add("no_price", p, `${where} compares the deposit, but ${NO_DEPOSIT(def)}, or take that condition out.`);
      if (scope.kind === "before" && !scope.pricingOk) ctx.add("forward_reference", p, `${where} compares the ${a.pricing}. A total depends on every priced question, so only things on the payment step or the last step can use it.`);
      if (scope.kind === "earlierSteps") ctx.add("forward_reference", p, `${where} compares the ${a.pricing}, but a step can't be shown or hidden by the total.`);
    }
  }, 1, (d, p) => { if (d === LIMITS.conditionDepth + 1) ctx.add("limit", p, `${where} nests more than ${LIMITS.conditionDepth} deep.`); });
}

function forwardMessage(scope: Scope, where: string, name: string): string {
  switch (scope.kind) {
    case "earlierSteps": return `${where} depends on ${name}, which isn't on an earlier step. A step can only depend on earlier steps.`;
    case "stepAndEarlier": return `${where} depends on ${name}, which comes on a later step. A check can only read its own step and earlier ones.`;
    default: return `${where} depends on ${name}, which comes later in the form, so it can't decide this yet. Move that question earlier, or pick another.`;
  }
}

function checkText(ctx: Ctx, idx: FormIndex, def: FormDefinition, text: string | undefined, path: string, scope: Scope, rich = false) {
  if (!text) return;
  for (const name of tokensIn(text)) {
    if ((PRICING_TOKENS as readonly string[]).includes(name)) {
      const shows = `${placeOf(def, path)} shows {${name}}`;
      if (!hasPrice(def)) ctx.add("no_price", path, `${shows}, but ${NOTHING_PRICED}. ${GIVE_A_PRICE}, or take {${name}} out.`);
      else if ((name === "deposit" || name === "balance") && !depositOf(def)) ctx.add("no_price", path, `${shows}, but ${NO_DEPOSIT(def)}, or take {${name}} out.`);
      else if (name === "tax" && !def.tax) ctx.add("no_price", path, `${shows}, but the form adds no tax. Set it in Settings, under Prices, or take {tax} out.`);
      continue;
    }
    if (idx.variables.has(name)) continue;
    // `{key__first}` is a text answer's first word (§8); `{key__other}` what was typed for a choice's "Something else".
    const first = !idx.fields.has(name) && name.endsWith("__first") ? idx.fields.get(name.slice(0, -"__first".length)) : undefined;
    const placed = first?.field.type === "text" ? first : idx.fields.get(name.replace(/__other$/, ""));
    if (!placed) { ctx.add("unknown_token", path, `${placeOf(def, path)} shows {${name}}, which isn't a question, calculation or price in the form.`); continue; }
    if (!visible(scope, placed)) ctx.add("forward_reference", path, `${placeOf(def, path)} shows {${name}}, which is answered later, so it can't appear there yet.`);
  }
  if (rich) for (const m of text.matchAll(LINK_RE)) {
    const target = m[1] ?? "";
    if (target.includes("{")) ctx.add("token_in_link", path, `Links can't contain {tokens}.`);
    else if (!/^(https:\/\/|mailto:|tel:)/.test(target)) ctx.add("bad_link", path, `Links must start with https://, mailto: or tel:.`);
  }
}

function checkExpression(ctx: Ctx, idx: FormIndex, def: FormDefinition, src: string, path: string) {
  const where = placeOf(def, path);
  let node;
  try { node = parseExpr(src); } catch (e) {
    ctx.add("expression", path, e instanceof ExprError ? `${where} has a formula that can't be read: ${e.message} (at character ${e.at + 1}).` : String(e));
    return;
  }
  const r = exprRefs(node);
  for (const k of r.bare) {
    if (idx.variables.has(k)) continue;
    const f = idx.fields.get(k)?.field;
    if (!f) ctx.add("expression", path, `${where} uses a question or calculation that's no longer in the form (“${k}”). Pick another value.`);
    else if (!NUMERIC.has(f.type)) ctx.add("expression", path, `${where} uses ${quoted(f.label || k)} as a number, but it isn't a number question. Pick another value, or use price(${k}), count(${k}), selected(${k}, "…") or answered(${k}).`);
  }
  for (const k of r.viaFunction) if (!idx.fields.has(k)) ctx.add("expression", path, `${where} uses a question that's no longer in the form (“${k}”). Pick another value.`);
  for (const { key, value } of r.options) {
    const f = idx.fields.get(key)?.field;
    if (f?.type === "choice" && !f.options.some((o) => o.value === value) && !(f.other && value === OTHER_VALUE)) ctx.add("unknown_option", path, `${where} depends on an answer ${quoted(f.label || key)} doesn't have (“${value}”). Pick one of its answers.`);
  }
  if (hasLiteralZeroDivisor(node)) ctx.add("expression", path, `${where} divides by zero.`, "warning");
}

/** Checks a parsed definition's meaning. Use `validateDefinition` for untrusted input. */
export function checkDefinition(def: FormDefinition): Issue[] {
  const ctx = new Ctx();
  const idx = buildIndex(def, ctx);
  const all = blocksOf(def);
  const priceKnown = def.steps.map((_, si) => knowsPrice(def, si));

  // Limits
  if (def.steps.length > LIMITS.steps) ctx.add("limit", "steps", `At most ${LIMITS.steps} steps.`);
  if (all.length > LIMITS.blocks) ctx.add("limit", "steps", `At most ${LIMITS.blocks} blocks.`);
  if ((def.variables?.length ?? 0) > LIMITS.variables) ctx.add("limit", "variables", `At most ${LIMITS.variables} variables.`);
  const size = new TextEncoder().encode(JSON.stringify(def)).length;
  if (size > LIMITS.sizeMaxBytes) ctx.add("size", "", `The form is ${Math.round(size / 1024)} kB; the limit is 256 kB.`);
  else if (size > LIMITS.sizeWarnBytes) ctx.add("size", "", `The form is ${Math.round(size / 1024)} kB, which is large for a page.`, "warning");

  // Where the form is: one that isn't real would format nothing, or quietly run on UTC
  if (!isLocale(def.locale)) ctx.add("value", "locale", `“${def.locale}” isn't a region dates and prices can be written for. Pick one in Settings, under Time and region, such as en-US.`);
  if (!isTimeZone(def.timezone)) ctx.add("value", "timezone", `“${def.timezone}” isn't a time zone. Pick one in Settings, under Time and region, such as America/New_York.`);

  // Steps: visibility, checks, text. A failed check is an error under its id, beside the questions' own (§6.7).
  const checkIds = new Map<string, number>();
  def.steps.forEach((s, si) => {
    const p = `steps[${si}]`;
    if (s.visibleWhen) checkCondition(ctx, idx, def, s.visibleWhen, `${p}.visibleWhen`, { kind: "earlierSteps", stepIndex: si });
    checkText(ctx, idx, def, s.title, `${p}.title`, { kind: "earlierSteps", stepIndex: si });
    checkText(ctx, idx, def, s.description, `${p}.description`, { kind: "earlierSteps", stepIndex: si }, true);
    checkText(ctx, idx, def, s.nextLabel, `${p}.nextLabel`, { kind: "stepAndEarlier", stepIndex: si });
    s.checks?.forEach((c, ci) => {
      const cp = `${p}.checks[${ci}]`;
      const used = checkIds.get(c.id);
      const asked = idx.fields.get(c.id.replace(/__other$/, ""));
      if (used !== undefined) ctx.add("duplicate", `${cp}.id`, `The id "${c.id}" is on two checks, ${used === si ? `both on ${stepName(def, si)}` : `one on ${stepName(def, used)} and one on ${stepName(def, si)}`}, so one's error would show for the other. Give each its own id.`);
      else if (asked) ctx.add("duplicate", `${cp}.id`, `${placeOf(def, cp)} has the id "${c.id}", which is also a key of the question ${blockName(asked.field)}, so one's error would show for the other. Give the check another id.`);
      else checkIds.set(c.id, si);
      checkCondition(ctx, idx, def, c.assert, `${cp}.assert`, { kind: "stepAndEarlier", stepIndex: si });
      if (c.when) checkCondition(ctx, idx, def, c.when, `${cp}.when`, { kind: "stepAndEarlier", stepIndex: si });
      c.fields?.forEach((k, ki) => { if (idx.fields.get(k)?.stepIndex !== si) ctx.add("check_scope", `${cp}.fields[${ki}]`, `"${k}" isn't on this step, so the error can't point at it.`); });
      checkText(ctx, idx, def, c.message, `${cp}.message`, { kind: "stepAndEarlier", stepIndex: si });
    });
  });

  // Blocks
  for (const { block: b, stepIndex: si, path: p, inGroup } of all) {
    const order = b.kind === "field" ? idx.fields.get(b.key)!.order : idx.blocks.get(b.id)!.order;
    const scope: Scope = { kind: "before", order, stepIndex: si, pricingOk: priceKnown[si]! };
    if (b.visibleWhen) checkCondition(ctx, idx, def, b.visibleWhen, `${p}.visibleWhen`, scope);
    if (b.kind === "group") { checkText(ctx, idx, def, b.title, `${p}.title`, scope); checkText(ctx, idx, def, b.description, `${p}.description`, scope, true); continue; }
    if (b.kind === "content") { checkContent(ctx, idx, def, b, p, scope); continue; }

    const f = b;
    if (f.requiredWhen) checkCondition(ctx, idx, def, f.requiredWhen, `${p}.requiredWhen`, { ...scope, sameStep: true });
    for (const [k, rich] of [["label", false], ["help", true], ["placeholder", false], ["intro", false]] as const) checkText(ctx, idx, def, f[k], `${p}.${k}`, scope, rich);
    if (f.type === "consent") checkText(ctx, idx, def, f.body, `${p}.body`, scope, true);
    if (f.type === "payment") checkText(ctx, idx, def, f.description, `${p}.description`, { kind: "anything" });
    if (f.type === "quantity") checkText(ctx, idx, def, f.unitLabel, `${p}.unitLabel`, scope);
    if (f.type === "rating") for (const k of ["minLabel", "maxLabel"] as const) checkText(ctx, idx, def, f[k], `${p}.${k}`, scope);
    if (f.type === "choice") {
      f.options.forEach((o, i) => { for (const k of ["label", "description"] as const) checkText(ctx, idx, def, o[k], `${p}.options[${i}].${k}`, scope); });
      for (const k of ["label", "placeholder"] as const) checkText(ctx, idx, def, f.other?.[k], `${p}.other.${k}`, scope);
    }
    checkField(ctx, idx, def, f, p);
    const group = def.steps[si]!.blocks.find((x) => x.kind === "group" && x.id === inGroup);
    checkAnswerable(ctx, f, p, !!(f.visibleWhen || group?.visibleWhen || def.steps[si]!.visibleWhen));
  }

  // Money
  checkMoney(ctx, idx, def, all);
  checkBooking(ctx, idx, def);

  // Variables and price expressions
  def.variables?.forEach((v, i) => { checkExpression(ctx, idx, def, v.expr, `variables[${i}].expr`); if (v.when) checkCondition(ctx, idx, def, v.when, `variables[${i}].when`, { kind: "anything" }); });
  const onPrice = dependsOnPrice(def);
  // A calculation added to the price is part of the price, so what it reads can't depend on the price.
  def.variables?.forEach((v, i) => {
    if (v.addToPrice && onPrice.field(v.name)) ctx.add("cycle", `variables[${i}]`, `${placeOf(def, `variables[${i}]`)} is added to the price, so it can't use the price or a question that depends on it.`);
  });
  def.charges?.forEach((a, i) => {
    if ("expr" in a.amount) checkExpression(ctx, idx, def, a.amount.expr, `charges[${i}].amount.expr`);
    if (!a.when) return;
    const at = `charges[${i}].when`;
    checkCondition(ctx, idx, def, a.when, at, { kind: "anything" });
    if (onPrice.condition(a.when)) ctx.add("cycle", at, `${placeOf(def, at)} changes the price, so when it applies can't depend on the price or a question that depends on it.`);
    for (const k of conditionRefs(a.when).fields) {
      const f = idx.fields.get(k.replace(/__other$/, ""))?.field;
      if (f && (f.type === "hidden" ? !("const" in f.source) : f.prefill || f.readOnly)) ctx.add("visitor_price", at, `Visitors can change prefilled, hidden or read-only values, so "${f.label}" shouldn't decide "${a.label}".`, "warning");
    }
  });
  if ((def.charges?.length ?? 0) > LIMITS.lines) ctx.add("limit", "charges", `At most ${LIMITS.lines} charges and discounts.`);

  // Endings (§4.6)
  const ids = new Set<string>();
  def.endings.forEach((e, i) => {
    if (ids.has(e.id)) ctx.add("duplicate", `endings[${i}].id`, `Ending id "${e.id}" is used twice.`);
    ids.add(e.id);
    const last = i === def.endings.length - 1;
    if (last && e.when) ctx.add("endings", `endings[${i}].when`, `The last ending is the default, so it can't have a "when".`);
    if (!last && !e.when) ctx.add("endings", `endings[${i}]`, `Only the last ending may have no "when"; this one would hide every ending after it.`);
    if (e.when) checkCondition(ctx, idx, def, e.when, `endings[${i}].when`, { kind: "anything" });
    checkText(ctx, idx, def, e.title, `endings[${i}].title`, { kind: "anything" });
    checkText(ctx, idx, def, e.body, `endings[${i}].body`, { kind: "anything" }, true);
  });

  // Presentation labels may use any token (§8)
  for (const k of ["next", "back", "submit", "submitting", "saveLater"] as const) checkText(ctx, idx, def, def.presentation.labels[k], `presentation.labels.${k}`, { kind: "anything" });

  // Assets
  for (const [id, a] of Object.entries(def.assets ?? {})) if (a.id !== id) ctx.add("value", `assets.${id}.id`, `Asset id "${a.id}" doesn't match its key "${id}".`);

  return ctx.issues;
}

function checkContent(ctx: Ctx, idx: FormIndex, def: FormDefinition, b: Extract<Block, { kind: "content" }>, p: string, scope: Scope) {
  checkText(ctx, idx, def, b.body, `${p}.body`, scope, true);
  checkText(ctx, idx, def, b.intro, `${p}.intro`, scope);
  switch (b.type) {
    case "text": if (!b.body) ctx.add("content", p, `A text block needs a body.`); break;
    case "image": if (!b.asset || !def.assets?.[b.asset]) ctx.add("content", `${p}.asset`, `This picture block has no picture yet. Give it one, or take the block out.`); break;
    case "summary": {
      if (!hasPrice(def)) ctx.add("no_price", p, `The price summary has nothing to add up: ${NOTHING_PRICED}. ${GIVE_A_PRICE}, or delete the summary.`);
      const lines = b.summary?.lines;
      if (Array.isArray(lines)) lines.forEach((l, i) => { if (!idx.fields.has(l) && !idx.lineIds.has(l)) ctx.add("unknown_reference", `${p}.summary.lines[${i}]`, `The price summary lists “${l}”, which isn't a priced question, a calculation added to the price or a charge.`); });
      break;
    }
    case "review": {
      const steps = b.review?.steps;
      if (Array.isArray(steps)) steps.forEach((s, i) => { if (!idx.steps.has(s)) ctx.add("unknown_reference", `${p}.review.steps[${i}]`, `There's no step "${s}".`); });
      break;
    }
    case "coupon": if (!hasPrice(def)) ctx.add("no_price", p, `The discount code box has nothing to take money off: ${NOTHING_PRICED}. ${GIVE_A_PRICE}, or delete the box.`); break;
    case "divider": break;
  }
}

function checkField(ctx: Ctx, idx: FormIndex, def: FormDefinition, f: Field, p: string) {
  const range = (min: number | undefined, max: number | undefined, what: string) => {
    if (min !== undefined && max !== undefined && min > max) ctx.add("range", p, `${what}: min is above max.`);
  };
  switch (f.type) {
    case "text": case "textarea": {
      range(f.minLength, f.maxLength, "Length");
      const most = DEFAULT_MAX_LENGTH[f.type];
      if (f.maxLength === undefined && f.minLength !== undefined && f.minLength > most) ctx.add("range", `${p}.minLength`, `${blockName(f)} asks for at least ${f.minLength} characters, but takes ${most} at most until you set its longest answer.`);
      break;
    }
    case "number":
      range(f.min, f.max, "Number");
      if (f.step !== undefined && decimalsOf(f.step) > SCALE_DIGITS) ctx.add("range", `${p}.step`, `${blockName(f)} goes up in steps of ${f.step}, which is too small to count in. Use at most ${SCALE_DIGITS} decimal places.`);
      if (f.default !== undefined && ((f.min !== undefined && f.default < f.min) || (f.max !== undefined && f.default > f.max))) ctx.add("range", `${p}.default`, `The default is outside min and max.`);
      break;
    case "quantity": {
      const min = f.min ?? 0;
      range(min, f.max, "Quantity");
      if (f.default !== undefined && (f.default < min || f.default > f.max)) ctx.add("range", `${p}.default`, `The default is outside min and max.`);
      break;
    }
    case "choice": {
      const limit = f.display === "dropdown" ? LIMITS.dropdownOptions : LIMITS.options;
      if (f.options.length > limit) ctx.add("limit", `${p}.options`, `At most ${limit} options${f.display === "dropdown" ? "" : " (use a dropdown for more)"}.`);
      const seen = new Set<string>();
      f.options.forEach((o, i) => {
        if (seen.has(o.value)) ctx.add("duplicate", `${p}.options[${i}].value`, `Option value "${o.value}" is used twice.`);
        seen.add(o.value);
        if (f.other && o.value === OTHER_VALUE) ctx.add("reserved_name", `${p}.options[${i}].value`, `"other" is reserved for the "Something else" answer on this question.`);
        if (f.display === "image" && !o.asset) ctx.add("choice", `${p}.options[${i}]`, `“${o.label}” on ${blockName(f)} needs a picture: the question shows its answers as pictures.`);
        if (o.asset && !def.assets?.[o.asset]) ctx.add("unknown_reference", `${p}.options[${i}].asset`, `There's no asset "${o.asset}".`);
      });
      if (!f.multiple && (f.minSelected !== undefined || f.maxSelected !== undefined)) ctx.add("choice", p, `minSelected and maxSelected only apply when "multiple" is on.`);
      if (f.maxSelected !== undefined && f.maxSelected > f.options.length + (f.other ? 1 : 0)) ctx.add("choice", `${p}.maxSelected`, `maxSelected is more than the number of options.`);
      range(f.minSelected, f.maxSelected, "Selections");
      if (f.multiple && f.minSelected !== undefined && f.minSelected > f.options.length + (f.other ? 1 : 0)) ctx.add("choice", `${p}.minSelected`, `${blockName(f)} asks for at least ${f.minSelected} answers, but has only ${f.options.length + (f.other ? 1 : 0)}.`);
      const defaults = f.default === undefined ? [] : Array.isArray(f.default) ? f.default : [f.default];
      if (Array.isArray(f.default) !== !!f.multiple && f.default !== undefined) ctx.add("value", `${p}.default`, f.multiple ? `A multiple choice default is a list.` : `A single choice default is one value.`);
      for (const d of defaults) if (!seen.has(d)) ctx.add("unknown_option", `${p}.default`, `Default "${d}" isn't an option.`);
      break;
    }
    case "date": checkDate(ctx, f, p); break;
    case "time": {
      const [lo, hi, at] = [f.min, f.max, f.default].map((v) => (v === undefined ? undefined : minutesOf(v)!));
      if (lo !== undefined && hi !== undefined && lo > hi) ctx.add("range", p, `${blockName(f)} can't be answered: its earliest time (${f.min}) is after its latest (${f.max}).`);
      else if (at !== undefined && ((lo !== undefined && at < lo) || (hi !== undefined && at > hi))) ctx.add("range", `${p}.default`, `The default is outside the earliest and latest times.`);
      break;
    }
    case "rating":
      if (f.default !== undefined && (f.default < (f.min ?? 1) || f.default > f.max)) ctx.add("range", `${p}.default`, `The default is outside ${f.min ?? 1} to ${f.max}.`);
      break;
    case "file": {
      const bad = f.accept.filter((a) => !isFileRule(a));
      const list = bad.map((a) => `"${a}"`).join(", ");
      const how = `Write each kind as .pdf, image/* or application/pdf.`;
      if (bad.length === f.accept.length) ctx.add("value", `${p}.accept`, `${blockName(f)} would refuse every file, as no file matches ${list}. ${how}`);
      else if (bad.length) ctx.add("value", `${p}.accept`, `${blockName(f)} lists ${list}, which no file matches. ${how}`, "warning");
      if (f.maxSizeMB > FILE_LIMIT_MB) ctx.add("limit", `${p}.maxSizeMB`, `${blockName(f)} allows files up to ${f.maxSizeMB} MB, but Seaforms takes ${FILE_LIMIT_MB} MB at most, so visitors are told ${FILE_LIMIT_MB} MB.`, "warning");
      break;
    }
    case "payment":
      if (f.receiptEmailField && idx.fields.get(f.receiptEmailField)?.field.type !== "email") ctx.add("unknown_reference", `${p}.receiptEmailField`, `"${f.receiptEmailField}" isn't an email question.`);
      if ("expr" in f.amount) checkExpression(ctx, idx, def, f.amount.expr, `${p}.amount.expr`);
      break;
    default: break;
  }
}

/** Days to resolve relative limits on: a month's end, a leap day and an ordinary one, so "+1m" against "+30d" is judged fairly. */
const SOME_DAYS = ["2027-01-31", "2027-03-01", "2028-02-29", "2027-06-15"];
/** The longest set range whose days are looked at one by one. */
const DAYS_LOOKED_AT = 366;

/** A date question's limits: real dates, the right way round, with at least one day left to pick. */
function checkDate(ctx: Ctx, f: Extract<Field, { type: "date" }>, p: string) {
  const name = blockName(f);
  const real = (v: string | undefined) => v === undefined || isRelativeDate(v) || dayNumber(v) !== null;
  if (!real(f.min)) ctx.add("value", `${p}.min`, `The earliest date on ${name}, ${f.min}, isn't a real date.`);
  if (!real(f.max)) ctx.add("value", `${p}.max`, `The latest date on ${name}, ${f.max}, isn't a real date.`);
  f.blockedDates?.forEach((d, i) => { if (dayNumber(d) === null) ctx.add("value", `${p}.blockedDates[${i}]`, `${name} blocks ${d}, which isn't a real date.`, "warning"); });
  if (f.default !== undefined && dayNumber(f.default) === null) ctx.add("value", `${p}.default`, `The default on ${name} isn't a date. Write it as 2027-03-31.`);
  if (!real(f.min) || !real(f.max)) return;

  const weekdays = new Set(f.disabledWeekdays ?? []);
  if (weekdays.size === 7) return ctx.add("range", p, `${name} can't be answered: every day of the week is turned off.`);
  // Two set dates, or two counted from the visitor's day, can be told apart now. One of each depends on the day.
  if (f.min !== undefined && f.max !== undefined && isRelativeDate(f.min) === isRelativeDate(f.max)
    && SOME_DAYS.every((today) => resolveDate(f.min!, today)! > resolveDate(f.max!, today)!)) {
    return ctx.add("range", p, `${name} can't be answered: its earliest date (${f.min}) is after its latest (${f.max}).`);
  }
  const set = (v: string | undefined) => (v === undefined || isRelativeDate(v) ? null : dayNumber(v));
  const [lo, hi] = [set(f.min), set(f.max)];
  const blocked = new Set(f.blockedDates ?? []);
  const free = (day: number) => !weekdays.has(weekday(day)) && !blocked.has(fromDayNumber(day));
  if (lo !== null && hi !== null && hi - lo < DAYS_LOOKED_AT && !Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).some(free)) {
    return ctx.add("range", p, `${name} can't be answered: every day from ${f.min} to ${f.max} is turned off.`);
  }
  const at = f.default === undefined ? null : dayNumber(f.default);
  if (at !== null && ((lo !== null && at < lo) || (hi !== null && at > hi) || !free(at))) ctx.add("range", `${p}.default`, `The default is a date visitors can't pick.`);
}

/** Questions the visitor can't answer when they're read-only (§4.4): a box they can't type in, or answers they can't pick. The rest always have an answer (a quantity), or ignore it. */
const LOCKS = new Set<Field["type"]>(["text", "textarea", "email", "phone", "url", "number", "date", "time", "choice", "checkbox", "rating", "consent"]);

/**
 * A required question the visitor has no way to answer, so they could never send the form: an error
 * when nobody could, a warning when it depends on how they came, what they answered (`sometimes`: it
 * only shows for some), or answers turned off for now.
 */
function checkAnswerable(ctx: Ctx, f: Field, p: string, sometimes: boolean) {
  const must = f.required === true || f.requiredWhen !== undefined;
  const severity: Severity = f.required && !sometimes ? "error" : "warning";
  if (f.type === "hidden") {
    if (!must) return;
    if ("const" in f.source) { if (!f.source.const.trim()) ctx.add("stuck", p, `${blockName(f)} is hidden, required and always empty, so nobody can send the form. Give it a value, or take Required off.`, severity); return; }
    if ("query" in f.source) ctx.add("stuck", p, `${blockName(f)} is hidden and required, so anyone whose link doesn't end in ?${f.source.query}=… can't send the form, and sees nothing to fix. Take Required off.`, "warning");
    else if (f.source.page === "referrer") ctx.add("stuck", p, `${blockName(f)} is hidden and required, so anyone who didn't follow a link to the page can't send the form, and sees nothing to fix. Take Required off.`, "warning");
    return;
  }
  if (must && f.readOnly && LOCKS.has(f.type) && !hasDefault(f)) {
    const [locked, unlock] = f.type === "choice" || f.type === "checkbox" || f.type === "consent" || f.type === "rating" ? ["be changed", "let people answer it"] : ["be typed in", "let people type in it"];
    if (f.prefill && f.type !== "consent") ctx.add("stuck", p, `${blockName(f)} is required and can't ${locked}, so anyone whose link doesn't fill it in (?${f.prefill.param}=…) can't send the form. Take Required off, or ${unlock}.`, "warning");
    else ctx.add("stuck", p, `${blockName(f)} is required, but it's empty and can't ${locked}, so nobody can send the form. ${f.type === "consent" ? `Take Required off, or ${unlock}.` : `Take Required off, ${unlock}, or give it a default.`}`, severity);
  }
  if (f.type === "choice") {
    const on = f.options.filter((o) => !o.disabled).length + (f.other ? 1 : 0);
    if (on === f.options.length + (f.other ? 1 : 0)) return;
    if (must && on === 0) ctx.add("stuck", p, `${blockName(f)} is required, but all its answers are turned off, so nobody can send the form.`, "warning");
    else if (f.multiple && f.minSelected !== undefined && on > 0 && f.minSelected > on && f.minSelected <= f.options.length + (f.other ? 1 : 0)) ctx.add("stuck", `${p}.minSelected`, `${blockName(f)} asks for at least ${f.minSelected} answers, but only ${on} ${on === 1 ? "is" : "are"} turned on.`, "warning");
  }
}
/** Whether it starts with an answer. A box that starts unticked doesn't. */
const hasDefault = (f: Field) => "default" in f && f.default !== undefined && f.default !== false && String(f.default).trim() !== "";

function checkMoney(ctx: Ctx, idx: FormIndex, def: FormDefinition, all: ReturnType<typeof blocksOf>) {
  const currency = currencyOf(def);
  const decimals = currencyDecimals(currency);
  const precise = (value: number, path: string, what: string) => {
    if (decimalsOf(value) > decimals) ctx.add("price_precision", path, `${what} has more decimal places than ${currency} allows (${decimals === 0 ? "none" : `at most ${decimals}`}).`);
  };
  for (const { block: b, path } of all) {
    if (b.kind !== "field") continue;
    for (const pr of fieldPrices(b)) precise(pr.value, `${path}.${pr.path}`, `A price on ${quoted(b.label || b.key)}`);
    if ((b.type === "number" || b.type === "quantity") && b.unitPrice !== undefined && (b.min === undefined ? b.type === "number" : b.min < 0)) {
      ctx.add("priced_number_min", `${path}.min`, `A priced number needs "min" of 0 or more, or a visitor could type a negative and lower the total.`);
    }
    if (isPricedField(b) && (b.type === "hidden" || b.prefill || b.readOnly)) {
      ctx.add("visitor_price", path, `Visitors can change prefilled, hidden or read-only values, so they shouldn't set a price.`, "warning");
    }
  }
  // Prefill fills an answer in as the page loads. If that answer shows or hides other questions,
  // the form changes size before the visitor touches it, and the page below moves (§10.4).
  const shown = new Set<string>();
  def.steps.forEach((s) => s.visibleWhen && conditionRefs(s.visibleWhen).fields.forEach((k) => shown.add(k)));
  for (const { block } of all) if (block.visibleWhen) conditionRefs(block.visibleWhen).fields.forEach((k) => shown.add(k));
  for (const { block: b, path } of all) {
    if (b.kind === "field" && b.prefill && shown.has(b.key)) {
      ctx.add("prefill_moves", `${path}.prefill`, `"${b.key}" shows or hides other questions, so filling it from the link moves the page as it loads. Prefill a question that doesn't change the form.`, "warning");
    }
  }
  if (def.minimum) precise(def.minimum.amount, "minimum.amount", "The minimum charge");
  def.charges?.forEach((a, i) => { if ("fixed" in a.amount) precise(a.amount.fixed, `charges[${i}].amount.fixed`, placeOf(def, `charges[${i}]`)); });
  const aside = def.presentation.summary;
  if (aside && !hasPrice(def)) ctx.add("no_price", "presentation.summary", `The price summary beside the form has nothing to add up: ${NOTHING_PRICED}. ${GIVE_A_PRICE}, or take the summary away.`);
  if (Array.isArray(aside?.lines)) aside.lines.forEach((l, i) => { if (!idx.fields.has(l) && !idx.lineIds.has(l)) ctx.add("unknown_reference", `presentation.summary.lines[${i}]`, `The price summary beside the form lists “${l}”, which isn't a priced question, a calculation added to the price or a charge.`); });

  // Payment field rules (§5.7)
  const payments = idx.fieldOrder.filter((f) => f.field.type === "payment");
  if (payments.length > 1) ctx.add("payment", payments[1]!.path, `A form can take one payment.`);
  const pay = payments[0];
  if (pay && idx.fieldOrder.some((f) => f.field.type === "booking")) ctx.add("payment", pay.path, `A form can't take a payment and book a time yet.`);
  if (pay && pay.field.type === "payment") {
    const after = idx.fieldOrder.filter((f) => f.order > pay.order);
    if (after.length) ctx.add("payment", pay.path, `The payment must be the last question; "${after[0]!.field.key}" comes after it.`);
    // Stripe's receipt and customer record need an address on every path that charges (§5.7).
    const chosen = pay.field.receiptEmailField;
    if (!billingEmailField(def)) {
      if (!chosen) ctx.add("payment", pay.path, `A form that takes payment needs a required email question for billing, so Stripe can send the receipt. It must come before the payment and show whenever the payment does.`);
      else if (idx.fields.get(chosen)?.field.type === "email") ctx.add("payment", `${pay.path}.receiptEmailField`, `"${idx.fields.get(chosen)!.field.label}" can't be the billing email. It must be required, come before the payment and show whenever the payment does.`);
    }
    if (def.steps[pay.stepIndex]!.visibleWhen) ctx.add("payment", `steps[${pay.stepIndex}].visibleWhen`, `The payment step can be hidden, so some paths would skip payment.`, "warning");
  }
}

/** Cal.com and Calendly book nobody without an email address (§4.5.3), and the form has no other way to say so. */
function checkBooking(ctx: Ctx, idx: FormIndex, def: FormDefinition) {
  const booking = idx.fieldOrder.find((f) => f.field.type === "booking");
  const gap = booking && bookingEmailGap(def);
  if (gap === "none") ctx.add("stuck", booking!.path, "A time can only be booked with an email address, and the form doesn't ask for one. Add an email question.");
  if (gap === "sometimes") ctx.add("stuck", booking!.path, "A time can only be booked with an email address, and some people could pick a time without giving one. Make the email question required, and show it whenever the booking shows.", "warning");
}

/** Parse untrusted input and check it. */
export function validateDefinition(input: unknown): Result<FormDefinition> {
  const parsed = FormDefinitionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, issues: zodIssues(parsed.error) };
  const issues = checkDefinition(parsed.data);
  return issues.some((i) => i.severity === "error") ? { ok: false, issues } : { ok: true, value: parsed.data, issues };
}

// ── Live config checks (§9) ──────────────────────────────────────────────────
const VISIBLE_TEXT = new Set(["label", "help", "placeholder", "body", "title", "description", "intro", "message", "nextLabel", "emptyText", "next", "back", "submit", "submitting"]);

/** Everything a visitor can read in the page (not keys, types or ids). */
function bakedText(def: FormDefinition): string {
  const out: string[] = [];
  const walk = (o: unknown, key = ""): void => {
    if (typeof o === "string") { if (VISIBLE_TEXT.has(key)) out.push(o); return; }
    if (Array.isArray(o)) { o.forEach((x) => walk(x, key)); return; }
    if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) walk(v, key === "messages" ? "message" : k);
  };
  walk({ steps: def.steps, endings: def.endings, presentation: def.presentation, messages: def.messages });
  return out.join(" \n ");
}

/** Said where a payment has no Stripe account chosen: beside the live settings, and when the form is published. */
export const PAYMENT_ACCOUNT = "This form can't take a payment until you choose its Stripe account under Payments.";

/** A moment anyone can tell: a day, a time and its offset from UTC. Anything else never opens, closes or ends anything. */
const isMoment = (s: string) => z.iso.datetime({ offset: true }).safeParse(s).success;

export function checkLive(live: LiveConfig, def: FormDefinition): Issue[] {
  const ctx = new Ctx();
  const idx = buildIndex(def);
  const any: Scope = { kind: "anything" };
  const cond = (c: Condition | undefined, path: string) => c && checkCondition(ctx, idx, def, c, path, any);
  const fieldOfType = (key: string | undefined, type: Field["type"], path: string, what: string) => {
    if (key && idx.fields.get(key)?.field.type !== type) ctx.add("live_reference", path, `"${key}" isn't ${what}.`);
  };

  if (live.formId !== def.id) ctx.add("live_reference", "formId", `Live config is for ${live.formId}, the form is ${def.id}.`);

  const moment = (v: string | undefined, path: string, what: string) => {
    if (v !== undefined && !isMoment(v)) ctx.add("value", path, `${what} is "${v}", which isn't a date and time, so it would do nothing. Write it like 2027-03-31T17:00:00+11:00.`);
  };
  // Each is found by its id when it's sent (§9.3), so two with one id would both go where the first does.
  for (const kind of ["notifications", "confirmations", "integrations"] as const) {
    live[kind]?.forEach((x: { id: string }, i) => {
      if (live[kind]!.findIndex((y: { id: string }) => y.id === x.id) !== i) ctx.add("duplicate", `${kind}[${i}].id`, `Two ${{ notifications: "alerts", confirmations: "thank-you emails", integrations: "connected apps" }[kind]} have the id "${x.id}", so what's for one could go to the other. Give each its own.`);
    });
  }

  moment(live.status?.opensAt, "status.opensAt", "The opening time");
  moment(live.status?.closesAt, "status.closesAt", "The closing time");
  const { opensAt, closesAt } = live.status ?? {};
  if (opensAt && closesAt && Date.parse(closesAt) <= Date.parse(opensAt)) ctx.add("range", "status.closesAt", `The form closes before it opens (it closes ${closesAt} and opens ${opensAt}), so nobody could send it.`);

  live.notifications?.forEach((n, i) => {
    const p = `notifications[${i}]`;
    const who = n.channel.type === "slack" ? n.channel.mention : undefined;
    if (who !== undefined && !slackMention(who)) ctx.add("value", `${p}.channel.mention`, `Slack wouldn't tell "${who}". Use channel, here, or someone's member ID from their Slack profile (it starts with U).`);
    cond(n.when, `${p}.when`);
    if (n.channel.type === "email") fieldOfType(n.channel.replyToField, "email", `${p}.channel.replyToField`, "an email question");
    if (Array.isArray(n.include)) n.include.forEach((k, ki) => { if (!idx.fields.has(k)) ctx.add("live_reference", `${p}.include[${ki}]`, `There's no question "${k}".`); });
    checkText(ctx, idx, def, n.title, `${p}.title`, any);
  });
  live.confirmations?.forEach((c, i) => {
    const p = `confirmations[${i}]`;
    fieldOfType(c.toField, "email", `${p}.toField`, "an email question");
    cond(c.when, `${p}.when`);
    checkText(ctx, idx, def, c.subject, `${p}.subject`, any);
    checkText(ctx, idx, def, c.body, `${p}.body`, any, true);
  });

  const source = (s: Source, path: string): void => {
    if ("field" in s) { if (!idx.fields.has(s.field.replace(/__other$/, ""))) ctx.add("live_reference", `${path}.field`, `There's no question "${s.field}".`); }
    else if ("variable" in s) { if (!idx.variables.has(s.variable)) ctx.add("live_reference", `${path}.variable`, `There's no variable "${s.variable}".`); }
    else if ("pricing" in s) { if (!hasPrice(def)) ctx.add("no_price", path, `A connected app sends the ${s.pricing}, but ${NOTHING_PRICED}.`); }
    else if ("template" in s) checkText(ctx, idx, def, s.template, `${path}.template`, any);
  };
  live.integrations?.forEach((g, i) => {
    cond(g.when, `integrations[${i}].when`);
    const action = INTEGRATION_ACTION[g.provider];
    if (action && g.action !== action) ctx.add("value", `integrations[${i}].action`, `${appName(g.provider)} can't do "${g.action}". What it does is "${action}".`);
    g.mapping.forEach((m, mi) => {
      const path = `integrations[${i}].mapping[${mi}]`;
      source(m.source, `${path}.source`);
      const unsent = unsentMapping(g.provider, m);
      if (unsent) ctx.add("live_reference", path, unsent);
    });
    const tagsFrom = g.options.tagsFrom;
    if (tagsFrom !== undefined && TAGS_BY_ANSWER.has(g.provider) && (typeof tagsFrom !== "string" || idx.fields.get(tagsFrom)?.field.type !== "choice")) ctx.add("live_reference", `integrations[${i}].options.tagsFrom`, `"${String(tagsFrom)}" isn't a multiple-choice question, so ${appName(g.provider)} has no answers to tag people by.`);
  });
  ctx.issues.push(...optInIssues(live, def), ...crmIssues(live, def));

  // Coupons are secret and live (§9.5): never in the page.
  // Harmless meanwhile (a code only counts on a form that takes them), and normal while the box waits in a draft.
  if (live.coupons?.length && !takesCodes(def)) ctx.add("live_reference", "coupons", "The codes work once the form on the page has a box for them: add a Discount code to the form, then update the page.", "warning");
  const page = bakedText(def).toUpperCase();
  const codes = new Set<string>();
  live.coupons?.forEach((c, i) => {
    const code = c.code.toUpperCase();
    if (codes.has(code)) ctx.add("duplicate", `coupons[${i}].code`, `Code "${c.code}" is listed twice.`);
    codes.add(code);
    moment(c.expiresAt, `coupons[${i}].expiresAt`, `The end of code "${c.code}"`);
    if (c.kind === "percent" && c.value > 100) ctx.add("value", `coupons[${i}].value`, `A percentage can't be over 100.`);
    if (new RegExp(`\\b${code.replace(/[^A-Z0-9]/g, "\\$&")}\\b`).test(page)) ctx.add("coupon_leak", `coupons[${i}].code`, `"${c.code}" appears in the form's own text, so anyone can see it. Codes belong in settings only.`);
  });

  const endingIds = new Set(def.endings.map((e) => e.id));
  for (const key of Object.keys(live.redirects ?? {})) if (key !== "*" && !endingIds.has(key)) ctx.add("live_reference", `redirects.${key}`, `There's no ending "${key}".`);
  for (const [key, r] of Object.entries(live.redirects ?? {})) r.appendAnswers?.forEach((k, ki) => {
    const type = idx.fields.get(k.replace(/__other$/, ""))?.field.type;
    const why = !type ? `There's no question "${k}" to add to the address.` : type === "file" || type === "payment" || type === "booking" ? `"${k}" is a ${type}, which can't go in a web address. Take it out.` : null;
    if (why) ctx.add("live_reference", `redirects.${key}.appendAnswers[${ki}]`, why);
  });

  if (live.partials) fieldOfType(live.partials.requireConsent, "consent", "partials.requireConsent", "a consent question");
  const bookings = idx.fieldOrder.filter((f) => f.field.type === "booking");
  if (bookings.length > 1) ctx.add("value", bookings[1]!.path, `A form can book one time.`);
  // A booking question with no calendar named is the server's to judge: it books in the site's only
  // calendar when that has one event type, and otherwise says to choose one (apps/api booking.ts).
  live.booking?.routes?.forEach((rt, i) => cond(rt.when, `booking.routes[${i}].when`));
  // Only a warning: the account is chosen in these settings, and everything else must save without it.
  // Starting to take payments without one is refused when the form is published (apps/api revisions.ts).
  const hasPayment = idx.fieldOrder.some((f) => f.field.type === "payment");
  if (hasPayment && !live.payments) ctx.add("payment", "payments", PAYMENT_ACCOUNT, "warning");
  if (!hasPayment && live.payments) ctx.add("payment", "payments", `The Stripe account is used once the form on the page takes a payment: add a Payment to the form, then update the page.`, "warning");

  return ctx.issues;
}

/** What a problem is about, wherever its alert, email or app now sits in its list. */
const sameProblem = (live: LiveConfig, i: Issue) => {
  const lists = live as unknown as Record<string, { id?: string }[] | undefined>;
  const path = i.path.replace(/^(notifications|confirmations|integrations)\[(\d+)\]/, (_, list: string, n: string) => `${list}[${lists[list]?.[Number(n)]?.id}]`).replace(/\[\d+\]/g, "[]");
  return `${i.code} ${path} ${i.message}`;
};

/**
 * Checks live settings about to be saved. `saved` is what's there now: a problem it already has
 * only warns, as the form may have changed since (a question deleted, then published), and the
 * owner must still be able to save everything else. Only a problem this save brings is refused.
 */
export function validateLive(input: unknown, def: FormDefinition, saved?: unknown): Result<LiveConfig> {
  const parsed = LiveConfigSchema.safeParse(input);
  if (!parsed.success) return { ok: false, issues: zodIssues(parsed.error) };
  const before = saved === undefined ? undefined : LiveConfigSchema.safeParse(saved).data;
  const known = new Set(before ? checkLive(before, def).map((i) => sameProblem(before, i)) : []);
  const issues = checkLive(parsed.data, def).map((i): Issue => (i.severity === "error" && known.has(sameProblem(parsed.data, i)) ? { ...i, severity: "warning" } : i));
  return issues.some((i) => i.severity === "error") ? { ok: false, issues } : { ok: true, value: parsed.data, issues };
}

// ── Features and plans (§4.9, §13.2) ─────────────────────────────────────────
// What each plan includes is defined once, in plans.ts.
export { type Plan, planIncludes } from "./plans.ts";

export function deriveFeatures(def: FormDefinition): FeatureFlag[] {
  const flags = new Set<FeatureFlag>();
  const all = blocksOf(def);
  if (def.steps.length > 1) flags.add("steps");
  if (def.steps.some((s) => s.visibleWhen) || def.endings.some((e) => e.when) || all.some(({ block: b }) => b.visibleWhen || (b.kind === "field" && b.requiredWhen))) flags.add("logic");
  if (def.steps.some((s) => s.checks?.length)) flags.add("checks");
  if (all.some(({ block: b }) => b.kind === "field" && b.type === "file")) flags.add("files");
  if (all.some(({ block: b }) => b.kind === "field" && isPricedField(b)) || depositOf(def)) flags.add("priced");
  if (all.some(({ block: b }) => b.kind === "field" && b.type === "payment")) flags.add("payment");
  if (takesCodes(def)) flags.add("coupons");
  const payExpr = all.some(({ block: b }) => b.kind === "field" && b.type === "payment" && "expr" in b.amount);
  // Tax and a minimum do nothing until something has a price (§5.2), so on their own they need no plan.
  const extras = hasPrice(def) && (def.tax || def.minimum);
  if (def.variables?.length || def.charges?.length || extras || payExpr) flags.add("calculations");
  if (all.some(({ block: b }) => b.kind === "content" && b.type === "summary") || def.presentation.summary) flags.add("summary");
  if (def.presentation.mode === "conversational") flags.add("conversational");
  if (def.presentation.saveResume) flags.add("save-resume");
  if (all.some(({ block: b }) => b.kind === "field" && b.type === "booking")) flags.add("booking");
  return [...flags].sort();
}

export function requiredPlan(features: Iterable<FeatureFlag>): Plan {
  let plan: Plan = "free";
  for (const f of features) plan = higherPlan(plan, FEATURE_PLAN[f]);
  return plan;
}

// ── Live-config plan gates (§13.2) ───────────────────────────────────────────
const NEWSLETTERS = NEWSLETTER_PROVIDERS;

/**
 * The plan a live config needs, checked when it's saved (§13.2): one newsletter integration on
 * Free; Sheets, Notion, Airtable, webhooks, Zapier and Make from Starter; CRMs and booking from Pro.
 * Returns the plan and, for the builder, what pushed it there.
 */
export function requiredPlanForLive(live: LiveConfig): { plan: Plan; because: string[] } {
  let plan: Plan = "free";
  const because: string[] = [];
  const need = (p: Plan, why: string) => { plan = higherPlan(plan, p); if (p !== "free") because.push(why); };
  const integrations = live.integrations ?? [];
  const newsletters = integrations.filter((g) => NEWSLETTERS.has(g.provider));
  if (newsletters.length > FREE_NEWSLETTERS) need("starter", "more than one newsletter integration");
  for (const g of integrations) {
    if (STARTER_PROVIDERS.has(g.provider)) need("starter", appName(g.provider));
    else if (PRO_PROVIDERS.has(g.provider)) need("pro", appName(g.provider));
    else if (!NEWSLETTERS.has(g.provider)) need("starter", appName(g.provider));
  }
  if (live.booking) need(FEATURE_PLAN.booking, "booking");
  if (live.partials?.enabled) need(LIVE_PLAN.partials, "partial submissions");
  return { plan, because };
}

/**
 * Whether an integration is still sent on a plan, as after a downgrade (§13.3): what the plan doesn't
 * include is skipped and logged. On Free that's every newsletter but the first one on the form.
 */
export function integrationRuns(plan: Plan, live: Pick<LiveConfig, "integrations">, id: string): boolean {
  const g = live.integrations?.find((x) => x.id === id);
  if (!g) return false;
  if (!NEWSLETTERS.has(g.provider)) return can(plan, `integration:${g.provider}`);
  return planIncludes(plan, "starter") || (live.integrations ?? []).filter((x) => NEWSLETTERS.has(x.provider)).findIndex((x) => x.id === id) < FREE_NEWSLETTERS;
}

/**
 * The logic engine (§7): definition + answers → what shows, what's required, what's wrong,
 * the price and the ending. One pure function, run by the browser on every change and by the
 * server on every submission, so they can't disagree.
 *
 * It never reads the clock (only ctx.today), the locale, random numbers or the DOM (§7.9).
 */
import * as D from "./decimal.ts";
import type { BookingProvider } from "./apps.ts";
import type { Dec } from "./decimal.ts";
import { parseExpr, type ExprNode } from "./expr.ts";
import { charLength, dayNumber, fromDayNumber, isEmail, isPhone, isRelativeDate, matchesPattern, minutesOf, normaliseUrl, resolveDate, weekday } from "./formats.ts";
import { acceptsFile, fileLimitMB, MB } from "./files.ts";
import { currencyDecimals, OTHER_VALUE } from "./keys.ts";
import { currencyOf, hasPrice, paymentField, takesCodes } from "./money.ts";
import { honoursOptIn, KEEPS_PROFILES, subscribes } from "./opt-in.ts";
import type { Condition, Field, FormDefinition, LiveConfig, MessageKeys, Option, Step } from "./schema.ts";
import { allFields, placedFields, type PlacedField } from "./walk.ts";

// ── Public types (§7, §10.1) ─────────────────────────────────────────────────
export type MessageKey = (typeof MessageKeys)[number];
export interface FileRef { id: string; name: string; size: number; type: string }
export interface PaymentRef { provider: string; ref: string; amount: number; currency: string; status: "succeeded" }
/** A booked time (§4.5.3). `start` and `end` keep the offset the visitor saw the time in; `test` bookings were never made. */
export interface BookingRef { provider: BookingProvider; ref: string; start: string; end: string; eventType: string; meetingUrl?: string; test?: boolean }
export type AnswerValue = string | number | boolean | string[] | FileRef[] | PaymentRef | BookingRef;
export type Answers = Record<string, AnswerValue>;

export interface CouponResult { code: string; kind: "percent" | "fixed"; value: number; label: string }
export interface EvalContext {
  today: string;                 // YYYY-MM-DD in def.timezone
  coupon?: CouponResult;         // a code the server has accepted (§9.5)
  server?: boolean;              // the server is evaluating: relative date limits get a day's tolerance (§7.9)
  checkout?: boolean;            // checkout is how the payment gets paid: everything is checked except the payment itself (§11.5)
}

export interface FieldError { key: MessageKey | "check"; params?: Record<string, string | number> }

export interface PriceBreakdown {
  currency: string;
  lines: { id: string; label: string; amount: number }[];   // minor units
  subtotal: number; tax?: number; total: number; deposit?: number; balance?: number;
  coupon?: { code: string; amount: number };
}

export interface Evaluation {
  steps: { id: string; visible: boolean }[];
  path: string[];
  blocks: Record<string, { visible: boolean; required: boolean }>;
  effective: Answers;
  errors: Record<string, FieldError>;
  variables: Record<string, string>;
  pricing?: PriceBreakdown;
  payment?: { key: string; amount: number; currency: string };   // what the payment field will charge, minor units
  invalidExpressions: string[];
  ending: string;
  complete: boolean;
}

// ── Internals ────────────────────────────────────────────────────────────────
type Atom = Exclude<Condition, { all: unknown } | { any: unknown } | { not: unknown }>;
type Literal = Extract<Atom, { value: unknown }>["value"];
type Taint = { invalid: boolean };


const TEXTY = new Set(["text", "textarea", "email", "phone", "url", "hidden"]);
/** The longest answer a text question takes when it sets no `maxLength` (§4.4). */
export const DEFAULT_MAX_LENGTH = { text: 500, textarea: 5000 } as const;
const OTHER_MAX_LENGTH = 500;

const isFileRef = (v: unknown): v is FileRef =>
  typeof v === "object" && v !== null && typeof (v as FileRef).id === "string" && typeof (v as FileRef).name === "string"
  && Number.isSafeInteger((v as FileRef).size) && (v as FileRef).size >= 0 && typeof (v as FileRef).type === "string";
export const isPaymentRef = (v: unknown): v is PaymentRef =>
  typeof v === "object" && v !== null && (v as PaymentRef).status === "succeeded" && typeof (v as PaymentRef).ref === "string";
const isBookingRef = (v: unknown): v is BookingRef =>
  typeof v === "object" && v !== null && typeof (v as BookingRef).ref === "string" && typeof (v as BookingRef).start === "string";

/** No form needs a number answer beyond this; past it, money maths would leave whole cents (§7.11). */
export const MAX_NUMBER_ANSWER = 1e15;

/** A number answer: a JSON number, or a plain decimal string ("12", "-3.5"), within ±MAX_NUMBER_ANSWER. */
function toNumber(v: unknown): number | undefined | "bad" {
  let n: number;
  if (typeof v === "number") n = v;
  else if (typeof v === "string") {
    const t = v.trim();
    if (t === "") return undefined;
    if (!/^-?(\d+(\.\d+)?|\.\d+)$/.test(t)) return "bad";
    n = Number(t);
  } else return v === undefined || v === null ? undefined : "bad";
  return Number.isFinite(n) && Math.abs(n) <= MAX_NUMBER_ANSWER ? n : "bad";
}

/** Which rule a number broke goes with its error, so the message can say it (messages.ts). */
const WHOLE: FieldError = { key: "invalid_number", params: { rule: "whole" } };
/** "1,5" is a number to whoever typed it. */
const notANumber = (raw: unknown): FieldError => ({ key: "invalid_number", ...(typeof raw === "string" && /^\s*-?\d+,\d+\s*$/.test(raw) ? { params: { rule: "point" } } : {}) });
/** The allowed numbers either side of one that's off its steps, in exact decimals: `below` steps up from `lo`. At the top, the two below it. */
function closest(below: Dec, step: number, lo: number, hi: number | undefined): { low: number; high: number } {
  const at = (k: Dec) => Number(D.toString(D.add(D.fromNumber(lo), D.mul(k, D.fromNumber(step)))));
  const high = D.add(below, D.fromInt(1));
  if (hi !== undefined && at(high) > hi && at(D.sub(below, D.fromInt(1))) >= lo) return { low: at(D.sub(below, D.fromInt(1))), high: at(below) };
  return { low: at(below), high: at(high) };
}

/** Read an answer without falling through to Object.prototype (a key may be "constructor"). */
const own = (answers: Answers, key: string): unknown => (Object.hasOwn(answers, key) ? answers[key] : undefined);

const enabledOptions = (f: Extract<Field, { type: "choice" }>) => new Set(f.options.filter((o) => !o.disabled).map((o) => o.value));

class Run {
  readonly def: FormDefinition;
  readonly ctx: EvalContext;
  readonly currency: string;
  readonly decimals: number;
  /** Whether the form adds up a price at all (§5.2): something in it has one. */
  readonly priced: boolean;
  readonly placed = new Map<string, PlacedField>();
  readonly order: PlacedField[];
  /** Normalised answers for every field that has been walked and is visible. */
  readonly values = new Map<string, AnswerValue>();
  /** Problems found while normalising, e.g. "abc" in a number field. Reported only if the field is visible. */
  readonly parseErrors = new Map<string, FieldError>();
  readonly walked = new Set<string>();
  readonly visible = new Map<string, boolean>();
  readonly invalid = new Set<string>();
  readonly exprCache = new Map<string, ExprNode | null>();
  readonly varDefs: Map<string, NonNullable<FormDefinition["variables"]>[number]>;
  varFinal: Map<string, { value: Dec; invalid: boolean }> | null = null;
  readonly computing = new Set<string>();
  readonly answers: Answers;

  constructor(def: FormDefinition, answers: Answers, ctx: EvalContext) {
    this.def = def;
    this.ctx = ctx;
    this.answers = answers;
    this.currency = currencyOf(def);
    this.decimals = currencyDecimals(this.currency);
    this.priced = hasPrice(def);
    this.order = placedFields(def);
    for (const p of this.order) this.placed.set(p.field.key, p);
    this.varDefs = new Map((def.variables ?? []).map((v) => [v.name, v]));
  }

  // ── Answers ────────────────────────────────────────────────────────────────
  /** The field's answer after normalising, or undefined when unanswered (§6.1.1). */
  normalise(f: Field): { value?: AnswerValue; error?: FieldError } {
    let raw: unknown = own(this.answers, f.key);
    if (raw === undefined && "default" in f && f.default !== undefined) raw = f.default;
    if (f.type === "hidden" && "const" in f.source) raw = f.source.const; // a constant is never taken from the visitor

    if (TEXTY.has(f.type)) {
      if (typeof raw !== "string") return {};
      const t = raw.trim();
      if (t === "") return {};
      if (f.type === "url") return { value: normaliseUrl(t) ?? t };
      return { value: t };
    }
    switch (f.type) {
      case "number": case "rating": {
        const n = toNumber(raw);
        if (n === "bad") return { error: notANumber(raw) };
        return n === undefined ? {} : { value: n };
      }
      case "quantity": {
        const fallback = f.default ?? f.min ?? 0;
        const n = toNumber(raw);
        if (n === "bad") return { value: fallback, error: notANumber(raw) };
        if (typeof n === "number" && !Number.isInteger(n)) return { value: fallback, error: WHOLE };
        return { value: n ?? fallback };
      }
      case "checkbox": case "consent":
        return { value: raw === true };
      case "choice": {
        const allowed = enabledOptions(f);
        if (f.other) allowed.add(OTHER_VALUE);
        if (f.multiple) {
          const list = Array.isArray(raw) ? raw : typeof raw === "string" && raw !== "" ? [raw] : [];
          const picked = new Set(list.filter((x): x is string => typeof x === "string" && allowed.has(x)));
          const ordered = [...f.options.map((o) => o.value), ...(f.other ? [OTHER_VALUE] : [])].filter((v) => picked.has(v));
          return { value: ordered };
        }
        return typeof raw === "string" && allowed.has(raw) ? { value: raw } : {};
      }
      case "date": {
        if (typeof raw !== "string" || raw.trim() === "") return {};
        return dayNumber(raw.trim()) === null ? { error: { key: "invalid_date" } } : { value: raw.trim() };
      }
      case "time": {
        if (typeof raw !== "string" || raw.trim() === "") return {};
        return minutesOf(raw.trim()) === null ? { error: { key: "invalid_date" } } : { value: raw.trim() };
      }
      case "file":
        return { value: Array.isArray(raw) ? raw.filter(isFileRef) : [] };
      case "payment":
        return isPaymentRef(raw) ? { value: raw } : {};
      case "booking":
        if (typeof raw === "string" && raw.trim() !== "") return { value: raw.trim() };
        return isBookingRef(raw) ? { value: raw } : {};
      default:
        return {};
    }
  }

  /** The "Something else" text, when the choice is visible and "other" is picked. */
  otherText(f: Field): string | undefined {
    if (f.type !== "choice" || !f.other) return undefined;
    const v = this.values.get(f.key);
    const picked = Array.isArray(v) ? (v as unknown[]).includes(OTHER_VALUE) : v === OTHER_VALUE;
    const raw = own(this.answers, `${f.key}__other`);
    return picked && typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;
  }

  /** The effective value of a key (field or `<key>__other`), or undefined when unanswered or ineffective. */
  read(key: string): { field: Field | "other-text"; value: AnswerValue | undefined } | null {
    const p = this.placed.get(key);
    if (p) {
      const v = this.walked.has(key) ? this.values.get(key) : undefined;
      return { field: p.field, value: v };
    }
    if (key.endsWith("__other")) {
      const base = this.placed.get(key.slice(0, -"__other".length));
      if (base && this.walked.has(base.field.key)) return { field: "other-text", value: this.otherText(base.field) };
      if (base) return { field: "other-text", value: undefined };
    }
    return null;
  }

  // ── Conditions (§6.1) ──────────────────────────────────────────────────────
  cond(c: Condition | undefined): boolean {
    if (c === undefined) return true;
    if ("all" in c) return c.all.every((x) => this.cond(x));
    if ("any" in c) return c.any.some((x) => this.cond(x));
    if ("not" in c) return !this.cond(c.not);
    return this.atom(c);
  }

  private atom(a: Atom): boolean {
    if ("variable" in a) return numericOp(this.variable(a.variable, { invalid: false }), a.op, a.value);
    if ("pricing" in a) {
      const p = this.pricing();
      if (!p) return false;
      const minor = a.pricing === "deposit" ? p.deposit ?? p.total : p[a.pricing];
      return numericOp(D.fromMinor(minor, this.decimals), a.op, a.value);
    }
    const r = this.read(a.field);
    const answered = r !== null && hasValue(r.value);
    if (a.op === "answered") return answered;
    if (a.op === "empty") return !answered;
    if (!answered || !r || !("value" in a)) return false; // §6.1.2: every other operator is false when unanswered or ineffective
    return fieldOp(r.field, r.value!, a.op, a.value, this.ctx.today);
  }

  // ── Expressions (§6.6, §7.7) ───────────────────────────────────────────────
  parse(src: string): ExprNode | null {
    if (!this.exprCache.has(src)) {
      try { this.exprCache.set(src, parseExpr(src)); } catch { this.exprCache.set(src, null); }
    }
    return this.exprCache.get(src)!;
  }

  /** Evaluate an expression. Division by zero or a broken expression sets taint.invalid and reads as 0. */
  expr(src: string, taint: Taint): Dec {
    const node = this.parse(src);
    if (!node) { taint.invalid = true; return D.ZERO; }
    return this.node(node, taint);
  }

  private node(n: ExprNode, taint: Taint): Dec {
    switch (n.kind) {
      case "num": return D.parseDec(n.value) ?? D.ZERO;
      case "str": return D.ZERO;
      case "neg": return D.neg(this.node(n.arg, taint));
      case "ref":
        if (this.varDefs.has(n.key)) return this.variable(n.key, taint);
        return this.numeric(n.key);
      case "bin": {
        const l = this.node(n.left, taint);
        const r = this.node(n.right, taint);
        if (n.op === "+") return D.add(l, r);
        if (n.op === "-") return D.sub(l, r);
        if (n.op === "*") return D.mul(l, r);
        const q = D.div(l, r);
        if (q === null) { taint.invalid = true; return D.ZERO; }
        return q;
      }
      case "call": return this.call(n, taint);
    }
  }

  private call(n: Extract<ExprNode, { kind: "call" }>, taint: Taint): Dec {
    const arg = (i: number) => this.node(n.args[i]!, taint);
    const keyArg = () => (n.args[0]?.kind === "ref" ? n.args[0].key : "");
    switch (n.fn) {
      case "round": {
        const dp = n.args[1] ? Number(D.toString(D.round(arg(1)))) : 0;
        return D.round(arg(0), dp);
      }
      case "floor": return D.floor(arg(0));
      case "ceil": return D.ceil(arg(0));
      case "abs": return D.abs(arg(0));
      case "min": return n.args.map((_, i) => arg(i)).reduce(D.min);
      case "max": return n.args.map((_, i) => arg(i)).reduce(D.max);
      case "sum": return n.args.map((_, i) => arg(i)).reduce(D.add, D.ZERO);
      case "if": return arg(0) !== D.ZERO ? arg(1) : arg(2);
      case "price": {
        const p = this.placed.get(keyArg());
        return p ? this.fieldPrice(p.field)?.amount ?? D.ZERO : D.ZERO;
      }
      case "count": {
        const r = this.read(keyArg());
        const v = r?.value;
        if (Array.isArray(v)) return D.fromInt(v.length);
        if (typeof v === "number") return D.fromNumber(v);
        return hasValue(v) && v !== false ? D.ONE : D.ZERO;
      }
      case "selected": {
        const v = this.read(keyArg())?.value;
        const want = n.args[1]?.kind === "str" ? n.args[1].value : "";
        return (Array.isArray(v) ? (v as unknown[]).includes(want) : v === want) ? D.ONE : D.ZERO;
      }
      case "answered": return hasValue(this.read(keyArg())?.value) ? D.ONE : D.ZERO;
      case "days": {
        const v = this.read(keyArg())?.value;
        const day = typeof v === "string" ? dayNumber(v) : null;
        const today = dayNumber(this.ctx.today);
        return day === null || today === null ? D.ZERO : D.fromInt(day - today);
      }
    }
  }

  /** A bare key in an expression: a number, quantity or rating's effective value, else 0. */
  private numeric(key: string): Dec {
    const v = this.read(key)?.value;
    return typeof v === "number" ? D.fromNumber(v) : D.ZERO;
  }

  /** A variable's value (§6.6). Its `when` false means 0. A cycle or bad expression is invalid and reads 0. */
  variable(name: string, taint: Taint): Dec {
    const done = this.varFinal?.get(name);
    if (done) { if (done.invalid) taint.invalid = true; return done.value; }
    const v = this.varDefs.get(name);
    if (!v || this.computing.has(name)) { taint.invalid = true; this.invalid.add(name); return D.ZERO; }
    this.computing.add(name);
    try {
      if (!this.cond(v.when)) return D.ZERO;
      const own: Taint = { invalid: false };
      const value = this.expr(v.expr, own);
      if (own.invalid) { this.invalid.add(name); taint.invalid = true; return D.ZERO; }
      return value;
    } finally {
      this.computing.delete(name);
    }
  }

  // ── Money (§5.4) ───────────────────────────────────────────────────────────
  /** A field's priced contribution (§5.4 step 1), rounded to minor units, or null when it adds nothing. */
  fieldPrice(f: Field): { amount: Dec; label: string } | null {
    const v = this.read(f.key)?.value;
    if (v === undefined) return null;
    const money = (n: number) => D.fromNumber(n);
    const name = f.dataLabel ?? f.label;
    let amount: Dec | null = null;
    let label = name;
    if (f.type === "choice") {
      const picked = new Set(Array.isArray(v) ? (v as string[]) : [v as string]);
      const priced = f.options.filter((o): o is Option & { price: number } => picked.has(o.value) && o.price !== undefined);
      if (priced.length === 0) return null;
      amount = priced.reduce((s, o) => D.add(s, money(o.price)), D.ZERO);
      label = priced.map((o) => o.label).join(", ");
    } else if (f.type === "checkbox" && f.price !== undefined && v === true) {
      amount = money(f.price);
    } else if ((f.type === "quantity" || f.type === "number") && f.unitPrice !== undefined && typeof v === "number") {
      amount = D.mul(money(f.unitPrice), D.fromNumber(v));
      label = `${name} × ${v}`;
    }
    if (amount === null) return null;
    return { amount: D.round(amount, this.decimals), label };
  }

  private pricingTainted = false;
  private pricingRunning = false;
  private pricingLoops = false;

  /** The price (§5.4). A price rule that reads the price is a cycle (§6.2): it reads as false and the form can't be sent. */
  pricing(): PriceBreakdown | undefined {
    if (this.pricingRunning) { this.pricingLoops = true; return undefined; }
    this.pricingRunning = true;
    try { return this.workOutPrice(); } finally { this.pricingRunning = false; }
  }

  private workOutPrice(): PriceBreakdown | undefined {
    if (!this.priced) return undefined;
    const def = this.def;
    const dp = this.decimals;
    const r = (x: Dec) => D.round(x, dp);
    const minor = (x: Dec) => D.toMinor(x, dp);
    const lines: { id: string; label: string; amount: Dec }[] = [];
    const taint: Taint = { invalid: false };
    const expr = (id: string, src: string) => {
      const t: Taint = { invalid: false };
      const v = this.expr(src, t);
      if (t.invalid) { this.invalid.add(id); taint.invalid = true; }
      return v;
    };

    // 1. Lines: every priced answer in document order, then the calculations added to the price.
    for (const p of this.order) {
      const fp = this.fieldPrice(p.field);
      if (fp && fp.amount !== D.ZERO) lines.push({ id: p.field.key, label: fp.label, amount: fp.amount });
    }
    for (const v of def.variables ?? []) {
      if (!v.addToPrice) continue;
      const t: Taint = { invalid: false };
      const amount = r(this.variable(v.name, t));
      if (t.invalid) { this.invalid.add(v.name); taint.invalid = true; }
      if (amount !== D.ZERO) lines.push({ id: v.name, label: v.label ?? v.name, amount });
    }
    // 2. Subtotal.
    const subtotal = lines.reduce((s, l) => D.add(s, l.amount), D.ZERO);
    // 3. Charges and discounts, each on the subtotal.
    let running = subtotal;
    for (const a of def.charges ?? []) {
      if (!this.cond(a.when)) continue;
      const raw = "percent" in a.amount ? D.div(D.mul(subtotal, D.fromNumber(a.amount.percent)), D.fromInt(100))!
        : "fixed" in a.amount ? D.fromNumber(a.amount.fixed) : expr(a.id, a.amount.expr);
      const size = D.max(D.ZERO, raw); // an expression below 0 adds nothing; `kind` decides the sign
      const amount = r(a.kind === "discount" ? D.neg(size) : size);
      if (amount === D.ZERO) continue;
      lines.push({ id: a.id, label: a.label, amount });
      running = D.add(running, amount);
    }
    // 4. Coupon, on the subtotal, never below zero.
    let coupon: { code: string; amount: number } | undefined;
    const c = this.ctx.coupon;
    if (c && takesCodes(def)) {
      const asked = c.kind === "percent" ? D.div(D.mul(subtotal, D.fromNumber(c.value)), D.fromInt(100))! : D.fromNumber(c.value);
      const off = D.min(r(asked), D.max(D.ZERO, running)); // never more than what's left, so the lines add up
      if (off > D.ZERO) {
        lines.push({ id: "coupon", label: c.label, amount: D.neg(off) });
        running = D.sub(running, off);
        coupon = { code: c.code, amount: -minor(off) };
      }
    }
    // 5. Pre-tax total, floored at 0.
    let preTax = D.max(D.ZERO, running);
    // 6. Minimum charge (only once something is priced).
    if (def.minimum && subtotal > D.ZERO) {
      const floor = r(D.fromNumber(def.minimum.amount));
      if (preTax < floor) {
        lines.push({ id: "minimum", label: def.minimum.label, amount: D.sub(floor, preTax) });
        preTax = floor;
      }
    }
    // 7–8. Tax and total.
    let tax: Dec | undefined;
    let total = preTax;
    if (def.tax) {
      const pct = D.fromNumber(def.tax.percent);
      if (def.tax.inclusive) tax = r(D.div(D.mul(preTax, pct), D.add(D.fromInt(100), pct))!);
      else { tax = r(D.div(D.mul(preTax, pct), D.fromInt(100))!); total = D.add(preTax, tax); }
    }
    // 9–10. Deposit and balance: what the payment takes now, when it takes part of the total (§5.7).
    let deposit: Dec | undefined;
    const pay = paymentField(def)?.amount;
    const dep = pay && "from" in pay ? pay.deposit : undefined;
    if (dep) {
      deposit = "percent" in dep
        ? r(D.div(D.mul(total, D.fromNumber(dep.percent)), D.fromInt(100))!)
        : D.min(r(D.fromNumber(dep.fixed)), total);
    }

    const out = [subtotal, total, ...lines.map((l) => l.amount)].map(minor);
    if (out.some((n) => !Number.isSafeInteger(n))) taint.invalid = true; // too big to charge exactly
    this.pricingTainted = taint.invalid;
    return {
      currency: this.currency,
      lines: lines.map((l) => ({ id: l.id, label: l.label, amount: minor(l.amount) })),
      subtotal: minor(subtotal),
      ...(tax !== undefined ? { tax: minor(tax) } : {}),
      total: minor(total),
      ...(deposit !== undefined ? { deposit: minor(deposit), balance: minor(D.sub(total, deposit)) } : {}),
      ...(coupon ? { coupon } : {}),
    };
  }

  get pricingInvalid() { return this.pricingTainted || this.pricingLoops; }

  /** What the payment field charges, in minor units (§5.7). */
  paymentAmount(f: Extract<Field, { type: "payment" }>, p: PriceBreakdown | undefined): { amount: number; invalid: boolean } {
    if ("fixed" in f.amount) return { amount: D.toMinor(D.round(D.fromNumber(f.amount.fixed), this.decimals), this.decimals), invalid: false };
    if ("from" in f.amount) {
      const amount = f.amount.deposit ? p?.deposit ?? p?.total ?? 0 : p?.total ?? 0;
      return { amount, invalid: false };
    }
    const t: Taint = { invalid: false };
    const v = this.expr(f.amount.expr, t);
    if (t.invalid) this.invalid.add(f.key);
    return { amount: Math.max(0, D.toMinor(D.round(v, this.decimals), this.decimals)), invalid: t.invalid };
  }

  // ── Validation (§7.4, §7.5) ────────────────────────────────────────────────
  validate(f: Field, required: boolean, payment?: { amount: number; currency: string }): FieldError | null {
    const v = this.values.get(f.key);
    const msg = (key: MessageKey, params?: Record<string, string | number>): FieldError => ({ key, ...(params ? { params } : {}) });

    // 1. Required.
    if (f.type === "payment") {
      if (!required) return null;
      if (v === undefined) return msg("payment_required");
      const ref = v as PaymentRef;
      const covers = ref.currency.toUpperCase() === (payment?.currency ?? "").toUpperCase() && ref.amount >= (payment?.amount ?? 0);
      return covers ? null : msg("price_changed");
    }
    const filled = (f.type === "checkbox" || f.type === "consent") ? v === true : hasValue(v);
    if (!filled) {
      const parse = this.parseErrors.get(f.key);
      if (parse) return parse;
      return required ? msg("required") : null;
    }
    const parse = this.parseErrors.get(f.key);
    if (parse) return parse;

    // 2. Format, then 3. constraints.
    switch (f.type) {
      case "email": return isEmail(v as string) ? null : msg("invalid_email");
      case "phone": return isPhone(v as string) ? null : msg("invalid_phone");
      case "url": return normaliseUrl(v as string) ? null : msg("invalid_url");
      case "text": case "textarea": {
        const s = v as string;
        if (f.type === "text" && f.pattern && !matchesPattern(f.pattern, s)) return msg("pattern");
        const len = charLength(s);
        if (f.minLength !== undefined && len < f.minLength) return msg("too_short", { min: f.minLength });
        const maxLength = f.maxLength ?? DEFAULT_MAX_LENGTH[f.type];
        if (len > maxLength) return msg("too_long", { max: maxLength });
        return null;
      }
      case "number": case "quantity": case "rating": {
        const n = v as number;
        const lo = f.type === "rating" ? f.min ?? 1 : f.type === "quantity" ? f.min ?? 0 : f.min;
        const hi = f.max;
        const integer = f.type !== "number" || f.integer === true;
        if (integer && !Number.isInteger(n)) return WHOLE;
        if (lo !== undefined && n < lo) return msg("too_small", { min: lo });
        if (hi !== undefined && n > hi) return msg("too_large", { max: hi });
        const step = f.type === "rating" ? undefined : f.step;
        if (step !== undefined) {
          const off = D.sub(D.fromNumber(n), D.fromNumber(lo ?? 0));
          const q = D.div(off, D.fromNumber(step));   // null for a step too small to count in, which publishing refuses
          if (q !== null && D.floor(q) !== q) return msg("invalid_number", { rule: "step", step, ...closest(D.floor(q), step, lo ?? 0, hi) });
        }
        return null;
      }
      case "choice": {
        const count = Array.isArray(v) ? v.length : 1;
        if (f.multiple && f.minSelected !== undefined && count < f.minSelected) return msg("too_few", { min: f.minSelected });
        if (f.multiple && f.maxSelected !== undefined && count > f.maxSelected) return msg("too_many", { max: f.maxSelected });
        return null;
      }
      case "date": {
        const day = dayNumber(v as string)!;
        const slack = this.ctx.server ? 1 : 0;
        if (f.min !== undefined) {
          const lo = resolveDate(f.min, this.ctx.today);
          if (lo !== null && day < lo - (isRelativeDate(f.min) ? slack : 0)) return msg("date_too_early", { min: fromDayNumber(lo) });
        }
        if (f.max !== undefined) {
          const hi = resolveDate(f.max, this.ctx.today);
          if (hi !== null && day > hi + (isRelativeDate(f.max) ? slack : 0)) return msg("date_too_late", { max: fromDayNumber(hi) });
        }
        if (f.disabledWeekdays?.includes(weekday(day)) || f.blockedDates?.includes(v as string)) return msg("date_unavailable");
        return null;
      }
      case "time": {
        const m = minutesOf(v as string)!;
        if (f.min !== undefined && m < minutesOf(f.min)!) return msg("date_too_early", { min: f.min });
        if (f.max !== undefined && m > minutesOf(f.max)!) return msg("date_too_late", { max: f.max });
        if (f.stepMinutes !== undefined && (m - (f.min ? minutesOf(f.min)! : 0)) % f.stepMinutes !== 0) return msg("date_unavailable");
        return null;
      }
      case "file": {
        const files = v as FileRef[];
        const maxFiles = f.maxFiles ?? 1;
        if (files.length > maxFiles) return msg("too_many_files", { max: maxFiles });
        if (files.some((x) => !acceptsFile(f.accept, x))) return msg("file_type");
        if (files.some((x) => x.size > fileLimitMB(f) * MB)) return msg("file_too_large", { max: fileLimitMB(f) });
        return null;
      }
      default:
        return null;
    }
  }
}

// ── Operators ────────────────────────────────────────────────────────────────
function hasValue(v: AnswerValue | undefined): boolean {
  if (v === undefined) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "string") return v.trim() !== "";
  return true; // numbers, booleans (false is an answer), refs
}

function numericOp(x: Dec, op: string, lit: number | [number, number]): boolean {
  if (op === "between") {
    if (!Array.isArray(lit)) return false;
    return x >= D.fromNumber(lit[0]) && x <= D.fromNumber(lit[1]);
  }
  if (typeof lit !== "number") return false;
  const c = D.cmp(x, D.fromNumber(lit));
  switch (op) {
    case "eq": return c === 0;
    case "neq": return c !== 0;
    case "gt": return c > 0;
    case "gte": return c >= 0;
    case "lt": return c < 0;
    case "lte": return c <= 0;
    default: return false;
  }
}

const fold = (s: string) => s.trim().toLowerCase(); // §6.1: text compares trimmed and case-insensitive (no locale)

function fieldOp(field: Field | "other-text", v: AnswerValue, op: string, lit: Literal, today: string): boolean {
  const isText = field === "other-text" || TEXTY.has(field.type);
  const same = (a: string, b: string) => (isText ? fold(a) === fold(b) : a === b);

  if (typeof v === "number") {
    if (op === "eq" || op === "neq" || op === "gt" || op === "gte" || op === "lt" || op === "lte" || op === "between") {
      return numericOp(D.fromNumber(v), op, lit as number | [number, number]);
    }
    return false;
  }
  if (typeof v === "boolean") {
    if (op === "eq") return v === lit;
    if (op === "neq") return typeof lit === "boolean" && v !== lit;
    return false;
  }
  if (Array.isArray(v)) {
    const list = v as unknown[];
    switch (op) {
      case "includes": return typeof lit === "string" && list.includes(lit);
      case "excludes": return typeof lit === "string" && !list.includes(lit);
      case "includesAny": return Array.isArray(lit) && (lit as unknown[]).some((x) => list.includes(x));
      case "includesAll": return Array.isArray(lit) && (lit as unknown[]).every((x) => list.includes(x));
      default: return false;
    }
  }
  if (typeof v !== "string") return false;

  if (field !== "other-text" && (field.type === "date" || field.type === "time")) {
    if (typeof lit !== "string") return false;
    const [a, b] = field.type === "date" ? [dayNumber(v), resolveDate(lit, today)] : [minutesOf(v), minutesOf(lit)];
    if (a === null || b === null) return false;
    if (op === "before") return a < b;
    if (op === "after") return a > b;
    if (op === "on") return a === b;
    return false;
  }
  switch (op) {
    case "eq": return typeof lit === "string" && same(v, lit);
    case "neq": return typeof lit === "string" && !same(v, lit);
    case "in": return Array.isArray(lit) && (lit as unknown[]).some((x) => typeof x === "string" && same(v, x));
    case "notIn": return Array.isArray(lit) && !(lit as unknown[]).some((x) => typeof x === "string" && same(v, x));
    case "contains": return typeof lit === "string" && fold(v).includes(fold(lit));
    case "startsWith": return typeof lit === "string" && fold(v).startsWith(fold(lit));
    case "endsWith": return typeof lit === "string" && fold(v).endsWith(fold(lit));
    default: return false;
  }
}

// ── evaluate (§7) ────────────────────────────────────────────────────────────
export function evaluate(def: FormDefinition, answers: Answers, ctx: EvalContext): Evaluation {
  return runEvaluate(def, answers, ctx).evaluation;
}

function runEvaluate(def: FormDefinition, answers: Answers, ctx: EvalContext): { run: Run; evaluation: Evaluation } {
  const run = new Run(def, answers, ctx);
  const steps: Evaluation["steps"] = [];
  const blockVisible = new Map<string, boolean>();

  // 1. One forward pass in document order (§7.1).
  const walkField = (f: Field, visible: boolean) => {
    blockVisible.set(f.key, visible);
    if (visible) {
      const { value, error } = run.normalise(f);
      if (value !== undefined) run.values.set(f.key, value);
      if (error) run.parseErrors.set(f.key, error);
    }
    run.walked.add(f.key);
  };
  def.steps.forEach((s) => {
    const stepVisible = run.cond(s.visibleWhen);
    steps.push({ id: s.id, visible: stepVisible });
    for (const b of s.blocks) {
      if (b.kind === "field") { walkField(b, stepVisible && run.cond(b.visibleWhen)); continue; }
      const visible = stepVisible && run.cond(b.visibleWhen);
      blockVisible.set(b.id, visible);
      if (b.kind === "group") {
        for (const c of b.blocks) {
          if (c.kind === "field") walkField(c, visible && run.cond(c.visibleWhen));
          else blockVisible.set(c.id, visible && run.cond(c.visibleWhen));
        }
      }
    }
  });

  // 2. Variables, now that every answer is known. Anything flagged invalid during the pass was
  //    worked out on part of the answers, so start again from the final state.
  run.invalid.clear();
  const varFinal = new Map<string, { value: Dec; invalid: boolean }>();
  for (const v of def.variables ?? []) {
    const t: Taint = { invalid: false };
    varFinal.set(v.name, { value: run.variable(v.name, t), invalid: t.invalid });
  }
  run.varFinal = varFinal;

  // 3. Pricing (§5.4) and the payment amount (§5.7).
  const pricing = run.pricing();
  let payment: Evaluation["payment"];
  let paymentInvalid = false;
  const payField = run.order.find((p) => p.field.type === "payment")?.field as Extract<Field, { type: "payment" }> | undefined;
  if (payField && blockVisible.get(payField.key)) {
    const pa = run.paymentAmount(payField, pricing);
    paymentInvalid = pa.invalid;
    payment = { key: payField.key, amount: pa.amount, currency: run.currency };
  }

  // 4. Required (§7.4) and validation (§7.5), over every step on the path.
  const blocks: Evaluation["blocks"] = {};
  const errors: Evaluation["errors"] = {};
  // Never a hidden question (§7.4): nobody filling the form in could answer it.
  const required = (f: Field) => f.type !== "hidden" && blockVisible.get(f.key) === true && (f.required === true || (f.requiredWhen !== undefined && run.cond(f.requiredWhen)));
  def.steps.forEach((s, si) => {
    const visibleStep = steps[si]!.visible;
    const visit = (f: Field) => {
      const visible = blockVisible.get(f.key) === true;
      const req = f.type === "payment" ? visible && (payment?.amount ?? 0) > 0 : visible && required(f);
      blocks[f.key] = { visible, required: req };
      if (!visible) return;
      const err = f.type === "payment" && ctx.checkout ? null : run.validate(f, req, f.type === "payment" ? payment : undefined);
      if (err) errors[f.key] = err;
      const other = otherError(run, f, req);
      if (other) errors[`${f.key}__other`] = other;
    };
    for (const b of s.blocks) {
      if (b.kind === "field") visit(b);
      else {
        blocks[b.id] = { visible: blockVisible.get(b.id) === true, required: false };
        if (b.kind === "group") for (const c of b.blocks) c.kind === "field" ? visit(c) : (blocks[c.id] = { visible: blockVisible.get(c.id) === true, required: false });
      }
    }
    if (visibleStep) runChecks(run, s, errors);
  });

  // 5. Effective answers, in document order (§7.3).
  const effective: Answers = {};
  for (const p of run.order) {
    const v = run.values.get(p.field.key);
    if (v === undefined || (Array.isArray(v) && v.length === 0)) continue;
    effective[p.field.key] = v;
    const other = run.otherText(p.field);
    if (other !== undefined) effective[`${p.field.key}__other`] = other;
  }

  // 6. The ending (§7.6): the first whose `when` holds; the last is the default.
  const ending = def.endings.find((e, i) => i === def.endings.length - 1 || run.cond(e.when))!.id;

  const variables: Record<string, string> = {};
  for (const [name, v] of varFinal) variables[name] = D.toString(v.value);

  const invalidExpressions = [...run.invalid];
  const evaluation: Evaluation = {
    steps,
    path: steps.filter((s) => s.visible).map((s) => s.id),
    blocks,
    effective,
    errors,
    variables,
    ...(pricing ? { pricing } : {}),
    ...(payment ? { payment } : {}),
    invalidExpressions,
    ending,
    complete: Object.keys(errors).length === 0 && !run.pricingInvalid && !paymentInvalid,
  };
  return { run, evaluation };
}

// ── Live rules at submit (§9.0, §9.6) ────────────────────────────────────────
export interface LiveEvaluation {
  evaluation: Evaluation;
  targets: { notifications: string[]; confirmations: string[]; integrations: string[] };   // ids whose `when` holds
  /**
   * The integrations that keep everyone (opt-in.ts `KEEPS_PROFILES`: HubSpot, Pipedrive) through which
   * this person is subscribed: those whose opt-in, their `when`, lets them in. Decided here, at submit,
   * and kept on the submission: a delivery sent later never asks the live config again, so changing
   * who's subscribed never subscribes someone who said no.
   */
  subscribes: string[];
  booking?: { eventType: string };             // the calendar event type to book: the first route that holds, else the default (§9.13)
}

/**
 * What the live config does with one submission: the answers are evaluated again (variables
 * recomputed), then each notification, confirmation, integration and booking route whose `when`
 * holds is picked. A key the submitted revision doesn't have reads as unanswered (§9.0).
 */
export function evaluateLive(def: FormDefinition, live: LiveConfig, answers: Answers, ctx: EvalContext): LiveEvaluation {
  const { run, evaluation } = runEvaluate(def, answers, { ...ctx, server: true });
  const holds = (xs: { id: string; when?: Condition }[] | undefined) => (xs ?? []).filter((x) => run.cond(x.when)).map((x) => x.id);
  return {
    evaluation,
    // A newsletter never adds someone on the strength of a box that wasn't their choice (opt-in.ts), whatever was saved.
    // One that keeps everyone takes everyone, and its opt-in decides only who's subscribed.
    targets: { notifications: holds(live.notifications), confirmations: holds(live.confirmations), integrations: (live.integrations ?? []).filter((g) => KEEPS_PROFILES.has(g.provider) || (honoursOptIn(g, def) && run.cond(g.when))).map((g) => g.id) },
    subscribes: (live.integrations ?? []).filter((g) => subscribes(g, def, (c) => run.cond(c))).map((g) => g.id),
    ...(live.booking ? { booking: { eventType: live.booking.routes?.find((r) => run.cond(r.when))?.eventType ?? live.booking.eventType } } : {}),
  };
}

/** Picking "Something else" on a required choice means saying what (§4.5.1). */
function otherError(run: Run, f: Field, required: boolean): FieldError | null {
  if (f.type !== "choice" || !f.other) return null;
  const v = run.values.get(f.key);
  const picked = Array.isArray(v) ? (v as unknown[]).includes(OTHER_VALUE) : v === OTHER_VALUE;
  if (!picked) return null;
  const raw = own(run.answers, `${f.key}__other`);
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text === "") return required ? { key: "required" } : null;
  return charLength(text) > OTHER_MAX_LENGTH ? { key: "too_long", params: { max: OTHER_MAX_LENGTH } } : null;
}

/** A step's checks (§6.7): each failed assertion is an error keyed by the check's id. */
function runChecks(run: Run, s: Step, errors: Evaluation["errors"]) {
  for (const c of s.checks ?? []) {
    if (run.cond(c.when) && !run.cond(c.assert)) errors[c.id] = { key: "check" };
  }
}

// ── Derived on publish (§7.8, §7.10) ─────────────────────────────────────────
const PUBLISH_DAY = "2000-01-01"; // nothing is answered, so no date condition can hold; any fixed day gives the same result

/**
 * The questions every visitor must answer, whatever they pick (§7.10): required, with no rule that
 * hides them or makes them required only sometimes. A page marks these `required` in its HTML, so
 * the browser checks them before any JavaScript runs.
 */
export const alwaysRequired = (def: Pick<FormDefinition, "steps">): string[] =>
  placedFields(def)
    .filter(({ field: f, step, group }) => f.required === true && !f.requiredWhen && !f.visibleWhen && !group?.visibleWhen && !step.visibleWhen && f.type !== "payment" && f.type !== "hidden")
    .map(({ field }) => field.key);

/** Seconds per question for the "About 2 minutes" estimate (§7.8). */
export function secondsFor(f: Field): number {
  switch (f.type) {
    case "text": case "email": case "phone": case "url": case "number": case "date": case "time": return 6;
    case "textarea": return 25;
    case "choice": return 4 + 0.5 * f.options.length;
    case "checkbox": case "consent": return 2;
    case "quantity": case "rating": return 3;
    case "file": return 15;
    case "payment": return 30;
    case "booking": return 20;
    case "hidden": return 0;
  }
}

/** The time estimate: `estimatedSeconds` if set, else the path with no answers. 0 minutes means "Under a minute". */
export function estimate(def: FormDefinition): { seconds: number; minutes: number } {
  let seconds = def.presentation.estimatedSeconds;
  if (seconds === undefined) {
    const e = evaluate(def, {}, { today: PUBLISH_DAY });
    seconds = 0;
    for (const f of allFields(def)) if (e.blocks[f.key]?.visible) seconds += secondsFor(f);
  }
  return { seconds, minutes: seconds < 60 ? 0 : Math.ceil(seconds / 60) };
}

/** The time estimate as the form says it: "Under a minute" or "About 3 min". */
export function estimateText(def: FormDefinition): string {
  const { minutes } = estimate(def);
  return minutes < 1 ? "Under a minute" : `About ${minutes} min`;
}

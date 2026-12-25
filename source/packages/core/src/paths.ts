/**
 * Every path through a form, checked at publish (§14.2): the answers its rules mention are tried in
 * every combination (or, past 1,000, a fixed sample of them), the engine runs on each, and what no
 * visitor can ever see or finish is reported as a warning. Publishing still goes ahead.
 *
 * It reports:
 * - unreachable: a step, or a question or block, hidden on every path;
 * - stuck: a step's check that fails on every path that shows it, so nobody can get past;
 * - empty step: a step that shows with nothing in it on some path;
 * - ending never shown: an ending (not the last, which is the default) no answers lead to;
 * - payment skipped: a path with something to pay where the payment question is hidden.
 */
import { evaluate, type AnswerValue, type Answers } from "./engine.ts";
import type { Issue } from "./check.ts";
import { hasPrice } from "./money.ts";
import type { Condition, Content, Field, FormDefinition, Group } from "./schema.ts";
import { allFields } from "./walk.ts";

export const PATH_LIMIT = 1000;
const SAMPLES = 200;
/** A fixed day, so a publish always gives the same warnings. */
const DAY = "2026-06-15";

export interface PathReport { issues: Issue[]; paths: number; exhaustive: boolean }

type Leaf = { field: string; op: string; value?: unknown };

/** Every condition in the form, and whether any compares a price or a variable. */
function conditions(def: FormDefinition): { leaves: Leaf[]; numeric: boolean } {
  const leaves: Leaf[] = [];
  let numeric = false;
  const walk = (c: Condition | undefined) => {
    if (!c) return;
    if ("all" in c) return c.all.forEach(walk);
    if ("any" in c) return c.any.forEach(walk);
    if ("not" in c) return walk(c.not);
    if ("field" in c) leaves.push(c as Leaf);
    else numeric = true;
  };
  const block = (b: Field | Group | Content) => {
    walk(b.visibleWhen);
    if (b.kind === "field") walk(b.requiredWhen);
    if (b.kind === "group") b.blocks.forEach(block);
  };
  for (const s of def.steps) {
    walk(s.visibleWhen);
    for (const k of s.checks ?? []) { walk(k.assert); walk(k.when); }
    s.blocks.forEach(block);
  }
  for (const v of def.variables ?? []) walk(v.when);
  for (const e of def.endings) walk(e.when);
  for (const a of def.charges ?? []) walk(a.when);
  return { leaves, numeric };
}

/** Something that counts as an answer, for a rule that only asks whether there is one. */
function anyAnswer(f: Field): AnswerValue | undefined {
  switch (f.type) {
    case "choice": return f.multiple ? [f.options[0]!.value] : f.options[0]!.value;
    case "checkbox": case "consent": return true;
    case "number": case "quantity": case "rating": return f.type === "rating" ? f.max : Math.max(f.min ?? 1, 1);
    case "file": return [{ id: "fil_path", name: "a.pdf", size: 1, type: "application/pdf" }];
    case "payment": return { provider: "stripe", ref: "path", amount: Number.MAX_SAFE_INTEGER, currency: "", status: "succeeded" };
    case "booking": return `${DAY}T09:00:00Z`;
    case "date": return DAY;
    case "time": return "09:00";
    case "email": return "maya@example.com";
    case "url": return "https://example.com";
    default: return "An answer";
  }
}

/** The answers worth trying for one question: none, each value its rules mention, and one they don't. */
function candidates(f: Field, mentioned: Leaf[], priced: boolean): (AnswerValue | undefined)[] {
  const out: (AnswerValue | undefined)[] = [undefined];
  const values = mentioned.filter((l) => l.value !== undefined).flatMap((l) => (Array.isArray(l.value) ? l.value : [l.value]));
  switch (f.type) {
    case "choice": {
      const all = f.options.map((o) => o.value);
      const picks = priced ? all : [...new Set([...values.map(String).filter((v) => all.includes(v)), ...all.filter((v) => !values.map(String).includes(v)).slice(0, 1)])];
      for (const v of picks) out.push(f.multiple ? [v] : v);
      if (f.multiple && picks.length > 1) out.push(picks);
      return out;
    }
    case "checkbox": case "consent": return [undefined, true];
    case "number": case "quantity": case "rating": {
      const lo = f.type === "rating" ? f.min ?? 1 : f.min ?? (f.type === "quantity" ? 0 : -Infinity);
      const hi = f.type === "rating" ? f.max : f.max ?? Infinity;
      const nums = new Set<number>();
      for (const v of values) if (typeof v === "number") for (const n of [v - 1, v, v + 1]) nums.add(n);
      if (priced || !nums.size) for (const n of [lo, lo + 1, 2, hi]) if (Number.isFinite(n)) nums.add(n);
      for (const n of [...nums].sort((a, b) => a - b)) if (n >= lo && n <= hi) out.push(n);
      return out;
    }
    default: {
      for (const v of values) if (typeof v === "string" || typeof v === "number") out.push(v as AnswerValue);
      const a = anyAnswer(f);
      if (a !== undefined) out.push(a);
      return [...new Map(out.map((v) => [JSON.stringify(v), v])).values()];
    }
  }
}

/** A small seeded generator, so a sample is the same on every publish. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 2 ** 32);
}

export function checkPaths(def: FormDefinition): PathReport {
  const { leaves, numeric } = conditions(def);
  const fields = allFields(def);
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const pricedKeys = new Set(numeric || hasPrice(def) ? fields.filter((f) => (f.type === "choice" && f.options.some((o) => o.price !== undefined)) || (f.type === "quantity" && f.unitPrice !== undefined) || (f.type === "checkbox" && f.price !== undefined)).map((f) => f.key) : []);
  const keys = [...new Set([...leaves.map((l) => l.field), ...(numeric ? pricedKeys : [])])].filter((k) => byKey.has(k));
  const options = keys.map((k) => candidates(byKey.get(k)!, leaves.filter((l) => l.field === k), pricedKeys.has(k) && numeric));
  const total = options.reduce((n, o) => n * o.length, 1);
  const exhaustive = total <= PATH_LIMIT;

  const combos: Answers[] = [];
  const make = (pick: (i: number) => number) => {
    const a: Answers = {};
    keys.forEach((k, i) => { const v = options[i]![pick(i)]; if (v !== undefined) a[k] = v; });
    return a;
  };
  if (exhaustive) {
    for (let n = 0; n < total; n++) {
      let rest = n;
      combos.push(make((i) => { const len = options[i]!.length; const at = rest % len; rest = Math.floor(rest / len); return at; }));
    }
  } else {
    // Nothing answered, each answer on its own, then a fixed random sample.
    combos.push({});
    keys.forEach((_, i) => options[i]!.forEach((_v, j) => combos.push(make((x) => (x === i ? j : 0)))));
    const r = rng(fields.length * 7919 + keys.length);
    for (let n = 0; n < SAMPLES; n++) combos.push(make((i) => Math.floor(r() * options[i]!.length)));
  }

  const stepSeen = def.steps.map(() => false);
  const blockSeen = new Set<string>();
  const endings = new Set<string>();
  const checkPassed = new Set<string>();
  const checkShown = new Set<string>();
  const emptyOn = new Set<number>();
  let skippedPay: Answers | null = null;
  const pay = fields.find((f) => f.type === "payment");
  const blockIds = (s: FormDefinition["steps"][number]) => s.blocks.flatMap((b) => (b.kind === "field" ? [b.key] : b.kind === "group" ? [b.id, ...b.blocks.map((x) => (x.kind === "field" ? x.key : x.id))] : [b.id]));

  for (const answers of combos) {
    const ev = evaluate(def, answers, { today: DAY, checkout: true });
    def.steps.forEach((s, i) => {
      if (!ev.steps[i]!.visible) return;
      stepSeen[i] = true;
      const ids = blockIds(s);
      for (const id of ids) if (ev.blocks[id]?.visible) blockSeen.add(id);
      if (!ids.some((id) => ev.blocks[id]?.visible)) emptyOn.add(i);
      for (const k of s.checks ?? []) {
        checkShown.add(k.id);
        if (!ev.errors[k.id]) checkPassed.add(k.id);
      }
    });
    endings.add(ev.ending);
    if (pay && !skippedPay && (ev.pricing?.total ?? 0) > 0 && !ev.blocks[pay.key]?.visible) skippedPay = answers;
  }

  const issues: Issue[] = [];
  const warn = (code: Issue["code"], path: string, message: string) => issues.push({ code, severity: "warning", path, message });
  def.steps.forEach((s, i) => {
    const name = s.title ? `"${s.title}"` : `step ${i + 1}`;
    if (!stepSeen[i]) return warn("unreachable", `steps[${i}]`, `The step ${name} never shows: no answers lead to it.`);
    s.blocks.forEach((b, j) => {
      const id = b.kind === "field" ? b.key : b.id;
      const said = b.kind === "field" ? b.label || b.key : b.kind === "group" ? b.title || "A group" : "Some content";
      if (!blockSeen.has(id)) warn("unreachable", `steps[${i}].blocks[${j}]`, `"${said}" never shows: no answers lead to it.`);
    });
    (s.checks ?? []).forEach((k, j) => {
      if (checkShown.has(k.id) && !checkPassed.has(k.id)) warn("stuck", `steps[${i}].checks[${j}]`, `The check "${k.id}" can never pass, so nobody can get past ${name}.`);
    });
    if (emptyOn.has(i)) warn("empty_step", `steps[${i}]`, `On some paths the step ${name} shows with nothing in it.`);
  });
  def.endings.forEach((e, i) => {
    if (i < def.endings.length - 1 && !endings.has(e.id)) warn("ending_unused", `endings[${i}]`, `The ending "${e.id}" never shows: no answers lead to it.`);
  });
  const payAt = def.steps.findIndex((s) => blockIds(s).includes(pay?.key ?? ""));
  if (skippedPay) warn("payment", `steps[${payAt}]`, `On some paths there's something to pay but the payment question is hidden, so nothing is charged.`);
  return { issues, paths: combos.length, exhaustive };
}

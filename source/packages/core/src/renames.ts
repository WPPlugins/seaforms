/**
 * Renaming a question or one of its answers, everywhere it's named. Until a form is published its
 * keys follow their labels (§4.10), so the builder carries the form's own rules along
 * (packages/builder's references.ts), and the server the form's live settings (§9): its email
 * alerts, thank-you, apps, page addresses and booking rules.
 */
import type { Condition, Field, FormDefinition, LiveConfig } from "./schema.ts";
import { TOKEN_RE } from "./tokens.ts";
import { allFields } from "./walk.ts";

export type Atom = Extract<Condition, { field: string }>;
const isAtom = (c: Condition): c is Atom => "field" in c;

/** The condition with `map` applied to each comparison. */
export function mapAtoms(c: Condition, map: (a: Atom) => Condition): Condition {
  if ("all" in c) return { all: c.all.map((x) => mapAtoms(x, map)) };
  if ("any" in c) return { any: c.any.map((x) => mapAtoms(x, map)) };
  if ("not" in c) return { not: mapAtoms(c.not, map) };
  return isAtom(c) ? map(c) : c;
}

/** Whether a comparison is with this question's answers, or with this one answer. */
export function comparesAnswer(a: Atom, key: string, value?: string): boolean {
  if (a.field !== key || !("value" in a)) return false;
  const v = a.value;
  return value === undefined || v === value || (Array.isArray(v) && (v as unknown[]).includes(value));
}

/** A question's name, or its "Something else" text's, renamed. */
const renamed = (name: string, from: string, to: string) => (name === from ? to : name === `${from}__other` ? `${to}__other` : name);

/** The condition reading `to` wherever it read `from`, and `to`'s "Something else" text wherever it read `from`'s. */
export const renameInCondition = (c: Condition, from: string, to: string): Condition =>
  mapAtoms(c, (a) => { const field = renamed(a.field, from, to); return field === a.field ? a : { ...a, field }; });

/** An answer's value renamed, in a comparison with it. */
export function renameAnswer(c: Condition, key: string, from: string, to: string): Condition {
  return mapAtoms(c, (a) => {
    if (!comparesAnswer(a, key, from)) return a;
    const v = "value" in a ? a.value : undefined;
    return { ...a, value: Array.isArray(v) ? (v as unknown[]).map((x) => (x === from ? to : x)) : to } as Condition;
  });
}

/** Text showing `to`'s answer wherever it showed `from`'s: {name}, {name|there}, {name__first}, {topic__other}. Escaped braces stay as they are. */
export const renameInText = (text: string, from: string, to: string): string =>
  text.replace(TOKEN_RE, (token, key?: string) => {
    const suffix = key === from ? "" : key?.startsWith(`${from}__`) ? key.slice(from.length) : null;
    return suffix === null || !["", "__other", "__first"].includes(suffix) ? token : `{${to}${suffix}${token.slice(1 + key!.length)}`;
  });

/** Every place in live settings that names a question, shows its answer, or compares with it. */
function mapLive(live: LiveConfig, on: { key: (k: string) => string; text: (t: string) => string; condition: (c: Condition) => Condition }): LiveConfig {
  const out = structuredClone(live);
  const when = (o: { when?: Condition | undefined }) => { if (o.when) o.when = on.condition(o.when); };
  for (const n of out.notifications ?? []) {
    when(n);
    if (n.channel.type === "email" && n.channel.replyToField) n.channel.replyToField = on.key(n.channel.replyToField);
    if (Array.isArray(n.include)) n.include = n.include.map(on.key);
    if (n.title) n.title = on.text(n.title);
  }
  for (const c of out.confirmations ?? []) { when(c); c.toField = on.key(c.toField); c.subject = on.text(c.subject); c.body = on.text(c.body); }
  for (const g of out.integrations ?? []) {
    when(g);
    for (const m of g.mapping) {
      if ("field" in m.source) m.source.field = on.key(m.source.field);
      else if ("template" in m.source) m.source.template = on.text(m.source.template);
    }
    // A webhook told to send only some answers names them (§9.7).
    if (Array.isArray(g.options.include)) g.options.include = g.options.include.map((k) => (typeof k === "string" ? on.key(k) : k));
    // A newsletter tagging people by what they picked (§9.4).
    if (typeof g.options.tagsFrom === "string") g.options.tagsFrom = on.key(g.options.tagsFrom);
    // Google Calendar's event is on a question's date and time, with answers in its title (§9.4).
    if (g.provider === "google-calendar") {
      for (const k of ["at", "time"]) if (typeof g.options[k] === "string") g.options[k] = on.key(g.options[k]);
      if (typeof g.options.title === "string") g.options.title = on.text(g.options.title);
    }
  }
  for (const r of Object.values(out.redirects ?? {})) if (r.appendAnswers) r.appendAnswers = r.appendAnswers.map(on.key);
  if (out.partials?.requireConsent) out.partials.requireConsent = on.key(out.partials.requireConsent);
  for (const r of out.booking?.routes ?? []) when(r);
  return out;
}

/** Every question live settings name, show the answer of or compare with, by its key ({name__first} and what's typed for "Something else" are their question's). */
export function questionsInLive(live: LiveConfig): Set<string> {
  const out = new Set<string>();
  const key = (k: string) => { out.add(k.replace(/__(other|first)$/, "")); return k; };
  mapLive(live, {
    key,
    text: (t) => { for (const m of t.matchAll(TOKEN_RE)) if (m[1]) key(m[1]); return t; },
    condition: (c) => mapAtoms(c, (a) => { key(a.field); return a; }),
  });
  return out;
}

type Steps = Pick<FormDefinition, "steps">;

/**
 * The questions and answers only renamed between two versions of a form: the same kind of question
 * after the same question, under a name that's new to the form, its old name gone; and in it, an
 * answer in the same place in its list. Anything else (deleted, moved, made another kind) isn't one.
 */
export function renamesBetween(before: Steps, after: Steps): { from: string; to: string; answers: [from: string, to: string][] }[] {
  const was = allFields(before), is = allFields(after);
  const had = new Set(was.map((f) => f.key)), has = new Set(is.map((f) => f.key));
  /** Each question with the one before it that's in both versions, under the same name. */
  const placed = (list: Field[]) => { let after = ""; return list.map((f) => { const p = { f, after }; if (had.has(f.key) && has.has(f.key)) after = f.key; return p; }); };
  const fresh = placed(is).filter((p) => !had.has(p.f.key));
  const out: ReturnType<typeof renamesBetween> = [];
  for (const { f: a, after } of placed(was)) {
    const n = fresh.findIndex((p) => p.after === after && p.f.type === a.type);
    const b = has.has(a.key) ? is.find((f) => f.key === a.key)! : n < 0 ? undefined : fresh.splice(n, 1)[0]!.f;
    if (!b) continue;
    const answers: [string, string][] = [];
    if (a.type === "choice" && b.type === "choice") {
      const old = new Set(a.options.map((o) => o.value)), now = new Set(b.options.map((o) => o.value));
      a.options.forEach(({ value }, i) => { const to = b.options[i]?.value; if (to !== undefined && !now.has(value) && !old.has(to)) answers.push([value, to]); });
    }
    if (a.key !== b.key || answers.length) out.push({ from: a.key, to: b.key, answers });
  }
  return out;
}

/** A form's live settings once its definition has gone from `before` to `after`, following what was only renamed. The same object when nothing was. */
export function followRenames(live: LiveConfig, before: Steps, after: Steps): LiveConfig {
  let out = live;
  for (const { from, to, answers } of renamesBetween(before, after)) {
    if (from !== to) out = mapLive(out, { key: (k) => renamed(k, from, to), text: (t) => renameInText(t, from, to), condition: (c) => renameInCondition(c, from, to) });
    for (const [v, w] of answers) out = mapLive(out, { key: (k) => k, text: (t) => t, condition: (c) => renameAnswer(c, to, v, w) });
  }
  return out;
}

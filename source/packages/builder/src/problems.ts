/**
 * What's wrong with a form, pinned to where it is: the checker's issues (the same checks the
 * server runs when it publishes), each placed on its question, step or thank-you so the builder
 * can show it there.
 */
import { FormDefinition as Schema, validateDefinition, type Block, type FormDefinition } from "@seaforms/core";
import { locate, refOf, type Doc } from "./model.ts";
import { settingWords } from "./setting-words.ts";

export interface Problem {
  severity: "error" | "warning";
  message: string;
  /** The question or block it's about (key or id). */
  ref?: string;
  /** The step it's about, or the step its block is in. */
  step?: string;
  /** The thank-you it's about. */
  ending?: string;
  /** The charge or discount it's about. */
  charge?: string;
  /** The calculation it's about (its name). */
  variable?: string;
  /** The form setting it's about, in Settings: a button's words ("labels.submit") or one on the whole order ("tax", "minimum", "summary", "timezone"). */
  setting?: string;
  /** The property, as the checker names it ("label", "options[2].label"). */
  prop?: string;
}

const AT = /^steps\[(\d+)\](?:\.blocks\[(\d+)\](?:\.blocks\[(\d+)\])?)?(?:\.(.+))?$/;
const ENDING = /^endings\[(\d+)\](?:\.(.+))?$/;
const CHARGE = /^charges\[(\d+)\](?:\.(.+))?$/;
const VARIABLE = /^variables\[(\d+)\](?:\.(.+))?$/;
const SETTING = /^(?:presentation\.(labels\.\w+|summary)|(tax|minimum|currency|locale|timezone)\b)/;

function place(def: FormDefinition, path: string): Omit<Problem, "severity" | "message"> {
  const m = AT.exec(path);
  if (m) {
    const step = def.steps[Number(m[1])];
    if (!step) return {};
    let block: Block | undefined = m[2] !== undefined ? step.blocks[Number(m[2])] : undefined;
    if (block && block.kind === "group" && m[3] !== undefined) block = block.blocks[Number(m[3])] as Block | undefined;
    return { step: step.id, ...(block ? { ref: refOf(block) } : {}), ...(m[4] ? { prop: m[4] } : {}) };
  }
  const e = ENDING.exec(path);
  if (e) { const end = def.endings[Number(e[1])]; return end ? { ending: end.id, ...(e[2] ? { prop: e[2] } : {}) } : {}; }
  const c = CHARGE.exec(path);
  if (c) { const charge = def.charges?.[Number(c[1])]; return charge ? { charge: charge.id, ...(c[2] ? { prop: c[2] } : {}) } : {}; }
  const v = VARIABLE.exec(path);
  if (v) { const calc = def.variables?.[Number(v[1])]; return calc ? { variable: calc.name, ...(v[2] ? { prop: v[2] } : {}) } : {}; }
  const s = SETTING.exec(path);
  if (s) return { setting: s[1] ?? s[2]! };
  return {};
}

/** A problem with nowhere of its own to show: Settings shows it at the top, so none goes unseen. */
export const unplaced = (p: Problem): boolean => !p.ref && !p.step && !p.ending && !p.charge && !p.variable && !p.setting;

/** What an answer that's no longer there was called, if the editor remembers it. */
export type AnswerLabel = (key: string, value: string) => string | undefined;

/**
 * A comparison with an answer that's gone names the answer by its label when it's remembered, the
 * way the condition row shows it, rather than by the value it's stored under.
 */
function withLabels(def: FormDefinition, i: { code: string; path: string; message: string }, labelOf?: AnswerLabel): string {
  if (!labelOf || i.code !== "unknown_option" || !i.path.endsWith(".value")) return i.message;
  const atom = valueAt(def, i.path.slice(0, -".value".length)) as { field?: unknown; value?: unknown } | undefined;
  if (typeof atom?.field !== "string") return i.message;
  let message = i.message;
  for (const v of [atom.value].flat()) {
    const label = typeof v === "string" ? labelOf(atom.field, v) : undefined;
    if (label) message = message.replace(`(“${v}”)`, `(“${label}”)`);
  }
  return message;
}

/** What's at a checker's path ("steps[0].blocks[2].visibleWhen.all[1]") in the form. */
function valueAt(root: unknown, path: string): unknown {
  let at = root;
  for (const [name] of path.matchAll(/[^.[\]]+/g)) {
    if (at === null || typeof at !== "object") return undefined;
    at = (at as Record<string, unknown>)[name];
  }
  return at;
}

export function problems(doc: Doc, labelOf?: AnswerLabel): Problem[] {
  return validateDefinition(doc.def).issues.map((i) => {
    const at = place(doc.def, i.path);
    const message = i.code === "schema" ? settingWords(i, at.ref ? locate(doc.def, at.ref)?.block : undefined) : withLabels(doc.def, i, labelOf);
    return { severity: i.severity === "error" ? "error" : "warning", message, ...at };
  });
}

/** Whether the server will take this as a draft: its shape is right, even if it can't be published yet. */
export const saveable = (doc: Doc): boolean => Schema.safeParse(doc.def).success;

/** Whether it can be published: nothing at all is an error. */
export const publishable = (list: readonly Problem[]): boolean => !list.some((p) => p.severity === "error");

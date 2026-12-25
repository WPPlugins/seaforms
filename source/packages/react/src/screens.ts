/**
 * Conversational mode (schema §4.1.1): one block at a time. Each step's blocks become screens, in
 * order. A divider has nothing to say on its own and a hidden field has nothing to show, so
 * neither is a screen. Pure: the same definition and answers always give the same screens, on the
 * server and in the browser.
 */
import { stepFields, type Evaluation, type Field, type FormDefinition, type Step } from "@seaforms/core";

type Block = Step["blocks"][number];

export interface Screen {
  /** The step it belongs to (an index into `def.steps`). */
  step: number;
  /** The block's key (a field) or id (a group or content). */
  id: string;
  /** A field or group: something to answer. Content is a statement: something to read. */
  question: boolean;
}

const idOf = (b: Block): string => (b.kind === "field" ? b.key : b.id);

/** Every screen in the form, in order. */
export function screensOf(def: FormDefinition): Screen[] {
  return def.steps.flatMap((s, step) => s.blocks.flatMap((b): Screen[] => {
    if (b.kind === "field" && b.type === "hidden") return [];
    if (b.kind === "content" && b.type === "divider") return [];
    return [{ step, id: idOf(b), question: b.kind !== "content" }];
  }));
}

/** Whether a block puts something on the page now. A divider alone, a hidden field, or a group with nothing showing doesn't. */
function shows(b: Block, ev: Evaluation): boolean {
  if (!(ev.blocks[idOf(b)]?.visible ?? true)) return false;
  return b.kind === "group" ? b.blocks.some((x) => shows(x, ev)) : b.kind === "field" ? b.type !== "hidden" : b.type !== "divider";
}

/** The screens on the visitor's path: on a step that shows, and showing themselves. */
export const screenPath = (def: FormDefinition, ev: Evaluation): Screen[] =>
  screensOf(def).filter((s) => { const b = blockOf(def, s); return !!ev.steps[s.step]?.visible && !!b && shows(b, ev); });

/**
 * The steps on the visitor's path, in order (§7.2). One with nothing to show (every question hidden on
 * this path, or only hidden fields) is skipped, as the spec says (§14.2), unless it says something of
 * its own or one of its checks fails: then they need to get to it. What its hidden fields hold is sent all the same.
 */
export function stepPath(def: FormDefinition, ev: Evaluation): number[] {
  const on = def.steps.flatMap((_, i) => (ev.steps[i]?.visible ? [i] : []));
  const some = on.filter((i) => { const s = def.steps[i]!; return !!s.description || s.blocks.some((b) => shows(b, ev)) || (s.checks ?? []).some((c) => ev.errors[c.id]); });
  return some.length ? some : on;
}

export function blockOf(def: FormDefinition, s: Screen): Block | undefined {
  return def.steps[s.step]?.blocks.find((b) => idOf(b) === s.id);
}

/** The keys that can carry an error on one screen: its fields and their "Other" boxes. */
export function screenKeys(def: FormDefinition, s: Screen): string[] {
  const b = blockOf(def, s);
  const fields: Field[] = !b || b.kind === "content" ? [] : stepFields({ blocks: [b] });
  return fields.flatMap((f) => (f.type === "choice" && f.other ? [f.key, `${f.key}__other`] : [f.key]));
}

/** A step's own checks (§7.6): asked when the visitor leaves its last screen. */
export const checkIds = (def: FormDefinition, step: number): string[] => (def.steps[step]?.checks ?? []).map((c) => c.id);

/** Whether an answer can add or remove questions, so the count reads "of about 8". */
export function pathCanChange(def: FormDefinition): boolean {
  return def.steps.some((s) => s.visibleWhen || s.blocks.some((b) => b.visibleWhen));
}

/** "Question 3 of about 8": where a screen sits among the questions on the path. A statement counts as the question after it. */
export function questionAt(path: Screen[], id: string | undefined): { n: number; of: number; before: number } {
  const questions = path.filter((s) => s.question);
  const at = path.findIndex((s) => s.id === id);
  const before = (at < 0 ? path : path.slice(0, at)).filter((s) => s.question).length;
  return { n: Math.min(questions.length, before + 1), of: questions.length, before };
}

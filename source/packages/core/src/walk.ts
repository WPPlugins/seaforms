/**
 * The one walk over a form's questions (§4.3): each step's blocks in order, a group's questions in
 * its place. Groups don't nest, and content blocks aren't questions. Everything that needs every
 * question, or one step's, reads them from here.
 */
import type { Block, Content, Field, FormDefinition, Group, Step } from "./schema.ts";

type Steps = { steps: readonly { blocks: readonly Block[] }[] };

/** A question with where it sits: its step (by index) and the group it's in, if any. */
export interface PlacedField { field: Field; step: Step; stepIndex: number; group?: Group }

/** One step's questions, in order. */
export function stepFields(step: { blocks: readonly Block[] }): Field[] {
  const out: Field[] = [];
  for (const b of step.blocks) {
    if (b.kind === "field") out.push(b);
    else if (b.kind === "group") for (const c of b.blocks) if (c.kind === "field") out.push(c);
  }
  return out;
}

/** Every question in the form, in order. */
export const allFields = (def: Steps): Field[] => def.steps.flatMap(stepFields);

/** Every question by its key. */
export const fieldsByKey = (def: Steps): Map<string, Field> => new Map(allFields(def).map((f) => [f.key, f]));

/** Every question with its step and group, in order. */
export function placedFields(def: Pick<FormDefinition, "steps">): PlacedField[] {
  const out: PlacedField[] = [];
  def.steps.forEach((step, stepIndex) => {
    for (const b of step.blocks) {
      if (b.kind === "field") out.push({ field: b, step, stepIndex });
      else if (b.kind === "group") for (const c of b.blocks) if (c.kind === "field") out.push({ field: c, step, stepIndex, group: b });
    }
  });
  return out;
}

/** Every content block (text, images, summaries…), groups' in place. */
export function allContent(def: Steps): Content[] {
  const out: Content[] = [];
  for (const s of def.steps) for (const b of s.blocks) {
    if (b.kind === "content") out.push(b);
    else if (b.kind === "group") for (const c of b.blocks) if (c.kind === "content") out.push(c);
  }
  return out;
}

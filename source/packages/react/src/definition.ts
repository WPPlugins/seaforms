/**
 * What this renderer can draw, kept apart from the component (`Form.tsx` is `"use client"`), so
 * server code such as `getForm` can check a definition without importing the form itself: a
 * React Server Component that imported these from a client module would get client references,
 * not functions.
 */
import { deriveFeatures, type FeatureFlag, type FormDefinition } from "@seaforms/core";

export const DEFAULT_API = "https://api.seaforms.io";

/**
 * What this version can display (§4.9). Anything else shows the update notice, never a control
 * that doesn't work.
 */
export const SUPPORTED_FEATURES: ReadonlySet<FeatureFlag> = new Set<FeatureFlag>(["steps", "logic", "checks", "files", "priced", "calculations", "summary", "conversational", "save-resume", "booking", "payment", "coupons"]);

/** A pulled or published definition, with what publishing derives filled in for drafts. */
export function prepareDefinition(schema: unknown): FormDefinition {
  const def = schema as FormDefinition;
  if (!def || typeof def !== "object" || !Array.isArray(def.steps) || typeof def.id !== "string") {
    throw new TypeError("Seaforms: `schema` isn't a form file. Pass the JSON from `npx seaforms pull`.");
  }
  return def.features ? def : { ...def, features: deriveFeatures(def) };
}

export function unsupportedFeatures(def: FormDefinition): FeatureFlag[] {
  return (def.features ?? []).filter((f) => !SUPPORTED_FEATURES.has(f));
}

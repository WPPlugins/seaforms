/**
 * Publishing a draft as an immutable revision (§3.1): check it, derive `features`,
 * number it and hash it. The server and the CLI share this, so a revision's hash means the same
 * thing everywhere.
 */
import { deriveFeatures, requiredPlan, validateDefinition, type Issue, type Plan } from "./check.ts";
import { checkPaths } from "./paths.ts";
import type { FeatureFlag, FormDefinition } from "./schema.ts";

/**
 * JSON Canonicalization Scheme (RFC 8785): object keys sorted by UTF-16 code units, no
 * whitespace, numbers and strings exactly as ECMAScript's JSON.stringify writes them.
 * `undefined` properties are dropped, as JSON.stringify drops them.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value)) throw new TypeError("JCS can't encode a non-finite number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  const keys = Object.keys(value).filter((k) => (value as Record<string, unknown>)[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`).join(",")}}`;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The first 16 hex characters of SHA-256 over the canonical definition without `hash` (§4). */
export async function definitionHash(def: FormDefinition): Promise<string> {
  const { hash: _drop, ...rest } = def;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalJson(rest)));
  return hex(digest).slice(0, 16);
}

export type Prepared =
  | { ok: true; definition: FormDefinition; hash: string; features: FeatureFlag[]; requiredPlan: Plan; warnings: Issue[]; size: number; paths: { checked: number; every: boolean } }
  | { ok: false; issues: Issue[] };

/**
 * Turn a draft into the revision `revision` (§3.1 steps 1, 3 and 4). The draft is the definition,
 * logic and all (§6.4); the internal name never reaches it (step 2), and the editor-only `$schema`
 * hint is dropped here.
 */
export async function prepareRevision(draft: unknown, revision: number): Promise<Prepared> {
  const checked = validateDefinition(draft);
  if (!checked.ok) return { ok: false, issues: checked.issues };
  const { $schema: _hint, hash: _old, ...def } = checked.value;
  const features = deriveFeatures(def as FormDefinition);
  const definition: FormDefinition = { ...def, revision, features } as FormDefinition;
  const hash = await definitionHash(definition);
  const published: FormDefinition = { ...definition, hash };
  // Every path through it (§14.2): what no visitor can reach or finish is a warning, never a refusal.
  const paths = checkPaths(published);
  return {
    ok: true,
    definition: published,
    hash,
    features,
    requiredPlan: requiredPlan(features),
    warnings: [...checked.issues.filter((i) => i.severity === "warning"), ...paths.issues],
    size: new TextEncoder().encode(JSON.stringify(published)).length,
    paths: { checked: paths.paths, every: paths.exhaustive },
  };
}

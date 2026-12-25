/**
 * Reading a form post (schema §10.3, api.md §5): the one normative parser for `sf[<key>]`,
 * `sf[<key>][]`, `sf[<key>__other]` and the `sf_*` control fields. The server reads posts made
 * without JavaScript with it, and the browser runtime reads the live form with it, so both always
 * reach the same answers.
 */
import type { Field, FormDefinition } from "./schema.ts";
import { OTHER_VALUE } from "./keys.ts";
import { fillTokens } from "./tokens.ts";
import { fieldsByKey } from "./walk.ts";

export interface NoJsPost {
  revision: number | null;
  hash: string | null;
  page: string | null;
  coupon: string | null;
  honeypot: string;
  renderedKeys: string[];
  answers: Record<string, unknown>;
  files: { key: string; file: File }[];
}

const NAME = /^sf\[([a-z][a-z0-9_]{0,47}(?:__other)?)\](\[\])?$/;

export function parseNoJs(form: FormData): NoJsPost {
  const answers: Record<string, unknown> = {};
  const files: { key: string; file: File }[] = [];
  const str = (name: string) => { const v = form.get(name); return typeof v === "string" ? v : null; };
  // A form can have a discount code box on each of two paths: the code is whichever was typed.
  const coupon = form.getAll("sf_coupon").find((v): v is string => typeof v === "string" && v.trim() !== "");
  for (const [name, value] of form.entries()) {
    const m = NAME.exec(name);
    if (!m) continue;
    const key = m[1]!;
    if (typeof value !== "string") { if (value.size > 0 || value.name) files.push({ key, file: value }); continue; }
    if (m[2]) {
      const list = (answers[key] as string[] | undefined) ?? [];
      if (value !== "") list.push(value);
      answers[key] = list;
    } else if (value !== "") {
      answers[key] = value;   // an empty string means unanswered
    }
  }
  const rev = Number(str("sf_rev"));
  return {
    revision: Number.isInteger(rev) && rev > 0 ? rev : null,
    hash: str("sf_hash"),
    page: str("sf_page"),
    coupon: coupon ?? str("sf_coupon"),
    honeypot: str("sf_hp") ?? "",
    renderedKeys: (str("sf_keys") ?? "").split(",").map((k) => k.trim()).filter(Boolean),
    answers,
    files,
  };
}

/** What a pick-one dropdown shows before anything is chosen. */
export const dropdownPrompt = (f: { placeholder?: string | undefined }, tokens: Record<string, string> = {}): string => (f.placeholder ? fillTokens(f.placeholder, tokens) : "") || "Choose…";

/**
 * A dropdown left on its first line. Its `value=""` says so, but Webflow drops empty attributes when it
 * publishes, and an option with no value sends its words. An option of the form's own is always an answer.
 */
function leftOnPrompt(f: Extract<Field, { type: "choice" }>, v: unknown): boolean {
  if (f.display !== "dropdown" || f.multiple || typeof v !== "string" || v === OTHER_VALUE || f.options.some((o) => o.value === v)) return false;
  const words = (t: string) => t.replace(/\s+/g, " ").trim();
  return words(v) === words(dropdownPrompt(f));
}

/** "1,500" and "1,50,000" without their commas. Any other comma stays, so "1,5" is refused rather than read as 15. */
const ungrouped = (t: string): string => (/^-?\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/.test(t) ? t.replace(/,/g, "") : t);

/**
 * Turn the strings into typed answers using the definition: checkboxes present → true and
 * absent → false (only for rendered keys), numbers with `.` as the decimal point and any
 * thousands separators stripped. A value that isn't a number stays a string, so the engine
 * reports `invalid_number`. A rendered question with a `default` that came back empty is an answer
 * the visitor cleared: it stays, as `""` or `[]`, so the default isn't put back (§6.1.1).
 */
export function typeAnswers(def: FormDefinition, post: NoJsPost): Record<string, unknown> {
  const fields = fieldsByKey(def);
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(post.answers)) {
    const f = fields.get(key.replace(/__other$/, ""));
    if (!f) continue;
    if (key.endsWith("__other")) { out[key] = v; continue; }
    switch (f.type) {
      case "checkbox": case "consent": out[key] = true; break;
      case "number": case "quantity": case "rating": {
        const t = ungrouped(String(v).trim().replace(/[\s'’_]/g, ""));
        out[key] = /^-?(\d+(\.\d+)?|\.\d+)$/.test(t) ? Number(t) : String(v);
        break;
      }
      case "choice": if (!leftOnPrompt(f, v)) out[key] = f.multiple ? (Array.isArray(v) ? v : [v]) : Array.isArray(v) ? v[0] : v; break;
      default: out[key] = Array.isArray(v) ? v[0] : v;
    }
  }
  for (const key of post.renderedKeys) {
    const f = fields.get(key);
    if (!f || key in out) continue;
    if (f.type === "checkbox" || f.type === "consent") out[key] = false;
    else if ("default" in f && f.default !== undefined) out[key] = f.type === "choice" && f.multiple ? [] : "";
  }
  return out;
}

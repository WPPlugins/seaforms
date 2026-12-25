/**
 * Editing a form as its JSON text (schema §23): the one edit tool our AI chat in the builder, our
 * AI drafts and outside AI tools over MCP (`edit_form`) all use. The form is one file, form.json:
 * the definition pretty-printed, which the model can view and change by "find this text, replace
 * it with that", the way Claude edits files (Anthropic's text editor tool: view, str_replace,
 * insert, create).
 *
 * An edit is kept only when the result still parses as a FormDefinition, leaves the form's own
 * id, revision and hash alone, and keeps every published name (§4.10): a published question keeps
 * its key and an answer its value, and neither comes back on something new. Anything else is
 * refused in words the model can act on, and nothing changes. A kept edit says what the publish
 * checker finds, so the model fixes errors in the same turn.
 *
 * Pure: no network, no React. The builder runs it in the browser through its editor (each edit one
 * `apply`, like a click); the server runs it on a draft it holds.
 */
import { z } from "zod";
import { checkDefinition, type Issue } from "./check.ts";
import { withSiteCurrency } from "./money.ts";
import { allFields } from "./walk.ts";
import { FormDefinition, type FieldType } from "./schema.ts";

// ── Published names (§4.10) ───────────────────────────────────────────────────
/** Names already published: answers are stored under them, so they never change (§4.10). */
export interface Frozen { keys: ReadonlySet<string>; options: ReadonlySet<string> }
export const NOTHING_FROZEN: Frozen = { keys: new Set(), options: new Set() };
/** How a published answer is named in `Frozen.options`: its question's key and its value. */
export const optionName = (key: string, value: string) => `${key}=${value}`;

interface Placed { key: string; type: FieldType; label: string; options: string[] }

/** Every question in the form by its key. */
const placed = (def: FormDefinition): Map<string, Placed> =>
  new Map(allFields(def).map((f) => [f.key, { key: f.key, type: f.type, label: f.label, options: f.type === "choice" ? f.options.map((o) => o.value) : [] }]));

/** What a question is, apart from its key: a key moved onto it from another is a rename. */
const what = (f: Placed) => `${f.type}\u0000${f.label.trim().toLowerCase()}`;

/** What a published revision freezes: every key, and every option value. */
export function frozenBy(def: FormDefinition | null | undefined): Frozen {
  const keys = new Set<string>(), options = new Set<string>();
  if (def) for (const f of placed(def).values()) {
    keys.add(f.key);
    for (const v of f.options) options.add(optionName(f.key, v));
  }
  return { keys, options };
}

/** Types whose answers mean the same thing, so a question can switch between them and keep its key (§4.10). */
const COMPATIBLE: FieldType[][] = [["text", "textarea", "email", "url", "phone"], ["number", "quantity"]];
export const compatible = (a: FieldType, b: FieldType) => a === b || COMPATIBLE.some((g) => g.includes(a) && g.includes(b));

/**
 * What an edit would do to a published name, said so it can be put right; null when it keeps them
 * all. A published question is known by what it is (its type and label), so a published key that
 * disappears while a new key turns up on the same question is a rename, and two published keys
 * trading questions is a swap: both refused. A published question removed, and a different one
 * added, is fine (past answers keep the old key). Moving questions is fine.
 */
export function breaksPublished(before: FormDefinition, after: FormDefinition, frozen: Frozen): string | null {
  if (!frozen.keys.size) return null;
  const was = placed(before), now = placed(after);
  const newcomers = [...now.values()].filter((f) => !was.has(f.key));
  for (const key of frozen.keys) {
    const b = was.get(key), a = now.get(key);
    if (b && a && !compatible(b.type, a.type)) return `"${key}" has been published as a ${b.type} question, so it can't become ${a.type}: past answers are stored under it. Add the new question with a key of its own instead (and remove "${key}" if it's no longer wanted).`;
    if (b && !a && newcomers.some((n) => what(n) === what(b))) return `"${key}" has been published, so its key stays "${key}": change its label, not its key.`;
    if (!b && a) return `"${key}" was the key of a published question that's been removed, so a new question can't have it. Give it another key.`;
    if (b && a && what(a) !== what(b)) {
      const other = [...frozen.keys].find((k) => k !== key && was.has(k) && now.has(k) && what(was.get(k)!) === what(a) && what(now.get(k)!) === what(b));
      if (other) return `"${key}" and "${other}" have been published, so each key stays with its question: put the keys back, and move the questions instead if their order should change.`;
    }
    if (b && a) {
      for (const [i, value] of b.options.entries()) {
        if (!frozen.options.has(optionName(key, value)) || a.options.includes(value)) continue;
        const there = a.options[i];
        if (there !== undefined && !b.options.includes(there)) return `The answer "${value}" of "${key}" has been published, so its value stays "${value}": change its label, not its value.`;
      }
    }
  }
  return null;
}

// ── The file ──────────────────────────────────────────────────────────────────
/** The one file the edit tool works on. */
export const FORM_FILE = "form.json";

/** The form as the model reads and edits it: the definition, pretty-printed. */
export const formText = (def: FormDefinition): string => JSON.stringify(def, null, 2);

/** Lines with their numbers, as the text editor tool's `view` shows a file (`cat -n`): from and to are 1-based and inclusive. */
export function numbered(text: string, from = 1, to?: number): string {
  const lines = text.split("\n");
  const last = Math.min(to ?? lines.length, lines.length);
  const out: string[] = [];
  for (let n = Math.max(1, from); n <= last; n++) out.push(`${String(n).padStart(6)}\t${lines[n - 1]}`);
  return out.join("\n");
}

// ── The tool's input ──────────────────────────────────────────────────────────
/** Each field the edit tool takes, once. */
const F = {
  path: z.string().max(200).describe(`Always ${FORM_FILE}`),
  view_range: z.tuple([z.number().int(), z.number().int()]).describe("view: the first and last line to show, 1-based; -1 as the last means to the end"),
  old_str: z.string().min(1).max(1_000_000).describe("str_replace: text in form.json to replace, exactly as it is there; it must appear once"),
  new_str: z.string().max(1_000_000).describe("str_replace: what replaces it"),
  insert_line: z.number().int().min(0).describe("insert: the line to insert after; 0 is the very start"),
  insert_text: z.string().max(1_000_000).describe("insert: the lines to insert"),
  file_text: z.string().max(1_000_000).describe("create: the whole of form.json, replacing what's there"),
};
const COMMANDS = ["view", "str_replace", "insert", "create"] as const;

/**
 * What the edit tool takes: the text editor tool's commands and their fields, exactly, so a model
 * trained on that tool uses it as it knows how.
 */
export const FormEdit = z.discriminatedUnion("command", [
  z.object({ command: z.literal("view"), path: F.path.optional(), view_range: F.view_range.optional() }),
  z.object({ command: z.literal("str_replace"), path: F.path.optional(), old_str: F.old_str, new_str: F.new_str }),
  z.object({ command: z.literal("insert"), path: F.path.optional(), insert_line: F.insert_line, insert_text: F.insert_text }),
  z.object({ command: z.literal("create"), path: F.path.optional(), file_text: F.file_text }),
]);
export type FormEdit = z.infer<typeof FormEdit>;

/**
 * The same fields as one object, for a tool whose input has to be one (MCP's edit_form adds the
 * form and its etag): which fields go with which command is FormEdit's to check.
 */
export const FormEditFields = {
  command: z.enum(COMMANDS).describe("view shows form.json with line numbers; str_replace, insert and create change it"),
  path: F.path.optional(),
  view_range: F.view_range.optional(),
  old_str: F.old_str.optional(),
  new_str: F.new_str.optional(),
  insert_line: F.insert_line.optional(),
  insert_text: F.insert_text.optional(),
  file_text: F.file_text.optional(),
};

export interface EditContext {
  /** Names already published (frozenBy of the latest revision). */
  frozen?: Frozen;
  /** The site's currency: the form is checked as it would publish (§5.2). */
  siteCurrency?: string;
}

export type FormEditResult =
  /** Nothing to change (view, or an edit that leaves the text as it was): `text` is what to tell the model. */
  | { ok: true; changed: false; text: string }
  /** The new definition, what the checker finds on it, and what to tell the model. */
  | { ok: true; changed: true; def: FormDefinition; issues: Issue[]; text: string }
  /** Refused: nothing changed, and `text` says why. */
  | { ok: false; text: string };

/** The most of form.json a model may make: the same as a draft save (256 kB). */
const MAX_TEXT = 256 * 1024;
const refused = (text: string): FormEditResult => ({ ok: false, text });
const SEAFORMS_OWN = ["id", "revision", "hash"] as const;

/** Runs one edit on a form: view it, or change its text and keep the result if it's still a form that keeps its published names. */
export function editForm(def: FormDefinition, input: unknown, ctx: EditContext = {}): FormEditResult {
  const parsed = FormEdit.safeParse(input);
  if (!parsed.success) return refused(`That isn't an edit this tool takes: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}.`);
  const edit = parsed.data;
  if (edit.path !== undefined && edit.path.replace(/^\/+/, "") !== FORM_FILE) return refused(`There's one file, ${FORM_FILE}: the form.`);
  const text = formText(def);
  const lines = text.split("\n");

  switch (edit.command) {
    case "view": {
      if (!edit.view_range) return { ok: true, changed: false, text: numbered(text) };
      const [from, to] = edit.view_range;
      const last = to === -1 ? lines.length : to;
      if (from < 1 || from > lines.length || last < from || last > lines.length) return refused(`${FORM_FILE} has ${lines.length} lines: ask for lines between 1 and ${lines.length}.`);
      return { ok: true, changed: false, text: numbered(text, from, last) };
    }
    case "str_replace": {
      const n = text.split(edit.old_str).length - 1;
      if (n === 0) return refused(`No match for old_str in ${FORM_FILE}: it must match the file exactly, spaces and line breaks included. Nothing changed.`);
      if (n > 1) return refused(`old_str is in ${FORM_FILE} ${n} times. Include more of the text around it so it matches once. Nothing changed.`);
      const at = text.indexOf(edit.old_str);
      return accept(def, text.slice(0, at) + edit.new_str + text.slice(at + edit.old_str.length), "edit", ctx);
    }
    case "insert": {
      if (edit.insert_line > lines.length) return refused(`${FORM_FILE} has ${lines.length} lines: insert_line is between 0 and ${lines.length}. Nothing changed.`);
      const add = edit.insert_text.endsWith("\n") ? edit.insert_text.slice(0, -1) : edit.insert_text;
      return accept(def, [...lines.slice(0, edit.insert_line), add, ...lines.slice(edit.insert_line)].join("\n"), "edit", ctx);
    }
    case "create":
      return accept(def, edit.file_text, "whole", ctx);
  }
}

/** Keeps the new text if it's still the same form, in good shape: else says why not. */
function accept(before: FormDefinition, next: string, how: "edit" | "whole", ctx: EditContext): FormEditResult {
  if (next.length > MAX_TEXT) return refused(`That would make ${FORM_FILE} over 256 kB. Nothing changed.`);
  let raw: unknown;
  try { raw = JSON.parse(next); } catch (e) { return refused(`That would leave ${FORM_FILE} as invalid JSON (${(e as Error).message}). Nothing changed.`); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return refused(`${FORM_FILE} has to be one JSON object, the FormDefinition. Nothing changed.`);
  const obj = raw as Record<string, unknown>;
  delete obj.$schema;
  if (how === "whole") {
    // A whole new file (a template, or a form written out): it becomes this form, so it keeps this form's own id, revision and hash.
    for (const k of SEAFORMS_OWN) { if (before[k] === undefined) delete obj[k]; else obj[k] = before[k]; }
    // Left out, as the guide says to: the form stays where it is.
    obj.locale ??= before.locale;
    obj.timezone ??= before.timezone;
  } else if (SEAFORMS_OWN.some((k) => obj[k] !== before[k])) {
    return refused(`Leave "id", "revision" and "hash" as they are: Seaforms sets them. Nothing changed.`);
  }
  const checked = FormDefinition.safeParse(obj);
  if (!checked.success) {
    const said = checked.error.issues.flatMap((i) => leaves(i, [])).slice(0, 8).map((i) => `- ${pathText(i.path) || "(the form)"}: ${i.message}`);
    return refused(`That isn't a valid FormDefinition, so nothing changed:\n${said.join("\n")}`);
  }
  // The model's own order of keys is kept (the parsed copy would reorder them), so the text it
  // knows still matches for its next edit.
  const def = obj as FormDefinition;
  const broken = ctx.frozen ? breaksPublished(before, def, ctx.frozen) : null;
  if (broken) return refused(`${broken} Nothing changed.`);
  const was = formText(before), now = formText(def);
  if (now === was) return { ok: true, changed: false, text: "That leaves the form as it was." };
  const issues = checkDefinition(ctx.siteCurrency ? withSiteCurrency(def, ctx.siteCurrency) : def);
  return { ok: true, changed: true, def, issues, text: `${FORM_FILE} has been changed. Around the change it now reads:\n${around(was, now)}\n\n${checkerSays(issues)}` };
}

type ZodIssue = z.core.$ZodIssue;
const pathText = (path: PropertyKey[]) => path.map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`)).join("").replace(/^\./, "");

/**
 * The issues under a union that failed, from the branch that was meant: a block is a question, a
 * group or content by its "kind", so the branch whose "kind" matched says what's really wrong (zod
 * alone says only "Invalid input").
 */
function leaves(i: ZodIssue, base: PropertyKey[]): { path: PropertyKey[]; message: string }[] {
  const at = [...base, ...i.path];
  if (i.code !== "invalid_union" || !i.errors.length) return [{ path: at, message: i.message }];
  const meant = i.errors.filter((branch) => !branch.some((x) => x.path.length === 1 && x.path[0] === "kind"));
  const pick = (meant.length ? meant : i.errors).reduce((a, b) => (b.length < a.length ? b : a));
  return pick.flatMap((x) => leaves(x, at));
}

/** The changed lines of the new text with a few lines either side, numbered: what the text editor tool shows after an edit. */
function around(was: string, now: string): string {
  const a = was.split("\n"), b = now.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length - 1, endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) { endA--; endB--; }
  const from = Math.max(0, start - 3);
  const to = Math.min(b.length - 1, Math.max(endB, start) + 3);
  const shown = Math.min(to, from + 59);
  return numbered(now, from + 1, shown + 1) + (shown < to ? `\n(${to - shown} more changed lines: view to see them)` : "");
}

/** What the publish checker finds, for the model: errors stop the form being published. */
export function checkerSays(issues: Issue[]): string {
  const errors = issues.filter((i) => i.severity === "error"), warnings = issues.filter((i) => i.severity === "warning");
  if (!errors.length && !warnings.length) return "The checker found nothing to fix.";
  const line = (i: Issue) => `- ${i.message}${i.path ? ` (at ${i.path})` : ""}`;
  return [
    errors.length ? `The checker found ${errors.length} error${errors.length === 1 ? "" : "s"}, which stop the form being published. Fix them:\n${errors.slice(0, 15).map(line).join("\n")}` : "",
    warnings.length ? `Warnings (the form can still be published):\n${warnings.slice(0, 5).map(line).join("\n")}` : "",
  ].filter(Boolean).join("\n");
}

/**
 * Our own AI's chat (docs/api.md §8.15b): what the builder and the server say to each other, and the
 * tools that change the form, run wherever the form is. In the builder each one is an edit through
 * its editor (live, undoable, checked like a click); for a draft the server runs the same function
 * on the draft it holds. The model's tools are listed once, in the server (apps/api/src/ai.ts).
 */
import { z } from "zod";
import type { Issue } from "./check.ts";
import { editForm, FORM_FILE, formText, numbered, checkerSays, type EditContext } from "./form-edit.ts";
import type { FormDefinition } from "./schema.ts";

/** Anthropic's text editor tool, on form.json (src/form-edit.ts). */
export const EDIT_TOOL = "str_replace_based_edit_tool";
/** Makes the form a copy of a template; the server finds the template, the form's holder runs it. */
export const USE_TEMPLATE_TOOL = "use_template";
/** Names the form in Seaforms. */
export const NAME_FORM_TOOL = "name_form";
/** The tools that change the form, run where the form is. */
export const FORM_TOOLS: ReadonlySet<string> = new Set([EDIT_TOOL, USE_TEMPLATE_TOOL, NAME_FORM_TOOL]);

/** A call to one of the form's tools, as the server hands it over: a template's definition comes with use_template. */
export interface FormToolCall {
  id: string;
  name: string;
  input: unknown;
  template?: { name: string; definition: Record<string, unknown> };
}

/** What running it did: what to tell the model, and the new definition or name when there is one. */
export interface FormToolRun {
  ok: boolean;
  text: string;
  def?: FormDefinition;
  issues?: Issue[];
  name?: string;
}

/** Runs one of the form's tools on a definition. Pure: the builder applies `def` through its editor, the server keeps it. */
export function runFormTool(def: FormDefinition, call: FormToolCall, ctx: EditContext = {}): FormToolRun {
  if (call.name === EDIT_TOOL) {
    const r = editForm(def, call.input, ctx);
    return r.ok && r.changed ? { ok: true, text: r.text, def: r.def, issues: r.issues } : { ok: r.ok, text: r.text };
  }
  if (call.name === USE_TEMPLATE_TOOL) {
    if (!call.template) return { ok: false, text: "There's no such template. list_templates gives the slugs and ids." };
    // The questions are the template's; where the form is stays its own.
    const copy = { ...call.template.definition, locale: def.locale, timezone: def.timezone };
    const r = editForm(def, { command: "create", path: FORM_FILE, file_text: JSON.stringify(copy) }, ctx);
    if (!r.ok) return { ok: false, text: r.text };
    const now = r.changed ? r.def : def;
    return {
      ok: true,
      text: `This form is now a copy of the ${call.template.name} template. ${FORM_FILE} as it is now:\n${numbered(formText(now))}\n\n${checkerSays(r.changed ? r.issues : [])}`,
      ...(r.changed ? { def: r.def, issues: r.issues } : {}),
    };
  }
  if (call.name === NAME_FORM_TOOL) {
    const name = typeof (call.input as { name?: unknown } | null)?.name === "string" ? (call.input as { name: string }).name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    return name ? { ok: true, text: `It's called ${name} now.`, name } : { ok: false, text: "Give the form a name: a few words." };
  }
  return { ok: false, text: `There's no tool ${call.name}.` };
}

// ── The wire: POST /v1/ai/chat answers these, one JSON object a line ─────────────
/** How many AI messages the workspace has used, of how many (packages/core plans: aiMessages). */
export interface AiAllowance { used: number; limit: number; per: "ever" | "month"; available: boolean }

export type ChatEvent =
  /** First: the chat this is, and the allowance after this message. */
  | { type: "chat"; chatId: string; allowance: AiAllowance }
  /** Words of the reply as they come. */
  | { type: "text"; text: string }
  /** A form tool for the builder to run (then it sends the results back). */
  | { type: "tool"; call: FormToolCall }
  /** A tool the server ran itself (the templates), for the builder to show. */
  | { type: "ran"; id: string; name: string; input: unknown; ok: boolean }
  /** The reply has ended: or paused for the builder's results ("tool_use"). */
  | { type: "done"; stop: ChatStop }
  | { type: "error"; code: string; message: string };

/**
 * Why a reply ended. "tool_use": waiting for the builder to run its tools; "max_steps": it took
 * more steps than one message may (saying "go on" continues); "max_tokens": it ran too long;
 * "refusal": the model declined.
 */
export type ChatStop = "end_turn" | "tool_use" | "max_steps" | "max_tokens" | "refusal";

/** The builder's answer to the form tools it was given. */
export interface ToolResultIn { id: string; content: string; isError?: boolean }

/** At most this many characters of results in one round: about what the tools can return (a whole form, numbered, and the checker's word). */
export const RESULTS_MAX = 300_000;
const CUT = "\n… (cut here: too long to send)";

/** A round's results, kept within RESULTS_MAX by cutting the longest first: they must always be sent, so the reply can carry on. */
export function fitResults(results: ToolResultIn[]): ToolResultIn[] {
  const out = results.map((r) => ({ ...r }));
  for (let total = out.reduce((n, r) => n + r.content.length, 0); total > RESULTS_MAX;) {
    const longest = out.reduce((a, b) => (b.content.length > a.content.length ? b : a));
    const keep = Math.max(0, longest.content.length - (total - RESULTS_MAX) - CUT.length);
    total -= longest.content.length;
    longest.content = longest.content.slice(0, keep) + CUT;
    total += longest.content.length;
  }
  return out;
}

/** POST /v1/ai/chat's body: a message, with the form as the builder has it; or the results of the form tools it was handed. */
export const ChatRequest = z.union([
  z.strictObject({
    formId: z.string().max(40), chatId: z.string().max(40).optional(),
    message: z.string().trim().min(1, "Say what to change.").max(4000),
    /** The form as the builder has it now, saved or not. */
    form: z.record(z.string(), z.unknown()),
    selected: z.strictObject({ key: z.string().max(60), label: z.string().max(300) }).optional(),
  }),
  z.strictObject({
    formId: z.string().max(40), chatId: z.string().max(40),
    results: z.array(z.strictObject({ id: z.string().max(100), content: z.string().max(RESULTS_MAX), isError: z.boolean().optional() })).min(1).max(30)
      .refine((rs) => rs.reduce((n, r) => n + r.content.length, 0) <= RESULTS_MAX, `results: ${RESULTS_MAX} characters at most in all`),
  }),
]);
export type ChatRequest = z.input<typeof ChatRequest>;

/** A chat as the builder shows it (GET /v1/ai/chat). */
export interface ChatView { id: string; messages: ShownMessage[] }
export type ShownMessage = { role: "user"; text: string } | { role: "assistant"; parts: ShownPart[] };
export type ShownPart = { type: "text"; text: string } | { type: "tool"; id: string; name: string; input: unknown; ok: boolean };

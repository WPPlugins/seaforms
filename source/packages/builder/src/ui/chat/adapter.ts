/**
 * Ask AI's model, for assistant-ui: our server's chat (api.md §8.15b). One run is one message the
 * person sends and the whole reply to it. The server streams it; each form tool it hands over runs
 * here, through the editor, so the change shows at once, is checked like a click, and joins the
 * reply's one undo step; then the results go back and the reply carries on in a new stream.
 *
 * No React here: the editor is read through a function, so tests drive it with a stand-in.
 */
import type { ChatModelAdapter, ChatModelRunResult, ThreadMessageLike } from "@assistant-ui/react";
import { allFields, EDIT_TOOL, fitResults, NAME_FORM_TOOL, runFormTool, USE_TEMPLATE_TOOL, type AiAllowance, type ChatRequest, type ChatStop, type FormDefinition, type FormToolCall, type FormToolRun, type ShownMessage, type ToolResultIn } from "@seaforms/core";
import { ApiProblem, SignedOut } from "../../api.ts";
import type { Doc } from "../../model.ts";
import type { Editor } from "../useEditor.ts";

type Part = NonNullable<ChatModelRunResult["content"]>[number];

/** What a tool call did, as its line in the reply shows it. */
export interface ToolShown { ok: boolean; said: string; ref?: string }

/** What the adapter needs of the editor: the form as it is now, and the ways to change it. */
export type ChatEditor = Pick<Editor, "doc" | "frozen" | "siteCurrency" | "selection" | "apply" | "rename">;

export interface ChatDeps {
  chat(body: ChatRequest, signal?: AbortSignal): AsyncIterable<import("@seaforms/core").ChatEvent>;
  formId: string;
  /** The editor as it is now: each tool runs on the latest form. */
  editor(): ChatEditor;
  /** The chat this is: set by the server's first event, kept for the next message. */
  chatId: { current: string | undefined };
  onAllowance(a: AiAllowance): void;
  /** What each change did to the form, by its call's id, for the reply's Undo. */
  changes: Map<string, Change>;
}

/**
 * A change a reply made: the form before and after, and whether it started its own undo step. A
 * reply's changes are one step, unless the person changed the form (or undid) while it was coming:
 * then the next change starts another, and the reply's action bar says so.
 */
export interface Change { before: Doc; after: Doc; newStep: boolean }

/**
 * What a reply's own Undo can do, given its calls in order and the form as it is now: undo it while
 * the form is just as the reply left it, redo it once it's undone, nothing once the form has moved on
 * (or the reply changed nothing). If the person changed the form while it came, the reply is several
 * undo steps and its Undo would take their change too, so it says how many instead.
 */
export type ReplyUndo = { can: "undo" } | { can: "redo" } | { can: "split"; steps: number } | null;

export function replyUndo(changes: ReadonlyMap<string, Change>, callIds: readonly string[], doc: Doc): ReplyUndo {
  const made = callIds.flatMap((id) => changes.get(id) ?? []);
  if (!made.length) return null;
  const steps = made.filter((c) => c.newStep).length;
  if (steps > 1) return { can: "split", steps };
  if (doc === made.at(-1)!.after) return { can: "undo" };
  if (doc === made[0]!.before) return { can: "redo" };
  return null;
}

// ── What a call did, in words ────────────────────────────────────────────────────

type Field = { key: string; label: string };
const fieldsOf = (def: FormDefinition) => new Map(allFields(def).map((f) => [f.key, { label: f.label, json: JSON.stringify(f) }]));
const quoted = (label: string) => `“${label.length > 40 ? `${label.slice(0, 39)}…` : label}”`;

/** "Added “Phone”", "Changed “Message” and 2 more", or "Changed the form" when no question changed. */
export function changeSaid(before: FormDefinition, after: FormDefinition): { said: string; ref?: string } {
  const a = fieldsOf(before), b = fieldsOf(after);
  const added: Field[] = [], changed: Field[] = [], removed: Field[] = [];
  for (const [key, f] of b) { const was = a.get(key); if (!was) added.push({ key, label: f.label }); else if (was.json !== f.json) changed.push({ key, label: f.label }); }
  for (const [key, f] of a) if (!b.has(key)) removed.push({ key, label: f.label });
  const n = added.length + changed.length + removed.length;
  const more = n > 1 ? ` and ${n - 1} more` : "";
  if (added[0]) return { said: `Added ${quoted(added[0].label)}${more}`, ref: added[0].key };
  if (changed[0]) return { said: `Changed ${quoted(changed[0].label)}${more}`, ref: changed[0].key };
  if (removed[0]) return { said: `Removed ${quoted(removed[0].label)}${more}` };
  return { said: "Changed the form" };
}

/** A call's line before (or without) its result: what it set out to do. */
export function callSaid(name: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>;
  if (name === EDIT_TOOL) return i.command === "view" ? "Read the form" : "Changed the form";
  if (name === USE_TEMPLATE_TOOL) return "Started from a template";
  if (name === NAME_FORM_TOOL) return typeof i.name === "string" ? `Named it ${quoted(i.name)}` : "Named the form";
  if (name === "list_templates") return "Looked through the templates";
  if (name === "get_template") return "Read a template";
  return "Worked on the form";
}

// ── The chat as it was, for the thread ───────────────────────────────────────────

/**
 * A chat the server kept (GET /v1/ai/chat), as assistant-ui's messages. What each edit changed isn't
 * kept, so edits in a row show as one line ("Made 6 changes") rather than six alike.
 */
export function threadOf(messages: ShownMessage[]): ThreadMessageLike[] {
  return messages.map((m): ThreadMessageLike => {
    if (m.role === "user") return { role: "user", content: m.text };
    type Out = { type: "text"; text: string } | { type: "tool-call"; toolCallId: string; toolName: string; args: never; result: ToolShown };
    const content: Out[] = [];
    let run = 0;
    for (const p of m.parts) {
      if (p.type === "text") { content.push({ type: "text", text: p.text }); run = 0; continue; }
      const edit = p.name === EDIT_TOOL && p.ok && (p.input as { command?: string } | null)?.command !== "view";
      const last = content.at(-1);
      if (edit && run && last?.type === "tool-call") { run++; last.result = { ok: true, said: `Made ${run} changes` }; continue; }
      run = edit ? 1 : 0;
      content.push({ type: "tool-call", toolCallId: p.id, toolName: p.name, args: (p.input ?? {}) as never, result: { ok: p.ok, said: callSaid(p.name, p.input) } });
    }
    return { role: "assistant", status: { type: "complete", reason: "stop" }, content };
  });
}

// ── The adapter ──────────────────────────────────────────────────────────────────

const STOPPED: Partial<Record<ChatStop, string>> = {
  max_steps: "That took more steps than one message can. Say “go on” and I'll carry on.",
  max_tokens: "That reply ran too long, so it stopped. Ask for a smaller change, or say “go on”.",
  refusal: "I can't help with that one.",
};

let groups = 0;

export function chatModel(deps: ChatDeps): ChatModelAdapter {
  return {
    async *run({ messages, abortSignal }) {
      const last = messages.at(-1);
      const said = last?.role === "user" ? last.content.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n").trim() : "";
      // Every change in this reply is one step for undo.
      const group = { group: `ai-${Date.now().toString(36)}-${++groups}` };
      let parts: Part[] = [];
      const text = (t: string) => {
        const end = parts.at(-1);
        parts = end?.type === "text" ? [...parts.slice(0, -1), { type: "text", text: end.text + t }] : [...parts, { type: "text", text: t }];
      };
      const call = (id: string, name: string, input: unknown, shown: ToolShown) => {
        parts = [...parts, { type: "tool-call", toolCallId: id, toolName: name, args: (input ?? {}) as never, argsText: JSON.stringify(input ?? {}), result: shown, ...(shown.ok ? {} : { isError: true }) }];
      };
      const update = (): ChatModelRunResult => ({ content: parts });
      const ended = (status: ChatModelRunResult["status"]): ChatModelRunResult => ({ content: parts, ...(status ? { status } : {}) });

      const ed0 = deps.editor();
      const sel = ed0.selection?.kind === "block" ? fieldsOf(ed0.doc.def).get(ed0.selection.id) : undefined;
      let body: ChatRequest = {
        formId: deps.formId, ...(deps.chatId.current ? { chatId: deps.chatId.current } : {}), message: said, form: ed0.doc.def,
        ...(sel && ed0.selection?.kind === "block" ? { selected: { key: ed0.selection.id, label: sel.label } } : {}),
      };
      try {
        for (;;) {
          const results: ToolResultIn[] = [];
          let stop: ChatStop | null = null;
          for await (const e of deps.chat(body, abortSignal)) {
            if (e.type === "chat") { deps.chatId.current = e.chatId; deps.onAllowance(e.allowance); }
            else if (e.type === "text") { text(e.text); yield update(); }
            else if (e.type === "ran") { call(e.id, e.name, e.input, { ok: e.ok, said: callSaid(e.name, e.input) }); yield update(); }
            else if (e.type === "tool") {
              const r = await runHere(deps, e.call, group);
              results.push({ id: e.call.id, content: r.text, ...(r.ok ? {} : { isError: true }) });
              call(e.call.id, e.call.name, e.call.input, r.shown);
              yield update();
            } else if (e.type === "done") stop = e.stop;
            else if (e.type === "error") { yield ended({ type: "incomplete", reason: "error", error: e.message }); return; }
          }
          if (stop === "tool_use" && results.length && deps.chatId.current) { body = { formId: deps.formId, chatId: deps.chatId.current, results: fitResults(results) }; continue; }
          const note = stop ? STOPPED[stop] : undefined;
          if (note) text(parts.length ? `\n\n${note}` : note);
          yield ended(stop === "end_turn" || note ? { type: "complete", reason: "stop" } : { type: "incomplete", reason: "other", error: "The reply stopped part way. Try again." });
          return;
        }
      } catch (e) {
        if (abortSignal.aborted) { yield ended({ type: "incomplete", reason: "cancelled" }); return; }
        const message = e instanceof SignedOut ? "Sign in to Seaforms again to use Ask AI." : e instanceof ApiProblem ? e.message : "Couldn't reach Seaforms. Check your connection and try again.";
        yield ended({ type: "incomplete", reason: "error", error: message });
      }
    },
  };
}

/** Runs one of the form's tools on the form as it is now, through the editor. */
async function runHere(deps: ChatDeps, call: FormToolCall, group: { group: string }): Promise<FormToolRun & { shown: ToolShown }> {
  const ed = deps.editor();
  const ctx = { frozen: ed.frozen, siteCurrency: ed.siteCurrency };
  if (call.name === NAME_FORM_TOOL) {
    const r = runFormTool(ed.doc.def, call, ctx);
    if (!r.ok || !r.name) return { ...r, shown: { ok: false, said: "Couldn't name the form" } };
    try {
      await ed.rename({ name: r.name });
      return { ...r, shown: { ok: true, said: `Named it ${quoted(r.name)}` } };
    } catch (e) {
      return { ok: false, text: `Not renamed: ${e instanceof Error ? e.message : "it didn't save"}`, shown: { ok: false, said: "Couldn't rename the form" } };
    }
  }
  let r: FormToolRun = { ok: false, text: "Nothing ran." };
  let before: Doc | null = null, after: Doc | null = null;
  const newStep = ed.apply((d) => {
    r = runFormTool(d.def, call, ctx);
    if (!r.def) return d;
    before = d;
    after = { def: r.def };
    const said = changeSaid(d.def, r.def);
    return said.ref ? { doc: after, ref: said.ref } : { doc: after };
  }, group);
  const done = r as FormToolRun;
  if (before && after) {
    deps.changes.set(call.id, { before, after, newStep });
    const said = call.name === USE_TEMPLATE_TOOL ? { said: `Started from the ${call.template?.name ?? "chosen"} template` } : changeSaid((before as Doc).def, (after as Doc).def);
    return { ...done, shown: { ok: true, ...said } };
  }
  if (!done.ok) return { ...done, shown: { ok: false, said: "Tried a change that didn't fit, and said why" } };
  return { ...done, shown: { ok: true, said: call.name === EDIT_TOOL && (call.input as { command?: string })?.command === "view" ? "Read the form" : "Left the form as it was" } };
}

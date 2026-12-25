/**
 * A form drawn at one step, as its markup reads before the script runs: for the builder's preview.
 * It never talks to our server and can show what visitors only see on some paths. Calculations and
 * prices in text are filled from the starting answers, so the owner sees them work (a visitor's
 * page fills them once they start).
 */
import { tokenValues } from "@seaforms/core";
import { sampleBooking } from "./booking.tsx";
import { FormMarkup, type View } from "./markup.tsx";
import { initialView, prepareDefinition } from "./form-body.tsx";
import { screensOf } from "./screens.ts";

export interface FormPreviewProps {
  /** A draft or a published definition. */
  schema: unknown;
  /** The step shown, by index. Default: the first a visitor sees. */
  step?: number;
  /** Conversational forms: the question shown, by key or block id. */
  screen?: string;
  /** Show this ending (the thank-you) instead of a step. */
  ending?: string;
  /** Show steps and questions that only appear on some paths, too. */
  showAll?: boolean;
  /** Keeps element ids apart from another copy of the same form on the page. */
  instance?: string;
  headingLevel?: 2 | 3 | 4;
}

export function FormPreview({ schema, step, screen, ending, showAll, instance, headingLevel }: FormPreviewProps) {
  const def = prepareDefinition(schema);
  const base = initialView(def, { instance: instance ?? "preview", headingLevel: headingLevel ?? 2 });
  // Showing everything: a question hidden on this path is shown as it would be once it shows (a
  // question that's always required is marked required, not optional).
  const always = new Set<string>();
  const mark = (blocks: readonly unknown[]) => {
    for (const b of blocks as { kind: string; key?: string; required?: boolean; blocks?: unknown[] }[]) {
      if (b.kind === "field" && b.key && b.required === true) always.add(b.key);
      if (b.kind === "group" && b.blocks) mark(b.blocks);
    }
  };
  for (const s of def.steps) mark(s.blocks);
  const ev = showAll
    ? { ...base.ev, steps: base.ev.steps.map((s) => ({ ...s, visible: true })), blocks: Object.fromEntries(Object.entries(base.ev.blocks).map(([k, b]) => [k, { ...b, visible: true, required: b.visible ? b.required : always.has(k) }])) }
    : base.ev;
  const active = step !== undefined && step >= 0 && step < def.steps.length ? step : base.active;
  const convo = def.presentation.mode === "conversational";
  const shown = convo ? (screen ?? screensOf(def).find((x) => x.step === active)?.id) : undefined;
  const { screen: _first, ...rest } = base;
  // A booking question shows a made-up month of free times, as a visitor would see it once times load.
  const worked = new Set([...(def.variables ?? []).map((x) => x.name), "subtotal", "total", "tax", "deposit", "balance"]);
  const tokens = Object.fromEntries(Object.entries(tokenValues(def, base.ev)).filter(([k]) => worked.has(k)));
  // Save and finish later shows as it will once a visitor's session offers it.
  const v: View = { ...rest, ev, active, tokens, reviewing: true, booking: sampleBooking(), pay: { state: "preview", testMode: false }, ...(def.presentation.saveResume === true ? { linkOffered: true } : {}), ...(shown ? { screen: shown } : {}), ...(ending ? { done: ending } : {}) };
  return <FormMarkup v={v} formProps={{ onSubmit: (e) => e.preventDefault(), noValidate: true }} />;
}

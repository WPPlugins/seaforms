/**
 * The inspector: what's selected, edited in place. A question has its words, then what's particular
 * to its type, then when it shows, then its data name. Every change goes through the model, so it
 * can be undone and the preview follows straight away.
 */
import { deletedWith, leftToChange } from "./words.ts";
import { useRef, useState, type ReactNode } from "react";
import { billingEmailOptions, dropdownPrompt, FILE_LIMIT_MB, isFileRule, stepFields, type Asset, type BillingEmailBlock, type Check, type Condition, type Content, type Field, type FieldType, type FormDefinition, type Group, type PatternPresets, type Step } from "@seaforms/core";
import { ACCEPT_PRESETS, CONTENT_KINDS, KINDS, kindOf, ownKinds } from "../catalog.ts";
import type { Spot, Trip } from "../arriving.ts";
import { asShare, FormulaEditor, ShareBox, startExpr, type Share } from "./Amount.tsx";
import { PlanBadge, usePlan } from "./plan.tsx";
import {
  addCheck, addOption, changeType, comparable, deleteBlock, deleteCheck, deleteEnding, deleteStep, describePicture, duplicateBlock, fields, locate, moveOption, moveOptionTo, NO_PREFILL, putInGroup, removeOption, requireWhen,
  setBlockPicture, setOptionPicture, setRequireWhen, setShowWhen, showWhen, takePricesOff, ungroup, updateCheck, updateContent, updateEnding, updateField, updateOption, updateStep, type Comparable, type Doc, type FieldPatch, type Picture,
  wontPublish,
} from "../model.ts";
import type { Problem } from "../problems.ts";
import { ConditionEditor, firstRow } from "./ConditionEditor.tsx";
import { answeredRow } from "./conditions.ts";
import { Button, CopyIcon, GroupIcon, IconButton, LockIcon, Menu, MenuItem, NumberInput, Row, Section, Segmented, Select, Text, TickList, Toggle, TrashIcon, Setting } from "./controls.tsx";
import { Grip, Reorder, useRow } from "./drag.tsx";
import { KindIcon } from "./icons.tsx";
import { ListInput } from "./ListInput.tsx";
import { PicturePicker } from "./PicturePicker.tsx";
import { BrowserFills, DaysOff, forcedNews, Messages, NumberRow, Said, StartsWith, TextRow, useRefusal } from "./QuestionSettings.tsx";
import { SummaryOptions } from "./SummaryOptions.tsx";
import { insertable, TokenField, type TokenFieldHandle } from "./tokens.tsx";
import type { Editor } from "./useEditor.ts";

export function Inspector({ ed }: { ed: Editor }) {
  const s = ed.selection;
  const { def } = ed.doc;
  let body: React.ReactNode = <p className="sfb-note" style={{ margin: 12 }}>Pick a question, a step or a thank-you to edit it.</p>;
  if (s?.kind === "block") {
    const p = findBlock(def, s.id);
    if (p?.kind === "field") body = <FieldInspector key={`f${ed.focus}`} ed={ed} f={p} />;
    else if (p?.kind === "content") body = <ContentInspector key={`c${ed.focus}`} ed={ed} c={p} />;
    else if (p?.kind === "group") body = <GroupInspector key={`g${p.id}`} ed={ed} g={p} />;
  } else if (s?.kind === "step") body = <StepInspector key={s.id} ed={ed} id={s.id} />;
  else if (s?.kind === "ending") body = <EndingInspector key={s.id} ed={ed} id={s.id} />;
  return <aside className="sfb-inspector" aria-label="Inspector">{body}</aside>;
}

function findBlock(def: FormDefinition, ref: string) {
  for (const st of def.steps) for (const b of st.blocks) {
    if ((b.kind === "field" ? b.key : b.id) === ref) return b;
    if (b.kind === "group") for (const c of b.blocks) if ((c.kind === "field" ? c.key : c.id) === ref) return c;
  }
  return undefined;
}

export function Problems({ list }: { list: Problem[] }) {
  if (!list.length) return null;
  const tone = list.some((p) => p.severity === "error") ? "error" : "warning";
  return (
    <div className="sfb-problems" data-tone={tone} role="status">
      <ul>{list.map((p, i) => <li key={i}>{p.message}</li>)}</ul>
    </div>
  );
}

const WIDTHS = [{ value: "full", label: "Full" }, { value: "half", label: "Half" }, { value: "third", label: "Third" }] as const;
const PATTERNS: { value: (typeof PatternPresets)[number] | "none"; label: string }[] = [
  { value: "none", label: "Anything" }, { value: "digits", label: "Numbers only" }, { value: "letters", label: "Letters only" }, { value: "alphanumeric", label: "Letters and numbers" },
  { value: "postcode-au", label: "Australian postcode" }, { value: "postcode-uk", label: "UK postcode" }, { value: "zip-us", label: "US ZIP code" }, { value: "abn", label: "ABN" }, { value: "vat-eu", label: "EU VAT number" },
];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * Which days a date question offers: every day, weekdays or weekends at a click, or Custom for any
 * mix, one letter a day (the full name in its tooltip). Stored as the days it's closed (0 is Sunday).
 */
const DAY_SETS = { every: [], weekdays: [0, 6], weekends: [1, 2, 3, 4, 5] } as const;
function OpenDays({ closed, onChange }: { closed: number[]; onChange: (closed: number[]) => void }) {
  const key = [...closed].sort().join(",");
  const preset = (Object.keys(DAY_SETS) as (keyof typeof DAY_SETS)[]).find((k) => DAY_SETS[k].join(",") === key);
  const [custom, setCustom] = useState(!preset);
  const mode = custom || !preset ? "custom" : preset;
  return (
    <div className="sfb-stack">
      <Segmented label="Open on" value={mode} onChange={(m) => {
        if (m === "custom") { setCustom(true); return; }
        setCustom(false);
        onChange([...DAY_SETS[m]]);
      }} options={[{ value: "every", label: "All", title: "Every day" }, { value: "weekdays", label: "Weekdays" }, { value: "weekends", label: "Weekends" }, { value: "custom", label: "Custom" }]} />
      {mode === "custom" && (
        <div className="sfb-seg" role="group" aria-label="Days it's open">
          {DAY_NAMES.map((d, i) => {
            const open = !closed.includes(i);
            return <button key={d} type="button" role="checkbox" aria-checked={open} aria-label={d} data-tip={`${d}: ${open ? "open" : "closed"}`} onClick={() => {
              const next = new Set(closed);
              if (open) next.add(i); else next.delete(i);
              if (next.size === 7) return;
              onChange([...next].sort());
            }}>{d[0]}</button>;
          })}
        </div>
      )}
    </div>
  );
}

/** Never offered "Hide its label": the words beside a box are what's agreed to, and nobody sees a Hidden question. One saved with it can have it taken off. */
const NEEDS_LABEL = new Set<FieldType>(["consent", "checkbox", "hidden"]);
/** Drawn with a box or a list to type in, so it can have words in it until there's an answer. */
const BOXED = new Set<FieldType>(["text", "textarea", "email", "phone", "url", "number", "quantity", "date", "time"]);
const OWN_FORMAT = "Most browsers show their own format here instead.";

function FieldInspector({ ed, f }: { ed: Editor; f: Field }) {
  const { def } = ed.doc;
  const set = (patch: FieldPatch, coalesce?: string) => ed.apply((d) => updateField(d, f.key, patch, ed.frozen), coalesce ? `${f.key}:${coalesce}` : undefined);
  const mine = ed.problems.filter((p) => p.ref === f.key);
  const required = requireWhen(ed.doc, f.key), shown = showWhen(ed.doc, f.key);
  const frozen = ed.frozen.keys.has(f.key);
  const x = f as Field & Record<string, unknown>;
  const opt = (v: string) => (v.trim() === "" ? undefined : v);
  // A payment is always needed when there's something to pay, and only then (§5.7), so there's nothing to choose.
  const mayRequire = f.type !== "hidden" && f.type !== "payment";
  // Only a form that asks one question at a time draws a line above each, and not inside a group.
  const grouped = !!locate(def, f.key)?.group;
  const alone = def.presentation.mode === "conversational" && !grouped;
  const must = f.type === "checkbox" ? "Must be ticked" : "Required";
  return (
    <>
      <div className="sfb-insp-head">
        <TypeMenu def={def} f={f} onPick={(t) => ed.apply((d) => {
          const r = changeType(d, f.key, t, ed.frozen);
          // What this kind can't have, said rather than quietly gone.
          const lost = r.unlinked ? `It can’t be filled in from a link now${r.unlocked ? ", so visitors can change it" : ""}. Undo brings that back.` : r.unlocked ? "Visitors can change it now, as it starts empty. Undo brings that back." : null;
          const said = leftToChange("Changed", r.uses, "used it in a way that no longer fits")
            ?? (r.converted ? `Changed. ${r.converted === 1 ? "A rule that compared its answers now compares" : `${r.converted} rules that compared its answers now compare`} the words instead.` : null);
          if (said || lost) ed.say([said ?? "Changed.", lost].filter(Boolean).join(" "));
          return r;
        })} />
        {!grouped && <IconButton label="Put in a group" onClick={() => ed.apply((d) => putInGroup(d, f.key, ed.frozen))}><GroupIcon /></IconButton>}
        {f.type !== "payment" && <IconButton label="Duplicate" onClick={() => ed.apply((d) => duplicateBlock(d, f.key, ed.frozen))}><CopyIcon /></IconButton>}
        <IconButton label="Delete question" tone="danger" onClick={() => ed.apply((d) => {
          const r = deleteBlock(d, f.key);
          const said = deletedWith(r);
          if (said) ed.say(said);
          return { doc: r.doc, select: null };
        })}><TrashIcon /></IconButton>
      </div>
      <Problems list={mine} />
      <Section title="Question">
        <Row label={f.type === "consent" || f.type === "checkbox" ? "Label" : "Question"}>
          <Text value={f.label} multiline rows={2} invalid={mine.some((p) => p.prop === "label")} onChange={(v) => set({ label: v }, "label")} />
        </Row>
        {f.type !== "hidden" && <Row label="Help"><Text value={f.help ?? ""} placeholder="Shown under the question" multiline rows={2} onChange={(v) => set({ help: opt(v) }, "help")} /></Row>}
        {f.type !== "hidden" && (alone || f.intro !== undefined) && <Intro value={f.intro} onChange={(v) => set({ intro: v }, "intro")} />}
        {BOXED.has(f.type) && <Row label="Placeholder" hint={f.type === "date" || f.type === "time" ? OWN_FORMAT : undefined}><Text value={(x.placeholder as string) ?? ""} onChange={(v) => set({ placeholder: opt(v) }, "placeholder")} /></Row>}
        {mayRequire && <Row label={must} hint={forcedNews(f) ? "People couldn't send the form without joining, so nobody is added from this box." : undefined}><Toggle label={must} on={!!f.required} onChange={(v) => set({ required: v || undefined })} /></Row>}
        {f.type !== "hidden" && <Row label="Width"><Segmented label="Width" value={f.width ?? "full"} options={[...WIDTHS]} onChange={(w) => set({ width: w === "full" ? undefined : w })} /></Row>}
        {f.type !== "checkbox" && (f.labelHidden || !NEEDS_LABEL.has(f.type)) && <Row label="Hide its label" hint="Still read out to screen readers."><Toggle label="Hide its label" on={!!f.labelHidden} onChange={(v) => set({ labelHidden: v || undefined })} /></Row>}
        {f.type === "checkbox" && <PriceRow label="Price" hint="Added to the total when ticked." value={f.price} invalid={mine.some((p) => p.prop === "price")} onChange={(v) => set({ price: v }, "price")} />}
      </Section>

      <TypeSettings ed={ed} f={f} set={set} />

      <StartsWith f={f} set={set} mine={mine} />
      <Messages def={def} f={f} set={set} />

      <Section title={f.type === "hidden" ? "Kept when" : "Show when"} open={f.type !== "hidden" || !!shown || !!required}>
        <div style={{ padding: "0 12px" }}>
          <ConditionEditor def={def} reads={comparable(def, { shows: f.key })} value={shown} {...(f.type === "hidden" ? { says: "Kept when" } : {})} onChange={(c, k) => ed.apply((d) => setShowWhen(d, f.key, c), k && `${f.key}:show-${k}`)} />
          {f.type === "hidden" && <p className="sfb-hint">Otherwise it isn't saved.</p>}
        </div>
        {/* A Hidden question isn't given a Required when, but one that came with it (a template, an AI tool) can have it taken off. */}
        {((!f.required && mayRequire) || (required && f.type !== "payment")) && (
          <div style={{ padding: "8px 12px 0", display: "grid", gap: 6 }}>
            <span className="sfb-muted">{f.type === "checkbox" ? "Must be ticked when" : "Required when"}</span>
            <ConditionEditor def={def} reads={comparable(def, { requires: f.key })} value={required} empty="Never" onChange={(c, k) => ed.apply((d) => setRequireWhen(d, f.key, c), k && `${f.key}:require-${k}`)} />
          </div>
        )}
      </Section>

      <Section title="Data" open={false}>
        <Row label="Saved as" hint={frozen ? <span className="sfb-lock"><LockIcon /> Published: answers are stored under this name, so it can't change.</span> : "The name in exports, webhooks and integrations. Follows the question until you change it."}>
          <KeyInput value={f.key} disabled={frozen} onCommit={(k) => ed.apply((d) => updateField(d, f.key, { key: k }, ed.frozen))} />
        </Row>
        <Row label="Column title" hint="Its heading in Submissions and exports."><Text value={f.dataLabel ?? ""} placeholder={f.label} onChange={(v) => set({ dataLabel: opt(v) }, "dataLabel")} /></Row>
        {!NO_PREFILL.has(f.type) && <Row label="Fill from link" hint={x.prefill ? `…?${(x.prefill as { param: string }).param}=… fills this in.` : "A link parameter that fills this in."}><Text mono value={(x.prefill as { param?: string } | undefined)?.param ?? ""} placeholder="e.g. plan" onChange={(v) => set({ prefill: v.trim() ? { param: v.trim() } : undefined }, "prefill")} /></Row>}
        <BrowserFills f={f} set={set} />
      </Section>
    </>
  );
}

/** The line above a question that's asked on its own. */
function Intro({ value, onChange }: { value: string | undefined; onChange: (v: string | undefined) => void }) {
  return <Row label="Line above it" hint="A short line before the question, like a person would say it."><Text ariaLabel="Line above it" value={value ?? ""} maxLength={300} onChange={(v) => onChange(v.trim() ? v : undefined)} /></Row>;
}

/** A key box that only changes the key when you leave it (so it isn't renamed letter by letter). */
function KeyInput({ value, disabled, onCommit }: { value: string; disabled: boolean; onCommit: (k: string) => void }) {
  return (
    <input className="sfb-input sfb-mono" defaultValue={value} key={value} disabled={disabled} aria-label="Saved as" spellCheck={false}
      onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== value) onCommit(v); else e.target.value = value; }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { (e.target as HTMLInputElement).value = value; (e.target as HTMLInputElement).blur(); } }} />
  );
}

/**
 * A question's one price (a tick box's, or a number's price each): "+ Add a price" until it has one,
 * then its box, in the same row so nothing moves. Cleared and left, it goes back to the link.
 */
function PriceRow({ label, hint, value, invalid, onChange }: { label: string; hint?: string; value: number | undefined; invalid?: boolean; onChange: (v: number | undefined) => void }) {
  const [open, setOpen] = useState(false);
  if (value === undefined && !open) return <Row label={label}><button type="button" className="sfb-link" onClick={() => setOpen(true)}>+ Add a price</button></Row>;
  return (
    <Row label={label} hint={hint}>
      <NumberInput ariaLabel={label} value={value} min={0} placeholder="0" autoFocus={value === undefined} invalid={invalid}
        onFocus={() => setOpen(true)} onBlur={() => { if (value === undefined) setOpen(false); }} onChange={onChange} />
    </Row>
  );
}

function TypeSettings({ ed, f, set }: { ed: Editor; f: Field; set: (p: FieldPatch, c?: string) => void }) {
  const x = f as Field & Record<string, unknown>;
  // Each is held to what the form format takes (QuestionSettings.tsx): anything else stays in its box, with why.
  const num = (k: string, label: string, extra: { hint?: string; min?: number; max?: number; step?: number; placeholder?: string } = {}) => <NumberRow f={f} k={k} label={label} set={set} {...extra} />;
  const txt = (k: string, label: string, placeholder?: string, hint?: string) => <TextRow f={f} k={k} label={label} set={set} placeholder={placeholder} hint={hint} />;
  const mine = ed.problems.filter((p) => p.ref === f.key);
  const price = (k: string, label: string, hint?: string) => (
    <PriceRow label={label} hint={hint} value={x[k] as number | undefined} invalid={mine.some((p) => p.prop === k)} onChange={(v) => set({ [k]: v }, k)} />
  );
  switch (f.type) {
    case "text":
      return (
        <Section title="Answer" open={false}>
          <Row label="Must be"><Select label="Must be" value={f.pattern ?? "none"} options={PATTERNS} onChange={(v) => set({ pattern: v === "none" ? undefined : v })} /></Row>
          {num("minLength", "Shortest", { min: 0, hint: "Characters." })}
          {num("maxLength", "Longest", { min: 1, max: 5000, hint: "Characters." })}
        </Section>
      );
    case "textarea":
      return <Section title="Answer" open={false}>{num("minLength", "Shortest", { min: 0, hint: "Characters." })}{num("rows", "Box height", { min: 1, max: 20, placeholder: "4", hint: "Lines of text." })}{num("maxLength", "Longest", { min: 1, max: 20000, hint: "Characters." })}</Section>;
    case "phone":
      return <Section title="Answer" open={false}>{txt("defaultCountry", "Country", "AU", "Two letters: the country a number without +code is in.")}</Section>;
    case "number":
      return (
        <Section title="Answer">
          {num("min", "Lowest")}{num("max", "Highest")}{num("step", "In steps of", { min: 0 })}
          <Row label="Whole numbers"><Toggle label="Whole numbers only" on={!!f.integer} onChange={(v) => set({ integer: v || undefined })} /></Row>
          {txt("prefix", "Shown before", "$")}{txt("suffix", "Shown after", "m²")}
          {price("unitPrice", "Price each", "Adds this much to the total for each one.")}
        </Section>
      );
    case "quantity":
      return (
        <Section title="Answer">
          {num("min", "Fewest", { step: 1, placeholder: "0" })}{num("max", "Most", { step: 1 })}{num("step", "In steps of", { min: 1, step: 1, placeholder: "1", hint: "6 for packs of six." })}
          {txt("unitLabel", "Unit", "tickets")}
          {price("unitPrice", "Price each", "Adds this much to the total for each one.")}
        </Section>
      );
    case "choice":
      return <ChoiceSettings ed={ed} f={f} set={set} />;
    case "consent":
      return (
        <Section title="Wording">
          <TextRow f={f} k="body" label="Text" set={set} needed multiline rows={3} hint="**bold**, *italic* and [links](https://…) work." />
        </Section>
      );
    case "date":
      return (
        <Section title="Dates">
          {txt("min", "Earliest", "today", "A date (2026-12-01), today, or +3d, +2w, +1m from today.")}
          {txt("max", "Latest", "+6m")}
          <Row label="Open on" stack>
            <OpenDays closed={f.disabledWeekdays ?? []} onChange={(closed) => set({ disabledWeekdays: closed.length ? closed : undefined })} />
          </Row>
          <Row label="Days off" stack hint="Days nobody can pick, like public holidays.">
            <DaysOff days={f.blockedDates ?? []} locale={ed.doc.def.locale} onChange={(days) => set({ blockedDates: days.length ? days : undefined })} />
          </Row>
        </Section>
      );
    case "time":
      return <Section title="Times">{txt("min", "Earliest", "09:00")}{txt("max", "Latest", "17:00")}{num("stepMinutes", "Every", { min: 1, step: 1, hint: "Minutes between the times offered." })}</Section>;
    case "file": {
      const accept = new Set(f.accept);
      // Every kind no ticked box stands for, so each one it takes can be seen, and taken out by itself.
      const ticked = ACCEPT_PRESETS.filter((p) => ownKinds(p).every((a) => accept.has(a)));
      const others = f.accept.filter((a) => !ticked.some((p) => p.accept.includes(a)));
      return (
        <Section title="Files">
          <Row label="Accepts" stack>
            <div className="sfb-checks">
              {ACCEPT_PRESETS.map((p) => {
                const own = ownKinds(p), on = own.every((a) => accept.has(a));
                return (
                  <label key={p.label}>
                    <input type="checkbox" checked={on} onChange={() => {
                      const next = new Set(accept);
                      if (on) own.forEach((a) => next.delete(a)); else p.accept.forEach((a) => next.add(a));
                      if (next.size === 0) return ed.say("An upload needs at least one kind of file.");
                      set({ accept: [...next] });
                    }} />{p.label}
                  </label>
                );
              })}
            </div>
          </Row>
          <Row label="Other kinds" stack hint="Endings like .dwg, for files the boxes above don't cover.">
            <ListInput values={others} label="Other kinds" placeholder=".dwg" clean={(s) => { const t = s.trim().toLowerCase(); return /^[a-z0-9]+$/.test(t) ? `.${t}` : t; }}
              problem={(v) => (isFileRule(v) ? undefined : "Write each kind as .pdf, image/* or application/pdf.")}
              onChange={(next) => {
                const all = [...f.accept.filter((a) => !others.includes(a) || next.includes(a)), ...next.filter((a) => !f.accept.includes(a))];
                if (!all.length) return ed.say("An upload needs at least one kind of file.");
                set({ accept: all });
              }} />
          </Row>
          {num("maxSizeMB", "Largest file", { min: 0, max: FILE_LIMIT_MB, placeholder: "10", hint: `Megabytes, up to ${FILE_LIMIT_MB}.` })}
          {num("maxFiles", "How many", { min: 1, max: 10, placeholder: "1", hint: "Files, up to 10." })}
        </Section>
      );
    }
    case "rating":
      return (
        <Section title="Scale">
          <Row label="Out of"><Segmented label="Out of" value={String(f.max) as "5" | "10"} options={[{ value: "5", label: "5" }, { value: "10", label: "10" }]} onChange={(v) => set({ max: Number(v) })} /></Row>
          <Row label="From"><Segmented label="From" value={String(f.min ?? 1) as "0" | "1"} options={[{ value: "0", label: "0" }, { value: "1", label: "1" }]} onChange={(v) => set({ min: v === "0" ? 0 : undefined })} /></Row>
          <Row label="Show as"><Segmented label="Show as" value={f.display} options={[{ value: "stars", label: "Stars" }, { value: "numbers", label: "Numbers" }]} onChange={(v) => set({ display: v })} /></Row>
          {txt("minLabel", "Low end", "Not likely")}{txt("maxLabel", "High end", "Very likely")}
        </Section>
      );
    case "hidden": {
      const src = f.source;
      const kind = "query" in src ? "query" : "const" in src ? "const" : "page";
      return (
        <Section title="Value">
          <Row label="From"><Segmented label="Value from" value={kind} options={[{ value: "query", label: "Link" }, { value: "const", label: "Fixed" }, { value: "page", label: "Page" }]}
            onChange={(k) => set({ source: k === "query" ? { query: "utm_source" } : k === "const" ? { const: "" } : { page: "url" } })} /></Row>
          {"query" in src && <TextRow f={f} k="source" label="Parameter" set={set} needed mono value={src.query} patch={(v) => ({ source: { query: v } })} hint={`?${src.query}=newsletter on the link fills this in.`} />}
          {"const" in src && <Row label="Value"><Text value={src.const} onChange={(v) => set({ source: { const: v } }, "source")} /></Row>}
          {"page" in src && <Row label="Page's"><Select label="Page value" value={src.page} options={[{ value: "url", label: "Address" }, { value: "path", label: "Path" }, { value: "title", label: "Title" }, { value: "referrer", label: "Where they came from" }]} onChange={(v) => set({ source: { page: v } })} /></Row>}
        </Section>
      );
    }
    case "payment": return <PaymentSettings ed={ed} f={f} set={set} words={txt("description", "On the receipt", "Workshop booking")} />;
    case "booking":
      return (
        <Section title="Times">
          {num("durationMinutes", "Length", { min: 1, max: 480, step: 1, placeholder: "30", hint: "Minutes. Your calendar's event decides the real length." })}
          {num("daysAhead", "Book ahead", { min: 1, max: 365, placeholder: "14", hint: "How many days ahead they can book." })}
          <p className="sfb-hint" style={{ padding: "0 12px" }}>Times come from your connected calendar.</p>
        </Section>
      );
    default:
      return null;
  }
}

/** Never a question's key: those start with a letter. */
const WORKED_OUT = "__worked-out";
const NOT_BILLING: Record<BillingEmailBlock, string> = { optional: "not required", after_payment: "after the payment", can_hide: "can be hidden" };

/**
 * Which email question is the billing email: the first that can be, unless one is chosen. Shown when
 * there's more than one to choose from, and while one is chosen, to choose again or leave it to us.
 */
export function BillingEmail({ def, chosen, onChange }: { def: FormDefinition; chosen: string | undefined; onChange: (key: string | undefined) => void }) {
  const emails = billingEmailOptions(def);
  const picked = emails.find((o) => o.field.key === chosen);
  const unusable = chosen !== undefined && (!picked || !!picked.blocked);
  if (emails.length < 2 && chosen === undefined) return null;
  const first = emails.find((o) => !o.blocked)?.field;
  return (
    <Row label="Billing email" hint={unusable ? <span className="sfb-error">{picked ? `“${picked.field.label}” is ${NOT_BILLING[picked.blocked!]}, so it can’t be the billing email.` : "The question chosen here isn’t an email question any more."} Pick another.</span> : "Where Stripe sends the receipt, and the email on their customer record."}>
      <Select label="Billing email" value={chosen ?? WORKED_OUT} onChange={(key) => onChange(key === WORKED_OUT ? undefined : key)}
        options={[
          { value: WORKED_OUT, label: first ? `Worked out for you (${first.label})` : "Worked out for you" },
          ...(chosen !== undefined && !picked ? [{ value: chosen, label: "A question that’s gone", disabled: true }] : []),
          ...emails.map((o) => ({ value: o.field.key, label: o.blocked ? `${o.field.label} (${NOT_BILLING[o.blocked]})` : o.field.label, disabled: !!o.blocked })),
        ]} />
    </Row>
  );
}

type Payment = Extract<Field, { type: "payment" }>;

/** What a payment charges is its own (schema §5.7): a set amount, the total, a deposit on the total, or a formula. And its receipt. */
function PaymentSettings({ ed, f, set, words }: { ed: Editor; f: Payment; set: (p: FieldPatch, c?: string) => void; words: ReactNode }) {
  const { def } = ed.doc;
  const plan = usePlan();
  const a = f.amount;
  const deposit = "from" in a ? a.deposit : undefined;
  const kind = "fixed" in a ? "fixed" : deposit ? "deposit" : "from" in a ? "total" : "expr";
  // The currency is the form's (Settings, under Prices), else the site's.
  const says = { expr: `Worked out from the answers, in ${ed.currency}.`, deposit: `Part of the total now, the rest later, in ${ed.currency}.`, total: `What the form adds up, in ${ed.currency}.`, fixed: `In ${ed.currency}, set in Settings under Prices.` }[kind];
  const reads = { questions: [...fields(def)], calculations: def.variables ?? [] };
  const setDeposit = (share: Share, label = deposit?.label, merge?: string) => set({ amount: { from: "total", deposit: { ...share, ...(label ? { label } : {}) } } }, merge);
  return (
    <Section title="Charge">
      {/* Under its label, the inspector's whole width: each one reads in full in every host's narrowest inspector. */}
      <Row label="Amount" hint={says} stack><Segmented label="Amount" value={kind} options={[{ value: "fixed", label: "Fixed" }, { value: "total", label: "Total" }, { value: "deposit", label: "Deposit" }, { value: "expr", label: "Formula", title: "A calculation from the answers", tag: <PlanBadge c="calculations" /> }]}
        onChange={(k) => {
          if (k === kind) return;
          if (k === "expr") plan.tried("calculations");
          set({ amount: k === "fixed" ? { fixed: 50 } : k === "deposit" ? { from: "total", deposit: { percent: 50 } } : k === "expr" ? { expr: "fixed" in a ? String(a.fixed) : startExpr(reads, { calculation: true }) } : { from: "total" } });
        }} /></Row>
      {"fixed" in a && <NumberRow f={f} k="amount" label="Price" set={set} min={0} value={a.fixed} patch={(v) => ({ amount: { fixed: v } })} placeholder="" />}
      {"expr" in a && <FormulaEditor inspector round={false} reads={reads} name="Payment" value={a.expr} onChange={(expr, k) => set({ amount: { expr } }, k && `amount-${k}`)} />}
      {deposit && (
        <>
          <Row label="Deposit" stack hint={"percent" in deposit ? `${deposit.percent}% of the total.` : "The same amount every time, or the whole total when that’s less."}>
            <div className="sfb-amount">
              <Segmented label="Deposit: percent or amount" value={"percent" in deposit ? "percent" : "fixed"} options={[{ value: "percent", label: "%" }, { value: "fixed", label: ed.currency }]} onChange={(k) => setDeposit(asShare(k, deposit))} />
              <ShareBox label={"percent" in deposit ? "Deposit percent" : "Deposit amount"} value={"percent" in deposit ? { percent: deposit.percent } : { fixed: deposit.fixed }} onChange={(s, k) => setDeposit(s, undefined, k && "deposit")} />
            </div>
          </Row>
          <Row label="Its line says"><Text ariaLabel="The deposit’s line says" value={deposit.label ?? ""} placeholder="Due today" onChange={(v) => { const { label: _, ...share } = deposit; setDeposit(share as Share, v.trim() ? v : "", "deposit-label"); }} /></Row>
        </>
      )}
      {words}
      <BillingEmail def={def} chosen={f.receiptEmailField} onChange={(key) => set({ receiptEmailField: key })} />
      <p className="sfb-hint" style={{ padding: "0 12px" }}>Card fields come from your connected Stripe account. Which ways to pay show is set in Stripe.</p>
    </Section>
  );
}

/** "Something else" as it was when it was taken off, so putting it back in the same visit brings its words back. */
const takenOff = new Map<string, NonNullable<Extract<Field, { type: "choice" }>["other"]>>();
const OTHER_LABEL = "Something else";

type ChoiceField = Extract<Field, { type: "choice" }>;
/** Whether an answer still needs what its question's look shows: its picture, or its colour. */
const lacks = (f: ChoiceField, o: ChoiceField["options"][number]) => (f.display === "image" && !o.asset) || (f.display === "swatch" && !o.swatch);

function ChoiceSettings({ ed, f, set }: { ed: Editor; f: ChoiceField; set: (p: FieldPatch, c?: string) => void }) {
  const frozenOpt = (v: string) => ed.frozen.options.has(`${f.key}=${v}`);
  // A price beside each answer only once the question has one: "+ Add prices" shows the boxes, and
  // while one is being typed in they stay; cleared and left, they go again (schema §5.2).
  const priced = f.options.some((o) => o.price !== undefined);
  const [adding, setAdding] = useState(false);
  const prices = priced || adding;
  const priceProblem = (i: number) => ed.problems.some((p) => p.ref === f.key && p.prop === `options[${i}].price`);
  // The answers whose More is open, by their place: those that need a picture or a colour start open.
  const [more, setMore] = useState<ReadonlySet<number>>(() => new Set(f.options.flatMap((o, i) => (lacks(f, o) ? [i] : []))));
  const openMore = (i: number, open: boolean) => setMore((was) => { const next = new Set(was); if (open) next.add(i); else next.delete(i); return next; });
  const moved = (to: (i: number) => number | null) => setMore((was) => new Set([...was].map(to).filter((i): i is number => i !== null)));
  const move = (from: number, to: number) => moved((i) => (i === from ? to : from < i && i <= to ? i - 1 : to <= i && i < from ? i + 1 : i));
  const dropdown = f.display === "dropdown" && !f.multiple;
  const other = f.other;
  const visit = `${ed.formId}:${f.key}`;
  return (
    <Section title="Answers" aside={<span className="sfb-faint">{f.options.length}</span>}>
      <Row label="Show as"><Select label="Show as" value={f.display} onChange={(v) => {
        set({ display: v });
        // What that look needs, ready to fill in for each answer.
        const next = { ...f, display: v };
        setMore((was) => new Set([...was, ...f.options.flatMap((o, i) => (lacks(next, o) ? [i] : []))]));
      }}
        options={[{ value: "radio", label: "List" }, { value: "chips", label: "Buttons" }, { value: "cards", label: "Cards" }, { value: "segment", label: "Segmented" }, { value: "dropdown", label: "Dropdown" }, { value: "swatch", label: "Colours" }, { value: "image", label: "Pictures" }]} /></Row>
      {(dropdown || f.placeholder !== undefined) && <Row label="First line" hint="Shown until they pick an answer."><Text ariaLabel="First line" value={f.placeholder ?? ""} placeholder={dropdownPrompt({})} maxLength={200} onChange={(v) => set({ placeholder: v.trim() ? v : undefined }, "placeholder")} /></Row>}
      <Row label="More than one"><Toggle label="Allow more than one answer" on={!!f.multiple} onChange={(v) => set({ multiple: v || undefined, ...(v ? {} : { minSelected: undefined, maxSelected: undefined }) })} /></Row>
      {f.multiple && <NumberRow f={f} k="minSelected" label="At least" set={set} min={1} step={1} placeholder="Any number" />}
      {f.multiple && <NumberRow f={f} k="maxSelected" label="Up to" set={set} min={1} step={1} placeholder="Any number" />}
      <div className="sfb-options" style={{ padding: "4px 12px 0" }} onBlur={(e) => { if (!priced && !e.currentTarget.contains(e.relatedTarget as Node | null)) setAdding(false); }}>
        <Reorder<{ index: number; name: string }> accepts={() => true} label={(h) => `Moving ${h.name}`} ghost={(h) => <span className="sfb-item-text">{h.name}</span>}
          onDrop={(h, at, place) => {
            let to = at.index + (place === "after" ? 1 : 0);
            if (h.index < to) to--;
            if (to !== h.index) { ed.apply((d) => moveOptionTo(d, f.key, h.index, to)); move(h.index, to); }
          }}>
          {f.options.map((o, i) => {
            const name = o.label || `Answer ${i + 1}`, open = more.has(i);
            return (
              <OptionRow key={i} id={`${f.key}:opt:${i}`} index={i} name={name} priced={prices}
                grip={(handle) => <Grip id={`${f.key}:opt:${i}`} handle={handle} label={o.label || `answer ${i + 1}`} onMove={(delta) => { const to = Math.max(0, Math.min(f.options.length - 1, i + delta)); ed.apply((d) => moveOption(d, f.key, i, delta)); move(i, to); return `${f.key}:opt:${to}`; }} />}
                below={open && <OptionMore ed={ed} f={f} index={i} name={name} />}>
                <Text ariaLabel={`Answer ${i + 1}`} value={o.label} onChange={(v) => ed.apply((d) => updateOption(d, f.key, i, { label: v }, ed.frozen), `${f.key}:opt${i}`)} />
                {prices && <NumberInput ariaLabel={`Price for ${o.label}`} value={o.price} min={0} placeholder="Price" autoFocus={adding && !priced && i === 0} invalid={priceProblem(i)} onFocus={() => setAdding(true)} onChange={(v) => ed.apply((d) => updateOption(d, f.key, i, { price: v }, ed.frozen), `${f.key}:price${i}`)} />}
                <button type="button" className="sfb-icon sfb-option-open" aria-expanded={open} aria-label={`More for ${name}`} data-tip="Description, picture, sold out" data-set={o.description !== undefined || o.asset !== undefined || o.swatch !== undefined || o.disabled || undefined} onClick={() => openMore(i, !open)}><span className="sfb-caret" aria-hidden="true" /></button>
                <IconButton label={frozenOpt(o.value) ? "Remove answer (it's been published: past answers keep it)" : "Remove answer"} tone="danger" onClick={() => {
                  if (f.options.length > 1) moved((x) => (x === i ? null : x > i ? x - 1 : x));
                  ed.apply((d) => {
                    const r = removeOption(d, f.key, i);   // refuses a question's last answer: then nothing was removed, so nothing's said
                    const said = leftToChange("Removed", r.uses)
                      ?? (r.changed ? `Removed, and taken out of ${r.changed === 1 ? "the rule" : `${r.changed} rules`} that used it. Undo brings it back.` : null);
                    if (said) ed.say(said);
                    return r;
                  });
                }}><TrashIcon /></IconButton>
              </OptionRow>
            );
          })}
        </Reorder>
        <div className="sfb-answer-links">
          <button type="button" className="sfb-link" onClick={() => { ed.apply((d) => addOption(d, f.key)); if (f.display === "image" || f.display === "swatch") openMore(f.options.length, true); }}>+ Add answer</button>
          <button type="button" className="sfb-link" onClick={() => {
            if (other) takenOff.set(visit, other);
            ed.apply((d) => {
              const r = updateField(d, f.key, { other: other ? undefined : takenOff.get(visit) ?? { label: OTHER_LABEL, placeholder: "Tell us" } }, ed.frozen);
              const said = leftToChange("Removed “Something else”", r.uses);
              if (said) ed.say(said);
              return r;
            });
          }}>{other ? "Remove “Something else”" : "+ “Something else”"}</button>
          {priced
            ? <button type="button" className="sfb-link" onClick={() => { setAdding(false); ed.apply((d) => takePricesOff(d, f.key)); ed.say(`Took the prices off “${f.label || f.key}”. Undo puts them back.`); }}>Remove prices</button>
            : !adding && <button type="button" className="sfb-link" onClick={() => setAdding(true)}>+ Add prices</button>}
        </div>
      </div>
      {other && (
        <div role="group" aria-label="Something else">
          <Row label="Its words"><Text ariaLabel="Its words" value={other.label === OTHER_LABEL ? "" : other.label} placeholder={OTHER_LABEL} onChange={(v) => set({ other: { ...other, label: v.trim() ? v : OTHER_LABEL } }, "other.label")} /></Row>
          <Row label="Placeholder" hint="In the box they type their own answer in."><Text ariaLabel="Placeholder for its box" value={other.placeholder ?? ""} onChange={(v) => { const { placeholder: _, ...rest } = other; set({ other: v.trim() ? { ...rest, placeholder: v } : rest }, "other.placeholder"); }} /></Row>
        </div>
      )}
    </Section>
  );
}

/** A picture asked for here: it goes where this is by the time it arrives, and says so if it never does. */
const pictureTrip = (ed: Editor, spot: Spot, name: string, put: (d: Doc, at: Spot, p: Picture | undefined) => Doc) => ({
  onStart: () => ed.arriving.begin(spot),
  onPick: (p: Picture, trip?: Trip) => { const at = trip?.arrive(); if (at) ed.apply((d) => put(d, at, p)); },
  onLost: (why: string) => ed.say(`The picture for ${name} wasn't added. ${why}`),
  onRemove: () => { ed.arriving.settle(spot); ed.apply((d) => put(d, spot, undefined)); },
});

/** What an answer can have besides its words and price, under it. */
function OptionMore({ ed, f, index, name }: { ed: Editor; f: ChoiceField; index: number; name: string }) {
  const o = f.options[index]!;
  const set = (patch: Partial<typeof o>, merge?: string) => ed.apply((d) => updateOption(d, f.key, index, patch, ed.frozen), merge ? `${f.key}:${merge}${index}` : undefined);
  const picture = o.asset ? ed.doc.def.assets?.[o.asset] : undefined;
  return (
    <div className="sfb-option-more" role="group" aria-label={`More for ${name}`}>
      <Row label="Description"><Text ariaLabel={`Description of ${name}`} value={o.description ?? ""} placeholder="A line under it" maxLength={200} onChange={(v) => set({ description: v.trim() ? v : undefined }, "description")} /></Row>
      {(f.display === "swatch" || o.swatch !== undefined) && <Row label="Colour" hint={f.display === "swatch" ? undefined : "Shows when the answers show as Colours."}><ColourInput label={`Colour of ${name}`} value={o.swatch} onChange={(v) => set({ swatch: v }, "swatch")} /></Row>}
      <Row label="Picture" hint={f.display === "image" ? undefined : "Shows when the answers show as Pictures."}>
        <PicturePicker pictures={ed.pictures} name={`Picture for ${name}`} size="answer" value={picture}
          {...pictureTrip(ed, { ref: f.key, answer: o.value }, name, (d, at, p) => setOptionPicture(d, at.ref, at.answer!, p))} />
      </Row>
      <Row label="Can't be picked" hint="Like sold out. It stays on the form, greyed."><Toggle label={`${name} can't be picked`} on={!!o.disabled} onChange={(v) => set({ disabled: v || undefined })} /></Row>
    </div>
  );
}

/** Any colour CSS takes, by its name or code, or picked from the box beside it. */
function ColourInput({ label, value, onChange }: { label: string; value: string | undefined; onChange: (v: string | undefined) => void }) {
  const box = useRefusal(value);
  const takes = (v: string) => typeof CSS === "undefined" || !CSS.supports || CSS.supports("background", v);
  return (
    <>
      <span className="sfb-inline">
        <span className="sfb-colour" style={value ? { background: value } : undefined}><input type="color" aria-label={`${label}, picked`} value={/^#[0-9a-f]{6}$/i.test(value ?? "") ? value!.toLowerCase() : "#000000"} onChange={(e) => onChange(e.target.value)} /></span>
        <Text ariaLabel={label} mono value={value ?? ""} placeholder="#38bdf8" maxLength={64} invalid={box.invalid} onBlur={box.onBlur}
          onChange={(v) => box.take(v.trim() && !takes(v.trim()) ? "Write a colour, like #38bdf8 or teal." : undefined, () => onChange(v.trim() || undefined))} />
      </span>
      {box.said}
    </>
  );
}

/**
 * The question's type, as a button with its icon; picking another changes it. A change that leaves
 * something behind says so beside it (a choice's answers), and Undo brings it back.
 */
function TypeMenu({ def, f, onPick }: { def: FormDefinition; f: Field; onPick: (t: FieldType) => void }) {
  // Payment only once this server takes payments (a payment question already here keeps its type).
  const payments = usePlan().payments || f.type === "payment";
  const groups = [...new Set(KINDS.map((k) => k.group))];
  const drops = (t: FieldType) => (t !== f.type && wontPublish(def, t, f.key)) || (f.type === "choice" && t !== "choice" && f.options.length ? `Drops its ${f.options.length} ${f.options.length === 1 ? "answer" : "answers"}` : undefined);
  return (
    <Menu label="Question type" button={
      <span className="sfb-type-button">
        <span className="sfb-glyph" aria-hidden="true"><KindIcon field={f.type} /></span>
        <span className="sfb-type-name">{kindOf(f.type).name}</span>
        <svg className="sfb-select-chevron" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 6 8 9.5 11.5 6" /></svg>
      </span>}>
      {(close) => (
        <div className="sfb-menu-cols">
          {groups.map((g) => (
            <div key={g}>
              <div className="sfb-menu-group">{g}</div>
              {KINDS.filter((k) => k.group === g && (k.type !== "payment" || payments)).map((k) => (
                <MenuItem key={k.type} glyph={<KindIcon field={k.type} />} current={k.type === f.type} {...(drops(k.type) ? { hint: drops(k.type)! } : {})}
                  onClick={() => { close(); if (k.type !== f.type) onPick(k.type); }}>{k.name}</MenuItem>
              ))}
            </div>
          ))}
        </div>
      )}
    </Menu>
  );
}

/** An answer's row: held by its grip to drag it to another place (not by its text box, where a drag selects text). */
function OptionRow({ id, index, name, priced, grip, below, children }: { id: string; index: number; name: string; priced: boolean; grip: (handle: ReturnType<typeof useRow>["handle"]) => ReactNode; below?: ReactNode; children: ReactNode }) {
  const { bind, handle } = useRow(id, { index, name }, { byGrip: true });
  return <div className={`sfb-option${priced ? " sfb-option-priced" : ""}`} {...bind}>{grip(handle)}{children}{below}</div>;
}

function ContentInspector({ ed, c }: { ed: Editor; c: Content }) {
  const mine = ed.problems.filter((p) => p.ref === c.id);
  const set = (patch: Partial<Content>, k?: string) => ed.apply((d) => updateContent(d, c.id, patch), k ? `${c.id}:${k}` : undefined);
  const picture = c.asset ? ed.doc.def.assets?.[c.asset] : undefined;
  const name = CONTENT_KINDS.find((k) => k.type === c.type)!.name;
  const grouped = !!locate(ed.doc.def, c.id)?.group;
  return (
    <>
      <div className="sfb-insp-head">
        <span className="sfb-insp-title">{name}</span>
        {!grouped && <IconButton label="Put in a group" onClick={() => ed.apply((d) => putInGroup(d, c.id, ed.frozen))}><GroupIcon /></IconButton>}
        <IconButton label="Duplicate" onClick={() => ed.apply((d) => duplicateBlock(d, c.id, ed.frozen))}><CopyIcon /></IconButton>
        <IconButton label="Delete" tone="danger" onClick={() => ed.apply((d) => ({ doc: deleteBlock(d, c.id).doc, select: null }))}><TrashIcon /></IconButton>
      </div>
      <Problems list={mine} />
      <Section title="Content">
        {c.type === "text" && <Row label="Text" stack hint="**bold**, *italic*, [links](https://…) and {answers} work. A blank line starts a paragraph."><Text multiline rows={5} value={c.body ?? ""} onChange={(v) => set({ body: v }, "body")} /></Row>}
        {c.type === "image" && (
          <Row label="Picture" stack>
            <PicturePicker pictures={ed.pictures} name="Picture" size="block" value={picture} {...pictureTrip(ed, { ref: c.id }, "the picture block", (d, at, p) => setBlockPicture(d, at.ref, p))} />
          </Row>
        )}
        {c.type === "image" && picture && <Row label="Describe it" stack hint="For people who can't see it. Leave it empty if it's only decoration."><Text ariaLabel="Describe it" multiline rows={2} value={picture.alt} onChange={(v) => ed.apply((d) => describePicture(d, picture.id, v), `${picture.id}:alt`)} /></Row>}
        {c.type === "summary" && <SummaryOptions inspector def={ed.doc.def} value={c.summary ?? { lines: "all" }} onChange={(summary, k) => set({ summary }, k && `summary-${k}`)} />}
        {c.type === "coupon" && <p className="sfb-hint" style={{ padding: "0 12px" }}>A box for a discount code. Make the codes in the Integrations tab: they work without updating the page.</p>}
        {c.type === "review" && <ReviewSteps def={ed.doc.def} c={c} onChange={(steps) => set({ review: { editLinks: c.review?.editLinks ?? false, steps } })} />}
        {c.type === "review" && <Row label="Edit links"><Toggle label="Let visitors jump back to change an answer" on={!!c.review?.editLinks} onChange={(v) => set({ review: { steps: c.review?.steps ?? "all", editLinks: v } })} /></Row>}
        {/* The big line when it has a screen to itself; a divider never does. */}
        {((ed.doc.def.presentation.mode === "conversational" && !grouped && c.type !== "divider") || c.intro !== undefined) && <Intro value={c.intro} onChange={(v) => set({ intro: v }, "intro")} />}
        <Row label="Width"><Segmented label="Width" value={c.width ?? "full"} options={[...WIDTHS]} onChange={(w) => set({ width: w === "full" ? undefined : w })} /></Row>
      </Section>
      <Section title="Show when">
        <div style={{ padding: "0 12px" }}>
          <ConditionEditor def={ed.doc.def} reads={comparable(ed.doc.def, { shows: c.id })} value={showWhen(ed.doc, c.id)} onChange={(w, k) => ed.apply((d) => setShowWhen(d, c.id, w), k && `${c.id}:show-${k}`)} />
        </div>
      </Section>
    </>
  );
}

/** Whose answers a review shows: every step's so far, or only the ones ticked. */
function ReviewSteps({ def, c, onChange }: { def: FormDefinition; c: Content; onChange: (steps: "all" | string[]) => void }) {
  const steps = c.review?.steps ?? "all";
  const own = locate(def, c.id)?.stepIndex ?? 0;
  // A later step's answers aren't there yet, so only those up to this one; one already picked stays listed, to be taken off.
  const listed = def.steps.map((s, i) => ({ id: s.id, label: s.title || `Step ${i + 1}`, asks: stepFields(s).some((f) => f.type !== "hidden" && f.type !== "payment"), known: i <= own || def.presentation.mode === "single" }))
    .filter((s) => (s.asks && s.known) || (steps !== "all" && steps.includes(s.id)));
  const known = listed.map((s) => s.id);
  if (steps === "all" && !known.length) return null;
  return (
    <>
      <Row label="Shows"><Segmented label="Shows" value={steps === "all" ? "all" : "some"} options={[{ value: "all", label: "Every step" }, { value: "some", label: "Only these" }]} onChange={(v) => { if ((v === "all") !== (steps === "all")) onChange(v === "all" ? "all" : known); }} /></Row>
      {steps !== "all" && (
        <Row label="Steps" stack hint={steps.length ? undefined : "Tick at least one, or it has nothing to show."}>
          <TickList label="Steps it shows" items={listed.map((s) => ({ id: s.id, label: `${s.label}${s.known ? "" : " (comes later)"}` }))} value={steps} onChange={onChange} least="It needs at least one step, or it has nothing to show." />
        </Row>
      )}
    </>
  );
}

/** A group: its own words and width, and when all of it shows. */
function GroupInspector({ ed, g }: { ed: Editor; g: Group }) {
  const set = (patch: Partial<Pick<Group, "title" | "description" | "width">>, k?: string) => ed.apply((d) => updateContent(d, g.id, patch), k ? `${g.id}:${k}` : undefined);
  const filled = (v: string) => (v.trim() ? v : undefined);
  return (
    <>
      <div className="sfb-insp-head">
        <span className="sfb-insp-title">Group</span>
        <Button onClick={() => ed.apply((d) => {
          const r = ungroup(d, g.id);
          if (r.lost) ed.say("Ungrouped. The group’s own title and description went with it. Undo brings them back.");
          return r;
        })}>Ungroup</Button>
        {/* A form takes one payment, so a group with it in can't be copied, as the payment itself can't. */}
        {!g.blocks.some((b) => b.kind === "field" && b.type === "payment") && <IconButton label="Duplicate" onClick={() => ed.apply((d) => duplicateBlock(d, g.id, ed.frozen))}><CopyIcon /></IconButton>}
        <IconButton label="Delete group" tone="danger" onClick={() => ed.apply((d) => {
          const r = deleteBlock(d, g.id);
          ed.say(leftToChange("Deleted the group and what was in it", r.uses, "used what was in it") ?? "Deleted the group and what was in it. Undo brings it back.");
          return { doc: r.doc, select: null };
        })}><TrashIcon /></IconButton>
      </div>
      <Problems list={ed.problems.filter((p) => p.ref === g.id)} />
      <p className="sfb-note" style={{ margin: "0 12px" }}>A group keeps questions together on one screen. Drag questions in and out of it in the list of steps, and pick one to edit it.</p>
      <Section title="Group">
        <Row label="Title"><Text value={g.title ?? ""} placeholder="None" onChange={(v) => set({ title: filled(v) }, "title")} /></Row>
        <Row label="Description"><Text multiline rows={2} value={g.description ?? ""} placeholder="A line under the title" onChange={(v) => set({ description: filled(v) }, "description")} /></Row>
        <Row label="Width"><Segmented label="Width" value={g.width ?? "full"} options={[...WIDTHS]} onChange={(w) => set({ width: w === "full" ? undefined : w })} /></Row>
      </Section>
      <Section title="Show when">
        <div style={{ padding: "0 12px" }}>
          <ConditionEditor def={ed.doc.def} reads={comparable(ed.doc.def, { shows: g.id })} value={showWhen(ed.doc, g.id)} onChange={(w, k) => ed.apply((d) => setShowWhen(d, g.id, w), k && `${g.id}:show-${k}`)} />
        </div>
      </Section>
    </>
  );
}

function StepInspector({ ed, id }: { ed: Editor; id: string }) {
  const { def } = ed.doc;
  const index = def.steps.findIndex((s) => s.id === id);
  const s = def.steps[index];
  if (!s) return null;
  const mine = ed.problems.filter((p) => p.step === id && !p.ref);
  const set = (patch: Parameters<typeof updateStep>[2], k: string) => ed.apply((d) => updateStep(d, id, patch), `${id}:${k}`);
  const single = def.presentation.mode === "single";
  const shown = showWhen(ed.doc, { step: id });
  return (
    <>
      <div className="sfb-insp-head">
        <span className="sfb-insp-title">Step {index + 1}</span>
        <IconButton label="Delete step" tone="danger" disabled={def.steps.length === 1} onClick={() => ed.apply((d) => {
          const r = deleteStep(d, id);
          ed.say(leftToChange("Deleted the step and what was in it", r.uses, "used what was in it") ?? "Deleted the step and what was in it. Undo brings it back.");
          return { doc: r.doc, select: null };
        })}><TrashIcon /></IconButton>
      </div>
      <Problems list={mine} />
      <Section title="Step">
        <Row label="Title"><Text value={s.title ?? ""} placeholder={`Step ${index + 1}`} onChange={(v) => set({ title: v.trim() ? v : undefined }, "title")} /></Row>
        <Row label="Intro"><Text multiline rows={2} value={s.description ?? ""} placeholder="A line under the title" onChange={(v) => set({ description: v.trim() ? v : undefined }, "description")} /></Row>
        {!single && index < def.steps.length - 1 && <Row label="Button"><Text value={s.nextLabel ?? ""} placeholder={def.presentation.labels.next} onChange={(v) => set({ nextLabel: v.trim() ? v : undefined }, "next")} /></Row>}
      </Section>
      {/* Nothing comes before the first step to show it by; one moved there keeps its condition until it's taken off. */}
      {(index > 0 || shown) && (
        <Section title="Show when">
          <div style={{ padding: "0 12px" }}>
            <ConditionEditor def={def} reads={comparable(def, { shows: { step: id } })} value={shown} onChange={(w, k) => ed.apply((d) => setShowWhen(d, { step: id }, w), k && `${id}:show-${k}`)} empty="Always shown" />
          </div>
          <p className="sfb-hint" style={{ padding: "6px 12px 0" }}>A step that isn't shown is left out of the path, with and without JavaScript. To skip a step, give it a Show when.</p>
        </Section>
      )}
      <Checks ed={ed} step={s} />
    </>
  );
}

type CheckParts = Omit<Check, "id">;

/**
 * A step's checks, which stop Continue until they pass ("Choose at least one ticket"). A new one
 * isn't in the form until it has something to say, as there'd be nothing to show the visitor.
 */
function Checks({ ed, step }: { ed: Editor; step: Step }) {
  const { def } = ed.doc;
  const reads = comparable(def, { check: step.id });
  // The one being made: what it has so far, then its id once it's in the form, so it stays the same row and keeps the cursor.
  const [fresh, setFresh] = useState<{ parts: CheckParts } | { id: string } | null>(null);
  const checks = step.checks ?? [];
  const begin = () => {
    const own = stepFields(step).find((f) => f.type !== "payment" && f.type !== "hidden");
    const assert = own ? answeredRow(own) : firstRow(reads);
    if (!assert) return ed.say("Add a question first: a check depends on an answer.");
    setFresh({ parts: { assert: assert as Condition, message: "" } });
  };
  const build = (parts: CheckParts) => {
    if (!parts.message.trim()) return setFresh({ parts });
    let id = "";
    ed.apply((d) => { const r = addCheck(d, step.id, parts, ed.frozen); id = r.id; return r.doc; }, `${step.id}:new:message`);
    setFresh({ id });
  };
  const making = fresh && "parts" in fresh ? fresh.parts : null;
  const isFresh = (c: Check) => !!fresh && "id" in fresh && fresh.id === c.id;
  return (
    <Section title="Checks" open={checks.length > 0}>
      <p className="sfb-hint sfb-section-hint">Stops people going on until something’s right, like at least one ticket.</p>
      {/* One list, so the new one is the same row (and keeps the cursor) once it's in the form. */}
      {[...checks.map((c) => (
        <CheckRow key={isFresh(c) ? "new" : c.id} ed={ed} step={step} reads={reads} c={c}
          onChange={(patch, k) => ed.apply((d) => updateCheck(d, step.id, c.id, patch), k ? `${step.id}:${isFresh(c) ? "new" : c.id}:${k}` : undefined)}
          onRemove={() => ed.apply((d) => deleteCheck(d, step.id, c.id))} />
      )), making && <CheckRow key="new" ed={ed} step={step} reads={reads} c={making} unfinished onChange={(patch) => build(Object.fromEntries(Object.entries({ ...making, ...patch }).filter(([, v]) => v !== undefined)) as CheckParts)} onRemove={() => setFresh(null)} />]}
      {!making && <div style={{ padding: "0 12px" }}><button type="button" className="sfb-link" onClick={begin}>+ Add a check</button></div>}
    </Section>
  );
}

function CheckRow({ ed, step, reads, c, unfinished, onChange, onRemove }: { ed: Editor; step: Step; reads: Comparable; c: CheckParts; unfinished?: boolean; onChange: (patch: Partial<CheckParts>, merge?: string) => void; onRemove: () => void }) {
  const { def } = ed.doc;
  const marks = new Set(c.fields ?? []);
  const here = stepFields(step).filter((f) => f.type !== "hidden");
  return (
    <div className="sfb-check" role="group" aria-label={c.message || "New check"}>
      {unfinished && <div className="sfb-problems" data-tone="warning" role="status">Not in the form yet. Write what it says to add it.</div>}
      <WithAnswers def={def} label="Says" value={c.message} onChange={(message) => { if (message.trim() || unfinished) onChange({ message }, "message"); }} />
      <div className="sfb-check-part">
        <span className="sfb-muted">Lets them go on</span>
        <ConditionEditor def={def} reads={reads} value={c.assert} says="Passes when" empty="Always" needed
          onChange={(assert, k) => { if (!assert) return ed.say("A check needs a condition. To stop checking, remove the check."); onChange({ assert }, k && `assert-${k}`); }} />
      </div>
      <div className="sfb-check-part">
        <span className="sfb-muted">Only checked</span>
        <ConditionEditor def={def} reads={reads} value={c.when} says="Checked when" empty="Every time" onChange={(when, k) => onChange({ when }, k && `when-${k}`)} />
      </div>
      {here.length > 0 && (
        <div className="sfb-check-part">
          <span className="sfb-muted">Marks these questions</span>
          <div className="sfb-checks" role="group" aria-label="Marks">
            {here.map((f) => (
              <label key={f.key}>
                <input type="checkbox" checked={marks.has(f.key)} onChange={(e) => {
                  const next = here.map((x) => x.key).filter((k) => (k === f.key ? e.target.checked : marks.has(k)));
                  onChange({ fields: next.length ? next : undefined });
                }} />
                {f.label || f.key}
              </label>
            ))}
          </div>
        </div>
      )}
      <div><button type="button" className="sfb-link sfb-link-danger" onClick={onRemove}>{unfinished ? "Cancel" : "Remove this check"}</button></div>
    </div>
  );
}

function EndingInspector({ ed, id }: { ed: Editor; id: string }) {
  const { def } = ed.doc;
  const e = def.endings.find((x) => x.id === id);
  if (!e) return null;
  const last = def.endings[def.endings.length - 1]!.id === id;
  const mine = ed.problems.filter((p) => p.ending === id);
  const set = (patch: Parameters<typeof updateEnding>[2], k?: string) => ed.apply((d) => updateEnding(d, id, patch), k ? `${id}:${k}` : undefined);
  return (
    <>
      <div className="sfb-insp-head">
        <span className="sfb-insp-title">Thank-you</span>
        {def.endings.length > 1 && <IconButton label="Delete this thank-you" tone="danger" onClick={() => ed.apply((d) => ({ doc: deleteEnding(d, id), select: null }))}><TrashIcon /></IconButton>}
      </div>
      <Problems list={mine} />
      <Section title="Message">
        <WithAnswers def={def} label="Title" value={e.title} onChange={(v) => set({ title: v }, "title")} invalid={mine.some((p) => p.prop === "title")} />
        <WithAnswers def={def} label="Message" multiline value={e.body ?? ""} onChange={(v) => set({ body: v.trim() ? v : undefined }, "body")} />
        <Row label="Their answers" hint="A copy of what they sent, under the message."><Toggle label="Show their answers" on={!!e.showSummary} onChange={(v) => set({ showSummary: v || undefined })} /></Row>
      </Section>
      <p className="sfb-hint" style={{ padding: "6px 12px 0" }}>To send people to a page of your own instead, add its address in the Integrations tab, under After sending. It works without updating the page.</p>
      <Section title="Shown when">
        <div style={{ padding: "0 12px" }}>
          {last && def.endings.length > 1 ? <p className="sfb-said">When none of the other thank-yous match.</p>
            : last ? <p className="sfb-said">Always, after sending.</p>
            : <ConditionEditor def={def} reads={comparable(def, "end")} value={e.when} empty="Always" needed onChange={(c?: Condition, k?: string) => {
                if (!c) return ed.say("This thank-you needs a condition; the last one is shown otherwise.");
                set({ when: c }, k && `when-${k}`);
              }} />}
        </div>
      </Section>
    </>
  );
}

/**
 * A thank-you's text, with "Insert an answer" to put one in at the cursor. An answer someone
 * skipped drops out with the comma before it, so "Thanks, {name}." reads "Thanks." (schema §8).
 */
export function WithAnswers({ def, label, value, onChange, multiline, invalid, setting }: { def: FormDefinition; label: string; value: string; onChange: (v: string) => void; multiline?: boolean; invalid?: boolean; setting?: { description?: ReactNode; wide?: boolean } }) {
  const field = useRef<TokenFieldHandle>(null);
  const answers = insertable(def);
  const body = (
    <>
      <TokenField def={def} handle={field} ariaLabel={label} multiline={multiline} value={value} onChange={onChange} invalid={invalid} />
      {answers.length > 0 && (
        <div className="sfb-insert">
          <Menu label={`Insert an answer into the ${label.toLowerCase()}`} button={<span className="sfb-link">+ Insert an answer</span>}>
            {(close) => answers.map((a) => <MenuItem key={a.key} onClick={() => { close(); field.current?.insert(a.key); }}>{a.name}</MenuItem>)}
          </Menu>
        </div>
      )}
    </>
  );
  return setting ? <Setting title={label} description={setting.description} wide={setting.wide}>{body}</Setting> : <Row label={label}>{body}</Row>;
}

export const typeName = (t: FieldType) => kindOf(t).name;
export { Button };

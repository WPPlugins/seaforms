/**
 * What can go in a column or a field of a connected app (core's destinations.ts): a question, a detail
 * of the submission, a calculation, one of the price's figures, or words of the owner's own with
 * answers in them. Only what the column can hold is offered, and what's there already always shows.
 */
import { depositOf, hasPrice, MetaKeys, questionHeaders, SUBMISSION_FACTS, type ColumnKind, type ColumnSource, type FormDefinition, type PriceSource, type Source, type SubmissionFact } from "@seaforms/core";
import { useState } from "react";
import { fields } from "../../model.ts";
import { Select, Setting } from "../controls.tsx";
import { WithAnswers } from "../Inspector.tsx";
import { plain } from "../words.ts";
import { useLiveForm } from "./parts.tsx";

export const KIND_WORDS: Record<ColumnKind, string> = { title: "Title", text: "Text", number: "Number", select: "Choice", multi: "Choices", date: "Date", email: "Email", phone: "Phone", url: "Link", checkbox: "Tick box", files: "Files" };
export const FACT_WORDS: Record<SubmissionFact, string> = {
  submitted_at: "When it was sent", submission_id: "Submission ID", inbox_url: "Link to it in Seaforms", person_name: "Their whole name (first and last)",
  revision: "The form’s version", form_name: "The form’s name", site: "The site’s name", page_url: "The page it was sent from", page_title: "That page’s title", referrer: "The page before that one",
  locale: "Their browser’s language", country: "Their country",
  utm_source: "Campaign source (utm_source)", utm_medium: "Campaign medium (utm_medium)", utm_campaign: "Campaign name (utm_campaign)", utm_term: "Campaign term (utm_term)", utm_content: "Campaign content (utm_content)",
  gclid: "Google Ads click (gclid)", fbclid: "Facebook click (fbclid)", msclkid: "Microsoft Ads click (msclkid)",
};
export const NOTHING = "__nothing";
const WORDS = "words";
const PRICE_WORDS: Record<PriceSource, string> = { subtotal: "Subtotal", total: "Total", tax: "Tax", deposit: "Deposit", balance: "Balance left to pay" };

/** A source as a menu's value, and back. Words of one's own are typed, not picked, so they have no value of their own. */
const valueOf = (s: Source | undefined): string => (!s ? NOTHING : "field" in s ? `field:${s.field}` : "meta" in s ? `meta:${s.meta}` : "variable" in s ? `variable:${s.variable}` : "pricing" in s ? `pricing:${s.pricing}` : "template" in s ? WORDS : NOTHING);
const sourceFrom = (v: string): ColumnSource | undefined => {
  const at = v.indexOf(":"), kind = v.slice(0, at), name = v.slice(at + 1);
  return kind === "field" ? { field: name } : kind === "meta" ? { meta: name as SubmissionFact } : kind === "variable" ? { variable: name } : kind === "pricing" ? { pricing: name as PriceSource } : undefined;
};

/** What a source is called. */
export function sourceName(def: FormDefinition, s: Source): string {
  if ("field" in s) { const f = [...fields(def)].find((x) => x.key === s.field); return f ? plain(f.dataLabel || f.label || f.key) : s.field; }
  if ("meta" in s) return FACT_WORDS[s.meta];
  if ("variable" in s) return def.variables?.find((v) => v.name === s.variable)?.label ?? s.variable;
  if ("pricing" in s) return PRICE_WORDS[s.pricing];
  return "template" in s ? "Your own words" : String(s.const);
}

/** Everything the form has to send, by kind, as a menu. `fits`: whether it can go where this menu is for. */
export function sourceOptions(def: FormDefinition, { usable, fits, current, questions = true }: { usable: (key: string) => boolean; fits: (s: ColumnSource) => boolean; current?: Source | undefined; /** Without the questions the visitor sees, where those have their own rows. */ questions?: boolean }): { value: string; label: string; group: string }[] {
  const front = new Set(SUBMISSION_FACTS.map((x) => x.meta));
  const figures: PriceSource[] = hasPrice(def) ? ["total", "subtotal", ...(def.tax ? ["tax" as const] : []), ...(depositOf(def) ? ["deposit" as const, "balance" as const] : [])] : [];
  const all: { source: ColumnSource; group: string }[] = [
    ...(questions ? questionHeaders(def).map((q) => ({ source: { field: q.key }, group: "Questions" })) : []),
    ...[...fields(def)].filter((f) => f.type === "hidden").map((f) => ({ source: { field: f.key }, group: "Hidden questions" })),
    ...SUBMISSION_FACTS.map((x) => ({ source: { meta: x.meta }, group: "About the submission" })),
    ...(def.variables ?? []).map((v) => ({ source: { variable: v.name }, group: "Calculations" })),
    ...figures.map((pricing) => ({ source: { pricing }, group: "The price" })),
    ...MetaKeys.filter((m) => !front.has(m)).map((meta) => ({ source: { meta }, group: "More details" })),
  ];
  const out = all.filter(({ source: s }) => fits(s) && (!("field" in s) || usable(s.field))).map(({ source, group }) => ({ value: valueOf(source), label: sourceName(def, source), group }));
  // One set another way that isn't offered here still shows where it's chosen.
  if (current && !("template" in current) && !("const" in current) && !out.some((o) => o.value === valueOf(current))) out.push({ value: valueOf(current), label: sourceName(def, current), group: "Chosen now" });
  return [...out, ...(fits({ template: "x" }) || (current && "template" in current) ? [{ value: WORDS, label: "Your own words…", group: "Something else" }] : [])];
}

/**
 * The menu for what goes in one place, and under it the box for words of one's own. The words start
 * as the answer that was there, so "Maya" can become "Maya, from the website". `none`: no choice of nothing.
 */
export function SourcePick({ title, description, label, value, kinds, fits, onChange, questions, none }: {
  title: string; description?: string; label: string; value: Source | undefined; kinds?: ColumnKind; fits: (s: ColumnSource) => boolean; onChange: (s: ColumnSource | undefined) => void; questions?: boolean; none?: string;
}) {
  const { def, usable } = useLiveForm();
  const [writing, setWriting] = useState(false);
  const words = value && "template" in value ? value.template : "";
  const own = writing || !!words;
  const options = [{ value: NOTHING, label: none ?? "Nothing", group: "" }, ...sourceOptions(def, { usable, fits, current: value, ...(questions !== undefined ? { questions } : {}) })];
  return (
    <>
      <Setting title={title} description={description ?? (kinds && KIND_WORDS[kinds])}>
        <Select label={label} value={own ? WORDS : valueOf(value)} options={options} onChange={(v) => {
          setWriting(v === WORDS);
          onChange(v === WORDS ? (value && !("meta" in value) && !("const" in value) && !("template" in value) ? { template: `{${"field" in value ? value.field : "variable" in value ? value.variable : value.pricing}}` } : undefined) : sourceFrom(v));
        }} />
      </Setting>
      {own && <WithAnswers def={def} label={`Your words for ${title}`} value={words} onChange={(template) => { setWriting(true); onChange(template.trim() ? { template } : undefined); }} setting={{ wide: true, description: "The same every time, with answers where you put them." }} />}
    </>
  );
}

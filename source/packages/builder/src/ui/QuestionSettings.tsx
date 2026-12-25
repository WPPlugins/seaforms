/**
 * The settings most questions share and few need, each folded away until it's wanted: what it starts
 * with, its own words when an answer isn't right, what the browser fills in, and the days a date
 * question is off. And the boxes they're made of, which never write what a form can't keep.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { defaultMessages, formatDay, fromDayNumber, isEmail, isPhone, messageKeysFor, MessageKeys, newsletterOptIn, normaliseUrl, resolveDate, type Field, type FormDefinition } from "@seaforms/core";
import type { FieldPatch } from "../model.ts";
import type { Problem } from "../problems.ts";
import { refused } from "../setting-words.ts";
import { Button, Group, NumberInput, Row, Section, Select, Text, Toggle } from "./controls.tsx";
import { Chip } from "./ListInput.tsx";

export type SetField = (p: FieldPatch, merge?: string) => void;
type MessageKey = (typeof MessageKeys)[number];
type Words = Partial<Record<MessageKey, string>>;

// ── Boxes that only write what can be kept ───────────────────────────────────

/**
 * Looks after a box whose value might not be one the form can keep: that isn't written, so the draft
 * always saves, and once they've left the box a line under it says why. What's typed stays there to
 * be put right.
 */
export function useRefusal(value: unknown) {
  const [why, setWhy] = useState<string>();
  const [left, setLeft] = useState(false);
  useEffect(() => { setWhy(undefined); }, [value]);
  const said = left ? why : undefined;
  return {
    invalid: !!said,
    said: said && <p className="sfb-values-error" role="status">{said}</p>,
    onBlur: () => setLeft(true),
    /** Writes it, unless there's a reason not to. */
    take(no: string | undefined, write: () => void) { setWhy(no); setLeft(false); if (!no) write(); },
  };
}

/** What the publish checker says about a setting, under its own row. */
export const Said = ({ mine, prop }: { mine: Problem[]; prop: string }) => <>{mine.filter((p) => p.prop === prop || p.prop?.startsWith(`${prop}[`)).map((p, i) => <p key={i} className="sfb-values-error">{p.message}</p>)}</>;

interface BoxProps { f: Field; k: string; label: string; hint?: ReactNode; set: SetField; placeholder?: string; /** How the box's value sits in the question, when it's part of something bigger. */ patch?: (v: unknown) => FieldPatch }

/** A number, held to what the form format allows. Empty takes the setting away. */
export function NumberRow({ f, k, label, hint, set, placeholder = "Any", patch, min, max, step, value, name = label }: BoxProps & { /** What the box is called, when its label alone doesn't say. */ name?: string; min?: number; max?: number; step?: number; value?: number | undefined }) {
  const now = patch ? value : (f as unknown as Record<string, unknown>)[k] as number | undefined;
  const box = useRefusal(now);
  return (
    <Row label={label} hint={hint}>
      <NumberInput ariaLabel={name} value={now} min={min} max={max} step={step} placeholder={placeholder} invalid={box.invalid} onBlur={box.onBlur}
        onChange={(v) => { const p = patch ? patch(v) : { [k]: v }; box.take(refused(f, p), () => set(p, k)); }} />
      {box.said}
    </Row>
  );
}

/** Text, held to what the form format allows. Empty takes the setting away, or is refused where there has to be some (`needed`). */
export function TextRow({ f, k, label, hint, set, placeholder, patch, value, needed, multiline, rows, mono, stack }: BoxProps & { value?: string; needed?: boolean; multiline?: boolean; rows?: number; mono?: boolean; stack?: boolean }) {
  const now = patch ? value : (f as unknown as Record<string, unknown>)[k] as string | undefined;
  const box = useRefusal(now);
  return (
    <Row label={label} hint={hint} stack={stack}>
      <Text ariaLabel={label} value={now ?? ""} placeholder={placeholder} multiline={multiline} rows={rows} mono={mono} invalid={box.invalid} onBlur={box.onBlur}
        onChange={(t) => { const v = t.trim() || needed ? t : undefined, p = patch ? patch(v) : { [k]: v }; box.take(refused(f, p) ?? (needed && !t.trim() ? `“${label}” can’t be empty.` : undefined), () => set(p, k)); }} />
      {box.said}
    </Row>
  );
}

// ── Starts with ──────────────────────────────────────────────────────────────

/** What a question starts as, in its own kind of control, and whether visitors can change it. */
export function StartsWith({ f, set, mine }: { f: Field; set: SetField; mine: Problem[] }) {
  const start = "default" in f ? f.default : undefined;
  const canLock = !["file", "payment", "booking", "hidden"].includes(f.type);
  const locks = canLock && (start !== undefined || !!f.prefill || !!f.readOnly);
  const starts = f.type !== "consent" && canLock;
  if (!starts && !locks) return null;
  const onlyLink = start === undefined && !!f.prefill;
  // Locked with nothing in it: nobody could ever answer it. A quantity always has a number in it.
  const empty = !!f.readOnly && (start === undefined || start === false) && !f.prefill && f.type !== "quantity";
  return (
    <Section title="Starts with" open={start !== undefined || !!f.readOnly}>
      {starts && <StartsAs f={f} set={set} problems={<Said mine={mine} prop="default" />} />}
      {locks && (
        <Row label="Visitors can't change it" hint={empty ? <span className="sfb-error">It starts empty, so nobody can answer it. {starts ? "Give it something to start as, or turn this off." : "Turn this off."}</span> : onlyLink ? "Someone who comes without the link sees it empty." : undefined}>
          <Toggle label="Visitors can't change it" on={!!f.readOnly} onChange={(v) => set({ readOnly: v || undefined })} />
        </Row>
      )}
    </Section>
  );
}

/** Why what's typed isn't a whole email, link or phone number yet. */
const HALF: Partial<Record<Field["type"], (v: string) => string | undefined>> = {
  email: (v) => (isEmail(v.trim()) ? undefined : "Write a whole email address, like you@example.com."),
  url: (v) => (normaliseUrl(v.trim()) ? undefined : "Write a whole web address, like example.com."),
  phone: (v) => (isPhone(v.trim()) ? undefined : "Write a whole phone number."),
};

function StartsAs({ f, set, problems }: { f: Field; set: SetField; problems: ReactNode }) {
  const label = "Starts as";
  const box = useRefusal("default" in f ? f.default : undefined);
  switch (f.type) {
    case "text": case "textarea": case "email": case "phone": case "url":
      return (
        <Row label={label}>
          <Text ariaLabel={label} value={f.default ?? ""} placeholder="Empty" multiline={f.type === "textarea"} invalid={box.invalid} onBlur={box.onBlur}
            onChange={(v) => box.take(v.trim() ? HALF[f.type]?.(v) : undefined, () => set({ default: v.trim() ? (HALF[f.type] ? v.trim() : v) : undefined }, "default"))} />
          {box.said}{problems}
        </Row>
      );
    case "number": case "quantity":
      return (
        <Row label={label}>
          <NumberInput ariaLabel={label} value={f.default} placeholder={f.type === "quantity" ? String(f.min ?? 0) : "Empty"} step={f.type === "quantity" ? 1 : undefined} invalid={box.invalid} onBlur={box.onBlur}
            onChange={(v) => box.take(refused(f, { default: v }), () => set({ default: v }, "default"))} />
          {box.said}{problems}
        </Row>
      );
    case "date": case "time":
      return <Row label={label}><input className="sfb-input" type={f.type} aria-label={label} value={f.default ?? ""} onChange={(e) => set({ default: e.target.value || undefined }, "default")} />{problems}</Row>;
    case "checkbox":
      return <Row label="Starts ticked"><Toggle label="Starts ticked" on={!!f.default} onChange={(v) => set({ default: v || undefined })} />{problems}</Row>;
    case "rating":
      return (
        <Row label={label}>
          <Select label={label} value={f.default === undefined ? "none" : String(f.default)} onChange={(v) => set({ default: v === "none" ? undefined : Number(v) })}
            options={[{ value: "none", label: "Nothing" }, ...among(Array.from({ length: f.max - (f.min ?? 1) + 1 }, (_, i) => i + (f.min ?? 1)), f.default).map((n) => ({ value: String(n), label: String(n) }))]} />
          {problems}
        </Row>
      );
    case "choice": {
      const picked = f.default === undefined ? [] : [f.default].flat();
      // One turned off can't be picked, so it isn't offered; one it already starts as still shows, to be taken off.
      const offered = [...f.options.filter((o) => !o.disabled || picked.includes(o.value)).map((o) => ({ value: o.value, label: o.label || o.value })), ...picked.filter((v) => !f.options.some((o) => o.value === v)).map((v) => ({ value: v, label: `“${v}” (no longer an answer)` }))];
      if (!f.multiple) {
        return (
          <Row label={label}>
            <Select label={label} value={picked[0] ?? ""} onChange={(v) => set({ default: v || undefined })} options={[{ value: "", label: "Nothing" }, ...offered]} />
            {problems}
          </Row>
        );
      }
      return (
        <Row label={label} stack>
          <div className="sfb-checks" role="group" aria-label={label}>
            {offered.map((o) => (
              <label key={o.value}><input type="checkbox" checked={picked.includes(o.value)} onChange={(e) => {
                const next = offered.map((x) => x.value).filter((v) => (v === o.value ? e.target.checked : picked.includes(v)));
                set({ default: next.length ? next : undefined });
              }} />{o.label}</label>
            ))}
          </div>
          {problems}
        </Row>
      );
    }
    default: return null;
  }
}
/** These, with one that's stored but isn't among them. */
const among = (list: number[], stored: number | undefined): number[] => (stored === undefined || list.includes(stored) ? list : [...list, stored].sort((a, b) => a - b));

// ── Messages ─────────────────────────────────────────────────────────────────

/** When each message shows, as owners say it. */
export const MESSAGE_NAMES: Record<MessageKey, string> = {
  required: "When it's left empty", invalid_email: "When it isn't an email", invalid_phone: "When it isn't a phone number", invalid_url: "When it isn't a web address", invalid_number: "When it isn't a number that fits", invalid_date: "When it isn't a date or time",
  pattern: "When it's in the wrong format", too_short: "When it's too short", too_long: "When it's too long", too_small: "When it's too low", too_large: "When it's too high", too_few: "When too few are picked", too_many: "When too many are picked",
  file_type: "When it's the wrong kind of file", file_too_large: "When a file is too big", too_many_files: "When there are too many files",
  date_too_early: "When it's too early", date_too_late: "When it's too late", date_unavailable: "When that day or time is off", slot_taken: "When the time was just taken",
  payment_failed: "When the payment fails", payment_required: "When they haven't paid", disposable_email: "When it's a throwaway email", blocked_email: "When you've blocked that email",
  closed: "When the form is closed", paused: "When the form is paused", rate_limited: "When they try too many times", network: "When they're offline", server: "When something goes wrong here", price_changed: "When the price has changed",
};
/** The same, where the plain words don't fit the kind of question. */
const nameOf = (k: MessageKey, f: Field) => (k !== "required" ? MESSAGE_NAMES[k] : f.type === "checkbox" || f.type === "consent" ? "When it isn't ticked" : f.type === "choice" || f.type === "rating" || f.type === "booking" ? "When nothing's picked" : MESSAGE_NAMES[k]);

/** One message: the words shown now are in the box until there are some of its own. */
export function MessageRow({ k, name, value, placeholder, onChange }: { k: MessageKey; name: string; value: string | undefined; placeholder: string; onChange: (v: string | undefined) => void }) {
  const filled = ["{min}", "{max}"].filter((t) => defaultMessages[k].includes(t));
  return (
    <Row label={name} stack hint={filled.length ? `${filled.join(" and ")} ${filled.length > 1 ? "are" : "is"} filled in for you.` : undefined}>
      <Text ariaLabel={name} multiline rows={2} value={value ?? ""} placeholder={placeholder} onChange={(v) => onChange(v.trim() ? v : undefined)} />
    </Row>
  );
}

/** The form's own messages, by what they're about. */
const FORM_MESSAGES: { title: string; keys: MessageKey[] }[] = [
  { title: "Answers", keys: ["required", "invalid_email", "invalid_phone", "invalid_url", "invalid_number", "pattern", "too_short", "too_long", "too_small", "too_large", "too_few", "too_many", "disposable_email", "blocked_email"] },
  { title: "Files", keys: ["file_type", "file_too_large", "too_many_files"] },
  { title: "Dates and bookings", keys: ["invalid_date", "date_too_early", "date_too_late", "date_unavailable", "slot_taken"] },
  { title: "Payment", keys: ["payment_required", "payment_failed"] },
  { title: "The form", keys: ["closed", "paused", "rate_limited", "network", "server", "price_changed"] },
];

/** What visitors read across the whole form, unless a question has its own words for it. */
export function FormMessages({ def, set }: { def: FormDefinition; set: (k: MessageKey, v: string | undefined) => void }) {
  const own = (def.messages ?? {}) as Words, count = Object.keys(own).length;
  return (
    <Group title="Messages" folded aside={count > 0 && <span className="sfb-chip">{count} changed</span>} description="What visitors read when something’s wrong. A question’s own message comes first.">
      {FORM_MESSAGES.map((g) => (
        <section key={g.title} className="sfb-group-part" aria-label={g.title}>
          <h4>{g.title}</h4>
          {g.keys.map((k) => <MessageRow key={k} k={k} name={MESSAGE_NAMES[k]} value={own[k]} placeholder={defaultMessages[k]} onChange={(v) => set(k, v)} />)}
        </section>
      ))}
    </Group>
  );
}

export function Messages({ def, f, set }: { def: FormDefinition; f: Field; set: SetField }) {
  const own = (f.messages ?? {}) as Words, can = f.type === "hidden" ? [] : messageKeysFor(f);
  // One kept from before that it can't show now is here too, so it can be taken off.
  const keys = [...can, ...MessageKeys.filter((k) => own[k] !== undefined && !can.includes(k) && f.type !== "hidden")];
  if (!keys.length) return null;
  return (
    <Section title="Messages" open={Object.keys(own).length > 0}>
      <p className="sfb-hint sfb-section-hint">What visitors read when an answer isn't right.</p>
      {keys.map((k) => (
        <MessageRow key={k} k={k} name={nameOf(k, f)} value={own[k]} placeholder={(def.messages as Words | undefined)?.[k] ?? defaultMessages[k]} onChange={(v) => {
          const { [k]: _, ...rest } = own;
          const next = v === undefined ? rest : { ...own, [k]: v };
          set({ messages: Object.keys(next).length ? next : undefined }, `messages.${k}`);
        }} />
      ))}
    </Section>
  );
}

// ── What the browser fills in ────────────────────────────────────────────────

/** What a browser knows about someone, by the names browsers use for it. */
const FILLS = [
  { value: "name", label: "Full name" }, { value: "given-name", label: "First name" }, { value: "family-name", label: "Last name" }, { value: "email", label: "Email" }, { value: "tel", label: "Phone" },
  { value: "organization", label: "Company" }, { value: "organization-title", label: "Job title" }, { value: "street-address", label: "Street address" }, { value: "address-level2", label: "Suburb or city" }, { value: "address-level1", label: "State" },
  { value: "postal-code", label: "Postcode" }, { value: "country-name", label: "Country" }, { value: "url", label: "Website" }, { value: "bday", label: "Birthday" }, { value: "off", label: "Don't fill it in" },
];
/** Types a browser can fill in. Of the choices only a dropdown can be. */
const FILLED = new Set<Field["type"]>(["text", "textarea", "email", "phone", "url", "number", "quantity", "date", "time"]);
const KNOWS = new Set<Field["type"]>(["email", "phone", "url"]);

export function BrowserFills({ f, set }: { f: Field; set: SetField }) {
  const now = f.autocomplete;
  if (!FILLED.has(f.type) && !(f.type === "choice" && (f.display === "dropdown" || now !== undefined))) return null;
  return (
    <Row label="Browser fills in" hint={now === undefined && !KNOWS.has(f.type) ? "Browsers leave it empty until you pick what it asks for." : undefined}>
      <Select label="Browser fills in" value={now ?? ""} onChange={(v) => set({ autocomplete: v || undefined })}
        options={[{ value: "", label: "Worked out for you" }, ...FILLS, ...(now && !FILLS.some((x) => x.value === now) ? [{ value: now, label: now }] : [])]} />
    </Row>
  );
}

// ── Days off ─────────────────────────────────────────────────────────────────

const realDay = (d: string) => { const n = resolveDate(d, "2026-01-01"); return n !== null && fromDayNumber(n) === d; };

/** The days nobody can pick: each added from a calendar, then a tag to take it out again. */
export function DaysOff({ days, locale, onChange }: { days: readonly string[]; locale: string; onChange: (days: string[]) => void }) {
  const [day, setDay] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const add = () => { if (day && !days.includes(day)) onChange([...days, day].sort()); setDay(""); };
  return (
    <div className="sfb-stack">
      <span className="sfb-inline">
        <input ref={box} className="sfb-input" type="date" aria-label="Day off" value={day} onChange={(e) => setDay(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <Button onClick={add} disabled={!day}>Add</Button>
      </span>
      {days.length > 0 && (
        <div className="sfb-ui sfb-days">
          {[...days].sort().map((d) => <Chip key={d} name={realDay(d) ? formatDay(d, locale) : d} onRemove={() => { onChange(days.filter((x) => x !== d)); box.current?.focus(); }} />)}
        </div>
      )}
    </div>
  );
}

// ── A box that must be ticked ────────────────────────────────────────────────

/** Whether a box that has to be ticked is the one that offers news, so nobody can be added to a newsletter from it. */
export const forcedNews = (f: Field): boolean =>
  f.type === "checkbox" && (!!f.required || !!f.requiredWhen) && !!newsletterOptIn({ steps: [{ id: "s", blocks: [{ ...f, required: undefined, requiredWhen: undefined } as Field] }] });

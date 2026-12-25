/**
 * The form's HTML (schema §10.3, §10.4, §11.8, §15). Pure: the same props always give the same
 * markup, on the server and in the browser, so hydration never mismatches and nothing moves.
 * No `window` or `document` during render (Framer and Next render this on the server).
 */
import { allContent, allFields, alwaysRequired, currencyDecimals, currencyOf, depositOf, dropdownPrompt, estimateText, fileLimitMB, fillTokens, formatAnswer, formatMoney, OTHER_VALUE, paymentField, richTextToHtml, stepFields, type Answers, type AnswerValue, type Content, type Ending, type Evaluation, type Field, type FileRef, type FormDefinition, type Group, type Option, type Step } from "@seaforms/core";
import { Fragment, type FormHTMLAttributes, type ReactNode, type Ref } from "react";
import { PORTHOLE_SEA, SEA, WORDMARK_LETTERS, WORDMARK_O, WORDMARK_VIEWBOX, wordmarkWidth } from "@seaforms/brand/wordmark";
import { noScriptCss, STRUCTURE_CSS } from "./css.ts";
import { BookingInput, calendarLinks, recapLabel, type BookedEvent, type BookingView } from "./booking.tsx";
import { PaymentInput, type PayView } from "./payment.tsx";
import type { ClassNames, Part } from "./parts.ts";
import { quantityEnds } from "./runtime.ts";
import { blockOf, pathCanChange, questionAt, screenPath, screensOf, stepPath, type Screen } from "./screens.ts";

type ChoiceField = Extract<Field, { type: "choice" }>;

export interface UploadItem { name: string; size: number; state: "uploading" | "done" | "failed"; message?: string }

/**
 * Save and finish later (docs/save-and-finish-later.md §2): the screen that takes the step's place,
 * in the form's own space. `save` asks for the address, `sent` says where it went, `paying` says a
 * payment has started; `welcome` is an emailed link opened (nothing is fetched until they press),
 * `dead` a link that no longer works.
 */
export type LaterView =
  | { screen: "save"; email: string; error?: string; busy?: boolean; files?: boolean; booking?: boolean }
  | { screen: "sent"; email: string }
  | { screen: "paying" }
  | { screen: "welcome"; busy?: boolean; error?: string }
  | { screen: "dead" };

/**
 * What this renderer's HTML is like, on the form as `data-sf-markup`. A page keeps the HTML it was
 * given (WordPress, Webflow) while its script moves on, and the two must match as the script arrives
 * or the form is drawn again under the visitor. So text or elements added to the first picture come
 * with a new number, and a form carrying an older one (`View.old`) keeps the picture it was given until
 * it's put on the page again (test/old-pages.test.ts). 2, 12 December 2026: prices beside quantities and numbers, a consent's
 * mark, a dropdown option's description, zero stars as 0, the payment's amount line, empty steps skipped, web addresses
 * in a text box, a note on the discount code for visitors without JavaScript.
 */
export const MARKUP = "2";

/** Everything one render needs. The interactive layer changes `answers`, `active`, `errors` and `done`. */
export interface View {
  def: FormDefinition;
  ev: Evaluation;
  answers: Answers;
  /** The step shown (an index into `def.steps`). */
  active: number;
  /** Conversational mode: the screen shown, by its block's key or id (§4.1.1). */
  screen?: string;
  /** The ending shown after sending. */
  done?: string;
  /** Error text by field key or check id, shown only once the visitor has tried to move on. */
  errors: Record<string, string>;
  /** Token values (§8): empty on the server, so tokens show their fallbacks. */
  tokens: Record<string, string>;
  /** Where the form posts without JavaScript; none for a demo, which sends nothing. */
  action?: string;
  idBase: string;
  classNames: ClassNames;
  className?: string;
  headingLevel: 2 | 3 | 4;
  /** The text announced to screen readers (errors, step changes). */
  status: string;
  /** The visitor has started or moved on, so a review block lists the answers so far. Never before: the page loads without it. */
  reviewing?: boolean;
  /** Set until the visitor does something: the answers the picture was drawn with, which decide what shows (§11.8). `answers` are theirs as they are. */
  waiting?: Answers;
  /** Values only the browser knows: hidden fields by key, and `sf_page`. Empty on the server. */
  fills?: Record<string, string>;
  /** Why the last send didn't go through, shown under the buttons of the step they're on. */
  sendError?: string;
  /** The form isn't open (closed, paused, full): this message takes the steps' place. */
  closed?: string;
  /** Room the steps keep while something the visitor didn't ask for replaces the step (px). */
  hold?: number;
  /** A returning visitor's step (and question), offered in the progress line (§11.7). */
  resumeAt?: { n: number };
  /** Save and finish later: the server offers links, so the button shows (its room is always kept). */
  linkOffered?: boolean;
  /** Save and finish later's screen, in the steps' place. */
  later?: LaterView;
  /** Opened from an emailed link: when the answers were saved, shown on the step until they move on. */
  savedNote?: string;
  /** Files being uploaded, by field key. */
  uploads?: Record<string, UploadItem[]>;
  /** The booking question's month, days and times, once JavaScript has asked for them. */
  booking?: BookingView;
  /** The time booked when the form was sent, for the thank-you's calendar links. */
  booked?: BookedEvent;
  /** The step being left, still drawn while the next one slides in over it. */
  leaving?: number;
  /** The payment question's state, once JavaScript is running (§5.7). */
  pay?: PayView & { due?: number };
  /** The discount code: the box it's in, whether it's being checked, applied or turned down, and what to say (§5.6). */
  coupon?: { box: string; state: "checking" | "applied" | "invalid"; message: string };
  /** What the human check draws in its slot (human-check.ts): Turnstile's frame, once the visitor has started; `open` while Cloudflare asks for a click. */
  check?: { frame?: ReactNode; open: boolean };
  /** The page's HTML came from a renderer before `MARKUP` 2. */
  old?: boolean;
  /** Questions a failed check points at (its `fields`). */
  pointed?: ReadonlySet<string>;
  /** JavaScript is running. Until then the HTML must work on its own, so nothing is inert. */
  live?: boolean;
  /** The page never loads the script: always draw the no-JavaScript layout (FormProps.static). */
  static?: boolean;
  busy: boolean;
}

// ── Small helpers ────────────────────────────────────────────────────────────

/** The `data-sf` part, plus your class for that part when you gave one. */
const part = (v: View, p: Part, extra?: string): { "data-sf": Part; className?: string } => {
  const c = [v.classNames[p], extra].filter(Boolean).join(" ");
  return c ? { "data-sf": p, className: c } : { "data-sf": p };
};

const text = (v: View, t: string | undefined): string => (t ? fillTokens(t, v.tokens) : "");

/** Rich text (§4.8) as safe HTML: core escapes every value and allows only https, mailto and tel links. */
const rich = (v: View, src: string | undefined): { __html: string } | undefined =>
  src ? { __html: richTextToHtml(src, v.tokens) } : undefined;

/** Inline rich text (one paragraph, no `<p>`), for labels such as a consent's wording. */
const richInline = (v: View, src: string): { __html: string } =>
  ({ __html: richTextToHtml(src, v.tokens).replace(/^<p>|<\/p>$/g, "").replace(/<\/p>\n<p>/g, "<br><br>") });

const fid = (v: View, key: string) => `${v.idBase}-${key}`;

const blockId = (b: Field | Group | Content): string => (b.kind === "field" ? b.key : b.id);

/** A price in major units (an option's `+$50`), formatted like every other amount (§5.1). */
const money = (v: View, major: number): string => {
  const cur = currencyOf(v.def);
  return formatMoney(Math.round(major * 10 ** currencyDecimals(cur)), cur, v.def.locale);
};

/** Fields whose control is a group of inputs, labelled by a `legend` (§11.8). */
const usesFieldset = (f: Field): boolean =>
  (f.type === "choice" && f.display !== "dropdown") || f.type === "rating" || f.type === "booking" || f.type === "payment";

function describedBy(v: View, f: Field): string {
  const ids: string[] = [];
  if (f.help) ids.push(`${fid(v, f.key)}-help`);
  ids.push(`${fid(v, f.key)}-error`);
  const s = v.pointed?.has(f.key) ? v.def.steps.find((x) => x.checks?.some((c) => c.fields?.includes(f.key))) : undefined;
  if (s) ids.push(`${v.idBase}-step-${s.id}-checks`);
  return ids.join(" ");
}

/** The value a control shows: the answer, else the field's default. */
function valueOf(v: View, f: Field): AnswerValue | undefined {
  const a = v.answers[f.key];
  if (a !== undefined) return a;
  return "default" in f ? (f.default as AnswerValue | undefined) : undefined;
}

/** Marked as needing a fix: it has an error of its own, or a failed check is about it. */
const isInvalid = (v: View, f: Field): boolean => v.errors[f.key] !== undefined || v.pointed?.has(f.key) === true;

const isRequired = (v: View, f: Field): boolean => v.ev.blocks[f.key]?.required ?? f.required === true;

/** The HTML `required` attribute only on fields required on every path (§10.4), so no-JS visitors are never trapped. */
/** What every visitor must answer, worked out once per definition: those carry `required` in the HTML, so the browser checks them before JavaScript. */
const mustAnswer = new WeakMap<FormDefinition, ReadonlySet<string>>();
const htmlRequired = (v: View, f: Field): boolean => {
  let keys = mustAnswer.get(v.def);
  if (!keys) mustAnswer.set(v.def, (keys = new Set(alwaysRequired(v.def))));
  return keys.has(f.key);
};

/**
 * A step (or, in conversational mode, a screen) whose only question is a booking every visitor must
 * answer, before the form's last step: picking the time is the step's way on (§4.5.3), so it turns
 * into Next in place and the step has no separate button. Optional or conditional, it keeps its
 * Next, or a visitor who skips it couldn't move on; on the last step, Send stays as it is.
 */
const timeGoMemo = new WeakMap<FormDefinition, ReadonlyMap<number, string>>();
export function timeGoSteps(def: FormDefinition): ReadonlyMap<number, string> {
  let m = timeGoMemo.get(def);
  if (m) return m;
  const out = new Map<number, string>();
  if (def.presentation.mode !== "single") {
    def.steps.forEach((s, i) => {
      if (s.blocks.some((b) => b.kind === "group")) return;
      const asked = s.blocks.filter((b): b is Field => b.kind === "field" && b.type !== "hidden");
      const f = asked[0];
      // Not the form's last step: there the way on is Send, whose own button (and label) stays.
      if (i < def.steps.length - 1 && asked.length === 1 && f?.type === "booking" && f.required === true && !f.requiredWhen && !f.visibleWhen) out.set(i, f.key);
    });
  }
  timeGoMemo.set(def, (m = out));
  return m;
}
const stepOfKey = (def: FormDefinition, key: string): number => def.steps.findIndex((s) => s.blocks.some((b) => b.kind === "field" && b.key === key));

// ── Labels, help and errors ──────────────────────────────────────────────────

/**
 * `spoken`: the asterisk is also read out, for a group of tick boxes. Inputs and radio groups say
 * "required" through `required`/`aria-required`, which a group of tick boxes can't carry.
 */
function Marker({ v, f, spoken }: { v: View; f: Field; spoken?: boolean }) {
  const marker = v.def.presentation.requiredMarker;
  if (marker === "asterisk" && isRequired(v, f)) {
    return spoken
      ? <span {...part(v, "required")}><span aria-hidden="true"> *</span><span className="sf-visually-hidden"> (required)</span></span>
      : <span {...part(v, "required")} aria-hidden="true"> *</span>;
  }
  // Paying is never a choice: it's asked for when there's something to pay, and the box says when there isn't.
  if (marker === "optional-label" && f.type !== "payment" && !isRequired(v, f)) return <span {...part(v, "optional")}> (optional)</span>;
  return null;
}

/** Whether a question carries a mark, whichever way it's now required: the mark itself follows `requiredWhen`. */
const hasMarker = (v: View, f: Field): boolean => v.def.presentation.requiredMarker !== "none" && (v.def.presentation.requiredMarker === "optional-label" || f.required === true || f.requiredWhen !== undefined);

function Label({ v, f, as, spoken }: { v: View; f: Field; as: "label" | "legend"; spoken?: boolean }) {
  const hidden = f.type !== "checkbox" && f.labelHidden;
  const props = { ...part(v, "label", hidden ? "sf-visually-hidden" : undefined), ...(hidden ? { "data-label-hidden": "" } : {}) };
  if (as === "legend") return <legend {...props} id={`${fid(v, f.key)}-label`}>{text(v, f.label)}<Marker v={v} f={f} spoken={spoken} /></legend>;
  return <label {...props} id={`${fid(v, f.key)}-label`} htmlFor={fid(v, f.key)}>{text(v, f.label)}<Marker v={v} f={f} /></label>;
}

function Help({ v, f }: { v: View; f: Field }) {
  if (!f.help) return null;
  return <div {...part(v, "help")} id={`${fid(v, f.key)}-help`} dangerouslySetInnerHTML={rich(v, f.help)} />;
}

/** A plain block, not a paragraph: the line is kept for the message even when empty, and a site's paragraph spacing mustn't double it. */
function ErrorText({ v, id, k }: { v: View; id: string; k: string }) {
  return <div {...part(v, "error")} id={`${id}-error`}>{v.errors[k] ?? ""}</div>;
}

// ── Controls ─────────────────────────────────────────────────────────────────

// A web address is a text box with the web keyboard: `type="url"` makes a browser without JavaScript refuse
// "northwind.co", which the form takes (§4.5).
const INPUT_TYPES: Partial<Record<Field["type"], string>> = { text: "text", email: "email", phone: "tel", date: "date", time: "time" };
const AUTOCOMPLETE: Partial<Record<Field["type"], string>> = { email: "email", phone: "tel", url: "url" };
const INPUT_MODE: Partial<Record<Field["type"], "email" | "tel" | "url" | "decimal" | "numeric">> = { email: "email", phone: "tel", url: "url", number: "decimal", quantity: "numeric" };

function common(v: View, f: Field) {
  const invalid = isInvalid(v, f);
  return {
    id: fid(v, f.key),
    name: `sf[${f.key}]`,
    "aria-describedby": describedBy(v, f),
    ...(invalid ? { "aria-invalid": true as const } : {}),
    ...(f.readOnly ? (f.type === "choice" || f.type === "checkbox" || f.type === "consent" ? { "aria-readonly": true as const } : { readOnly: true }) : {}),
    ...(htmlRequired(v, f) ? { required: true } : {}),
  };
}

function TextLike({ v, f }: { v: View; f: Field }) {
  const val = valueOf(v, f);
  const lim = f.type === "text" || f.type === "textarea" ? f : undefined;
  const attrs = {
    ...common(v, f),
    defaultValue: typeof val === "string" || typeof val === "number" ? String(val) : "",
    ...(f.placeholder ? { placeholder: text(v, f.placeholder) } : {}),
    autoComplete: f.autocomplete ?? AUTOCOMPLETE[f.type] ?? "off",
    ...(INPUT_MODE[f.type] ? { inputMode: INPUT_MODE[f.type] } : {}),
    ...(lim?.maxLength ? { maxLength: lim.maxLength } : {}),
    ...(lim?.minLength ? { minLength: lim.minLength } : {}),
  };
  if (f.type === "textarea") return <textarea {...part(v, "textarea")} {...attrs} rows={f.rows ?? 4} />;
  if (f.type === "date") {
    // Absolute limits are baked; relative ones ("today", "+5d") depend on the visitor's day, so the runtime sets them.
    const abs = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
    return <input {...part(v, "input")} {...attrs} type="date" min={abs(f.min)} max={abs(f.max)} />;
  }
  if (f.type === "time") return <input {...part(v, "input")} {...attrs} type="time" min={f.min} max={f.max} step={f.stepMinutes ? f.stepMinutes * 60 : undefined} />;
  if (f.type === "number") {
    const input = <input {...part(v, "input")} {...attrs} type="text" />;
    const each = eachTag(v, f.unitPrice);
    if (!f.prefix && !f.suffix && !each) return input;
    return (
      <div data-sf-affixed="">
        {f.prefix && <span {...part(v, "affix")} data-side="start" aria-hidden="true">{f.prefix}</span>}
        {input}
        {f.suffix && <span {...part(v, "affix")} data-side="end" aria-hidden="true">{f.suffix}</span>}
        {each}
      </div>
    );
  }
  return <input {...part(v, "input")} {...attrs} type={f.type === "url" && v.old ? "url" : INPUT_TYPES[f.type] ?? "text"} />;
}

/**
 * An option's price as a short tag: "$120" for a pick-one option (it is the price), "+$40" for an
 * add-on (a tick box or a pick-many option), "−$20" for a discount. Whole amounts drop the cents;
 * the summary and totals always show them.
 */
function priceText(v: View, price: number, addOn: boolean): string {
  const cur = currencyOf(v.def);
  const abs = Math.abs(price);
  let amount = money(v, abs);
  if (Number.isInteger(abs)) {
    try { amount = new Intl.NumberFormat(v.def.locale, { style: "currency", currency: cur, minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(abs); } catch { /* keep the full form */ }
  }
  return `${price < 0 ? "−" : addOn ? "+" : ""}${amount}`;
}

function priceTag(v: View, price: number | undefined, addOn: boolean): ReactNode {
  if (price === undefined || price === 0) return null;
  return <span {...part(v, "choice-price")}>{priceText(v, price, addOn)}</span>;
}

/** What one of a quantity or number costs, beside it (§5.2): "$45 each". */
function eachTag(v: View, price: number | undefined): ReactNode {
  if (!price || v.old) return null;
  return <span {...part(v, "choice-price")}>{`${priceText(v, price, false)} each`}</span>;
}

function Choice({ v, f }: { v: View; f: ChoiceField }) {
  const val = valueOf(v, f);
  const selected = new Set(Array.isArray(val) ? val.map(String) : typeof val === "string" ? [val] : []);
  const otherVal = v.answers[`${f.key}__other`];
  const drawnWith: unknown = v.waiting ? v.waiting[f.key] ?? f.default : val;
  const other = [drawnWith].flat().includes(OTHER_VALUE);

  if (f.display === "dropdown") {
    const c = common(v, f);
    return (
      <>
        <select {...part(v, "select")} {...c} name={f.multiple ? `sf[${f.key}][]` : c.name} multiple={f.multiple} {...(f.autocomplete ? { autoComplete: f.autocomplete } : {})} defaultValue={f.multiple ? [...selected] : [...selected][0] ?? ""}>
          {!f.multiple && <option value="">{dropdownPrompt(f, v.tokens)}</option>}
          {f.options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{`${text(v, o.label)}${o.description && !v.old ? ` · ${text(v, o.description)}` : ""}${o.price ? ` (${priceText(v, o.price, f.multiple === true)})` : ""}`}</option>)}
          {f.other && <option value={OTHER_VALUE}>{text(v, f.other.label)}</option>}
        </select>
        {f.other && <OtherInput v={v} f={f} hidden={!other} value={otherVal} />}
      </>
    );
  }

  const type = f.multiple ? "checkbox" : "radio";
  const name = f.multiple ? `sf[${f.key}][]` : `sf[${f.key}]`;
  // Conversational mode: each option shows the letter that picks it (A, B, C…), for keyboards only.
  const keys = v.def.presentation.mode === "conversational";
  const options: Option[] = f.other ? [...f.options, { value: OTHER_VALUE, label: f.other.label }] : f.options;
  const invalid = isInvalid(v, f);
  return (
    <>
      <div {...part(v, "choices")} data-display={f.display} data-count={options.length}>
        {options.map((o, i) => {
          const on = selected.has(o.value);
          const asset = o.asset ? v.def.assets?.[o.asset] : undefined;
          return (
            <label key={o.value} {...part(v, "choice")} data-value={o.value} {...(on ? { "data-state": "selected" } : o.disabled ? { "data-state": "disabled" } : {})}>
              <input
                {...part(v, "choice-input")}
                type={type}
                name={name}
                value={o.value}
                defaultChecked={on}
                disabled={o.disabled}
                aria-describedby={describedBy(v, f)}
                {...(invalid ? { "aria-invalid": true as const } : {})}
                {...(!f.multiple && htmlRequired(v, f) ? { required: true } : {})}
              />
              {keys && i < 26 && <span {...part(v, "choice-key")} aria-hidden="true">{String.fromCharCode(65 + i)}</span>}
              {f.display === "swatch" && o.swatch && <span {...part(v, "swatch")} style={{ background: o.swatch }} aria-hidden="true" />}
              {f.display === "image" && asset && <img {...part(v, "choice-image")} src={asset.url} width={asset.width} height={asset.height} alt="" aria-hidden="true" loading="lazy" decoding="async" />}
              <span {...part(v, "choice-label")}>{text(v, o.label)}</span>
              {/* A real space before the description, so the parts never run together when read aloud or left
                  unstyled. Inside the span, not between elements: some builders (Webflow) can't hold text between elements. */}
              {o.description && <span {...part(v, "choice-description")}>{` ${text(v, o.description)}`}</span>}
              {o.price !== undefined && " "}{priceTag(v, o.price, f.multiple === true)}
            </label>
          );
        })}
      </div>
      {f.other && <OtherInput v={v} f={f} hidden={!other} value={otherVal} />}
    </>
  );
}

function OtherInput({ v, f, hidden, value }: { v: View; f: ChoiceField; hidden: boolean; value: AnswerValue | undefined }) {
  const key = `${f.key}__other`;
  return (
    <div data-sf-other="" {...(hidden ? { hidden: true, "data-sf-cond": "" } : {})}>
      <input
        {...part(v, "other-input")}
        id={fid(v, key)}
        name={`sf[${key}]`}
        type="text"
        aria-label={text(v, f.other!.label)}
        placeholder={text(v, f.other!.placeholder) || undefined}
        defaultValue={typeof value === "string" ? value : ""}
        maxLength={500}
        aria-describedby={`${fid(v, key)}-error`}
      />
      <ErrorText v={v} id={fid(v, key)} k={key} />
    </div>
  );
}

function Checkbox({ v, f }: { v: View; f: Extract<Field, { type: "checkbox" | "consent" }> }) {
  const on = valueOf(v, f) === true;
  return (
    <label {...part(v, "choice")} {...(on ? { "data-state": "checked" } : {})}>
      <input {...part(v, "choice-input")} {...common(v, f)} type="checkbox" value="1" defaultChecked={on} />
      {f.type === "consent"
        ? hasMarker(v, f) && !v.old
          ? <span {...part(v, "choice-label")}><span dangerouslySetInnerHTML={richInline(v, f.body)} /><Marker v={v} f={f} /></span>
          : <span {...part(v, "choice-label")} dangerouslySetInnerHTML={richInline(v, f.body)} />
        : <span {...part(v, "choice-label")}>{text(v, f.label)}<Marker v={v} f={f} /></span>}
      {f.type === "checkbox" && priceTag(v, f.price, true)}
    </label>
  );
}

function Quantity({ v, f }: { v: View; f: Extract<Field, { type: "quantity" }> }) {
  const val = valueOf(v, f);
  const n = typeof val === "number" ? val : f.min ?? 0;
  const label = text(v, f.label);
  const { lo, top } = quantityEnds(f);
  return (
    <div {...part(v, "quantity")}>
      <button {...part(v, "quantity-button")} type="button" data-dir="down" aria-label={`Fewer: ${label}`} aria-controls={fid(v, f.key)} disabled={f.readOnly || n <= lo}>−</button>
      <input {...part(v, "quantity-value")} {...common(v, f)} type="text" inputMode="numeric" {...(f.placeholder ? { placeholder: text(v, f.placeholder) } : {})} defaultValue={val === "" ? "" : String(n)} autoComplete={f.autocomplete ?? "off"} />
      <button {...part(v, "quantity-button")} type="button" data-dir="up" aria-label={`More: ${label}`} aria-controls={fid(v, f.key)} disabled={f.readOnly || n >= top}>+</button>
      {f.unitLabel && <span {...part(v, "affix")} data-side="end">{text(v, f.unitLabel)}</span>}
      {eachTag(v, f.unitPrice)}
    </div>
  );
}

function Rating({ v, f }: { v: View; f: Extract<Field, { type: "rating" }> }) {
  const val = valueOf(v, f);
  const items = Array.from({ length: f.max - (f.min ?? 1) + 1 }, (_, i) => i + (f.min ?? 1));
  // A rating from 0 has "0" before its stars: none of them, not a star of its own.
  const none = (n: number) => f.display === "stars" && n === 0 && !v.old;
  return (
    <div {...part(v, "rating")} data-display={f.display}>
      {f.minLabel && <span data-sf-rating-end="start">{text(v, f.minLabel)}</span>}
      {items.map((n) => (
        <label key={n} {...part(v, "rating-item")} {...(none(n) ? { "data-none": "" } : {})} {...(val === n ? { "data-state": "selected" } : f.display === "stars" && typeof val === "number" && n < val && !none(n) ? { "data-state": "lit" } : {})}>
          <input {...part(v, "choice-input")} type="radio" name={`sf[${f.key}]`} value={n} defaultChecked={val === n} aria-describedby={describedBy(v, f)} {...(isInvalid(v, f) ? { "aria-invalid": true as const } : {})} />
          <span {...part(v, "choice-label")}>{f.display === "stars" && !none(n) ? <><span aria-hidden="true">★</span><span className="sf-visually-hidden">{n}</span></> : n}</span>
        </label>
      ))}
      {f.maxLabel && <span data-sf-rating-end="end">{text(v, f.maxLabel)}</span>}
    </div>
  );
}

const fileSize = (bytes: number): string =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB`;

function FileInput({ v, f }: { v: View; f: Extract<Field, { type: "file" }> }) {
  const max = f.maxFiles ?? 1;
  const picked = v.answers[f.key];
  const files = Array.isArray(picked) ? (picked as unknown[]).filter((x): x is FileRef => typeof x === "object" && x !== null && "name" in x) : [];
  const items = v.uploads?.[f.key] ?? files.map((x): UploadItem => ({ name: x.name, size: x.size, state: "done" }));
  return (
    <div {...part(v, "file")}>
      <label {...part(v, "file-drop")} htmlFor={fid(v, f.key)}>
        <span data-sf-file-prompt="">{max > 1 ? `Add up to ${max} files` : "Add a file"}</span>
        <span data-sf-file-hint="">{`${f.accept.join(", ")} · up to ${fileLimitMB(f)} MB`}</span>
      </label>
      <input {...part(v, "input")} {...common(v, f)} type="file" accept={f.accept.join(",")} multiple={max > 1} />
      {/* Promise: picking a file moves nothing. The list keeps room for its rows from the start
          (up to three; more scroll), so a file arriving from the file dialog never pushes the page down. */}
      <ul data-sf-file-list="" aria-live="polite" style={{ ["--sf-file-rows" as string]: Math.min(max, 3) }}>
        {items.length ? items.map((x, i) => (
          <li key={i} {...part(v, "file-item")} data-state={x.state === "failed" ? "invalid" : x.state === "uploading" ? "loading" : "done"}>
            <span data-sf-file-name="">{x.name}</span> <span data-sf-file-size="">{fileSize(x.size)}</span>
            {x.state === "uploading" && <span data-sf-file-status=""> · Uploading…</span>}
            {x.state === "failed" && <span data-sf-file-status="">{` · ${x.message ?? "Didn't upload"}`}</span>}
          </li>
        )) : <li data-sf-file-none="">{max > 1 ? "No files yet" : "No file chosen"}</li>}
      </ul>
    </div>
  );
}

function HiddenInput({ v, f }: { v: View; f: Extract<Field, { type: "hidden" }> }) {
  const val = v.fills?.[f.key] ?? ("const" in f.source ? f.source.const : "");
  return <input type="hidden" name={`sf[${f.key}]`} value={val} readOnly data-sf-key={f.key} />;
}

// ── Fields, groups and content ───────────────────────────────────────────────

/** The label a booking's picked time takes as the step's way on: the step's Next, or Send on the last step of their path. */
function goOf(v: View, f: Field): { go?: ReactNode } {
  const i = stepOfKey(v.def, f.key);
  if (timeGoSteps(v.def).get(i) !== f.key) return {};
  const labels = v.def.presentation.labels;
  const s = v.def.steps[i]!;
  if (v.def.presentation.mode === "conversational") {
    const path = screenPath(v.def, v.ev);
    const at = path.findIndex((x) => x.step === i);
    const last = at >= 0 ? at === path.length - 1 : i === v.def.steps.length - 1;
    const endOfStep = at >= 0 && path[at + 1]?.step !== i;
    return { go: last ? <SubmitLabel v={v} /> : (endOfStep && text(v, s.nextLabel)) || text(v, labels.next) };
  }
  const path = pathIndexes(v);
  const last = path.includes(i) ? path[path.length - 1] === i : i === v.def.steps.length - 1;
  return { go: last ? <SubmitLabel v={v} /> : text(v, s.nextLabel) || text(v, labels.next) };
}

/**
 * Whether Pay's own label says what's charged: `{total}` where the whole total is, `{deposit}` where a
 * deposit is. Any other figure on the button isn't the charge, so the payment question says it.
 * On HTML from before (`old`), the line comes once they've answered something.
 */
function buttonSaysDue(v: View): boolean {
  const submit = v.def.presentation.labels.submit;
  if (v.old && !v.reviewing) return /\{(total|deposit|subtotal|balance)[|}]/.test(submit);
  const a = paymentField(v.def)?.amount;
  return !!a && "from" in a && new RegExp(`\\{${a.deposit ? "deposit" : a.from}[|}]`).test(submit);
}

function FieldBlock({ v, f }: { v: View; f: Field }) {
  if (f.type === "hidden") return <HiddenInput v={v} f={f} />;
  const visible = v.ev.blocks[f.key]?.visible ?? true;
  const invalid = isInvalid(v, f);
  const shared = {
    // Marks a block, a child of the form's grid, for the layout rules (css.ts), which can't use ">".
    "data-sf-block": "",
    "data-type": f.type,
    "data-key": f.key,
    ...(f.type === "choice" ? { "data-display": f.display } : {}),
    ...(f.width && f.width !== "full" ? { "data-width": f.width } : {}),
    ...(invalid ? { "data-state": "invalid" } : {}),
    ...(f.readOnly ? { "data-readonly": "" } : {}),
    ...(!visible ? { hidden: true, "data-sf-cond": "" } : {}),
  };
  const control = (() => {
    switch (f.type) {
      case "choice": return <Choice v={v} f={f} />;
      case "checkbox": case "consent": return <Checkbox v={v} f={f} />;
      case "quantity": return <Quantity v={v} f={f} />;
      case "rating": return <Rating v={v} f={f} />;
      case "file": return <FileInput v={v} f={f} />;
      case "booking": return <BookingInput f={f} c={{ def: v.def, part: (p) => part(v, p), live: !!v.live && !v.static, booking: v.booking, picked: typeof v.answers[f.key] === "string" ? v.answers[f.key] as string : "", invalid, describedBy: describedBy(v, f), required: isRequired(v, f), id: fid(v, f.key), ...goOf(v, f) }} />;
      case "payment": return <PaymentInput f={f} c={{ def: v.def, id: fid(v, f.key).slice(3), part: (p) => part(v, p), pay: (v.live && !v.static) || v.pay?.state === "preview" ? v.pay : undefined, due: v.pay?.due ?? v.ev.payment?.amount ?? 0, amountLine: !buttonSaysDue(v) }} />;
      default: return <TextLike v={v} f={f} />;
    }
  })();
  if (usesFieldset(f)) {
    // One pick (radios, stars): a radio group, which can say "required". Several picks: a plain group.
    const radios = f.type === "rating" || (f.type === "choice" && !f.multiple);
    return (
      <fieldset {...part(v, "field")} {...shared} {...(radios ? { role: "radiogroup" } : {})} aria-describedby={describedBy(v, f)} {...(radios && isRequired(v, f) ? { "aria-required": true } : {})} {...(radios && f.readOnly ? { "aria-readonly": true } : {})}>
        <Label v={v} f={f} as="legend" spoken={!radios} />
        <Help v={v} f={f} />
        {control}
        <ErrorText v={v} id={fid(v, f.key)} k={f.key} />
      </fieldset>
    );
  }
  const boxy = f.type === "checkbox" || f.type === "consent";
  return (
    <div {...part(v, "field")} {...shared}>
      {!boxy && <Label v={v} f={f} as="label" />}
      {boxy && f.type === "consent" && <span {...part(v, "label")} id={`${fid(v, f.key)}-label`} data-label-hidden="" className={[v.classNames.label, "sf-visually-hidden"].filter(Boolean).join(" ")}>{text(v, f.label)}</span>}
      <Help v={v} f={f} />
      {control}
      <ErrorText v={v} id={fid(v, f.key)} k={f.key} />
    </div>
  );
}

function ContentBlock({ v, c }: { v: View; c: Content }) {
  const visible = v.ev.blocks[c.id]?.visible ?? true;
  const shared = {
    "data-sf-block": "",
    "data-type": c.type,
    "data-id": c.id,
    ...(c.width && c.width !== "full" ? { "data-width": c.width } : {}),
    ...(!visible ? { hidden: true, "data-sf-cond": "" } : {}),
  };
  switch (c.type) {
    case "text": return <div {...part(v, "content")} {...shared} dangerouslySetInnerHTML={rich(v, c.body)} />;
    case "divider": return <hr {...part(v, "divider")} {...shared} />;
    case "image": {
      const a = c.asset ? v.def.assets?.[c.asset] : undefined;
      if (!a) return null;
      return <img {...part(v, "image")} {...shared} src={a.url} width={a.width} height={a.height} alt={text(v, a.alt)} aria-hidden={text(v, a.alt) ? undefined : "true"} loading="lazy" decoding="async" />;
    }
    case "summary": return <Summary v={v} shared={shared} o={c.summary ?? {}} />;
    case "review": return <Review v={v} shared={shared} c={c} />;
    case "coupon": return <CouponBox v={v} shared={shared} id={c.id} />;
  }
}

/** An answer as it reads in a review: core's wording, with the unit the question shows beside its box ("$500", "40 m²"). */
function readAnswer(v: View, f: Field, value: AnswerValue): string {
  // An option's label can hold {tokens}, filled here as they are on the question itself.
  if (f.type === "choice") return formatAnswer({ ...f, options: f.options.map((o) => ({ ...o, label: text(v, o.label) })) }, value, v.ev.effective, v.def);
  // A booked time's token also names the visitor's time zone where it isn't the business's.
  if (f.type === "booking") return v.tokens[f.key] ?? formatAnswer(f, value, v.ev.effective, v.def);
  const said = formatAnswer(f, value, v.ev.effective, v.def);
  if (f.type === "number") return `${f.prefix ?? ""}${/\p{L}$/u.test(f.prefix ?? "") ? " " : ""}${said}${f.suffix ? `${f.suffix === "%" ? "" : " "}${f.suffix}` : ""}`;
  if (f.type === "quantity" && f.unitLabel) return `${said} ${text(v, f.unitLabel)}`;
  return said;
}

interface AnswerGroup { s: Step; items: { f: Field; said: string }[] }

/** The answers under each step's title, for the steps asked for: what a person reads, so no hidden fields and no payment. */
const answerGroups = (v: View, on: (s: Step, index: number) => boolean): AnswerGroup[] => v.def.steps.flatMap((s, i) => {
  if (!on(s, i)) return [];
  const items = stepFields(s).flatMap((f) => {
    const value = v.ev.effective[f.key];
    return value === undefined || f.type === "hidden" || f.type === "payment" ? [] : [{ f, said: readAnswer(v, f, value) }];
  });
  return items.length ? [{ s, items }] : [];
});

function AnswerList({ v, groups, editLinks }: { v: View; groups: AnswerGroup[]; editLinks?: boolean }) {
  return groups.map(({ s, items }) => (
    <Fragment key={s.id}>
      {v.def.steps.length > 1 && s.title && <p {...part(v, "review-title")}>{text(v, s.title)}</p>}
      <dl data-sf-review-list="">
        {items.map(({ f, said }) => (
          <div key={f.key} {...part(v, "review-item")}>
            <dt>{text(v, f.label)}</dt>
            <dd data-sf-review-answer="">{said}</dd>
            {editLinks && <dd data-sf-review-action=""><button {...part(v, "review-edit")} type="button" data-edit={f.key}>Edit<span className="sf-visually-hidden">{` ${text(v, f.label)}`}</span></button></dd>}
          </div>
        ))}
      </dl>
    </Fragment>
  ));
}

/**
 * The answers so far (§11.8), from the evaluated form: a question that doesn't show has no answer
 * here. Empty in the server's HTML and until the visitor starts or moves on, so nothing is claimed
 * before there's an answer, no Edit waits for a script, and nothing moves as the page loads.
 */
function Review({ v, shared, c }: { v: View; shared: Record<string, unknown>; c: Content }) {
  const { steps: only = "all", editLinks = false } = c.review ?? {};
  const own = v.def.steps.findIndex((s) => s.blocks.some((b) => b.kind !== "field" && (b.id === c.id || (b.kind === "group" && b.blocks.some((x) => x.kind === "content" && x.id === c.id)))));
  // "All" is the steps up to this one: a later step's starting values aren't answers yet.
  const groups = !v.reviewing ? [] : answerGroups(v, (s, i) => (only === "all" ? v.def.presentation.mode === "single" || i <= own : only.includes(s.id)));
  return (
    <div {...part(v, "review")} {...shared}>
      <AnswerList v={v} groups={groups} editLinks={editLinks} />
      {v.reviewing && !groups.length && <p data-sf-review-empty="">Your answers show here as you go.</p>}
    </div>
  );
}

/** The discount code box. Without JavaScript the code is posted as `sf_coupon` and checked on send. */
function CouponBox({ v, shared, id: box }: { v: View; shared: Record<string, unknown>; id: string }) {
  const c = v.coupon?.box === box ? v.coupon : undefined;
  // A form can have a box on each of two paths; the first keeps the plain id.
  const id = v.old || allContent(v.def).find((x) => x.type === "coupon")?.id === box ? `${v.idBase}-coupon` : `${v.idBase}-coupon-${box}`;
  return (
    <div {...part(v, "coupon")} {...shared} {...(c ? { "data-state": c.state } : {})}>
      <label htmlFor={id}>Discount code</label>
      <div data-sf-coupon-row="">
        <input {...part(v, "coupon-input")} id={id} name="sf_coupon" type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-describedby={`${id}-result`} {...(c?.state === "invalid" ? { "aria-invalid": true } : {})} />
        <button {...part(v, "coupon-button")} type="button" {...(c?.state === "checking" ? { "data-state": "loading", "aria-busy": true } : {})}>Apply</button>
      </div>
      {!v.old && <p data-sf-nojs="">We’ll check the code when you send.</p>}
      <p {...part(v, "coupon-result")} id={`${id}-result`} aria-live="polite">{c?.message ?? ""}</p>
    </div>
  );
}

type SummaryOpts = { title?: string; lines?: "all" | string[]; showTax?: boolean; showDeposit?: boolean; showBalance?: boolean; emptyText?: string };

function Summary({ v, shared, o, aside }: { v: View; shared: Record<string, unknown>; o: SummaryOpts; aside?: boolean }) {
  const p = v.ev.pricing;
  const fmt = (minor: number) => (p ? formatMoney(minor, p.currency, v.def.locale) : "");
  const lines = p ? (Array.isArray(o.lines) ? p.lines.filter((l) => (o.lines as string[]).includes(l.id)) : p.lines) : [];
  const has = !!p && lines.length > 0;
  const tax = v.def.tax;
  const deposit = depositOf(v.def);
  const row = (key: string, name: Part, label: string, amount: string, extra: Record<string, string> = {}) =>
    <div key={key} {...part(v, name)} {...extra}><dt title={label}>{label}</dt><dd>{amount}</dd></div>;
  const Tag = aside ? "aside" : "div";
  return (
    <Tag {...part(v, "summary")} {...shared} {...(aside ? { "data-placement": "aside", "aria-label": text(v, o.title) || "Price" } : {})}>
      {o.title && <p {...part(v, "summary-title")}>{text(v, o.title)}</p>}
      {/* The lines that apply now: a line appears when the visitor's answer brings it in (their own
          doing, §11.8), never as a blank row kept for later. */}
      <div data-sf-summary-body="" aria-live="polite">
        <dl data-sf-summary-lines="">
          {has
            ? lines.map((l) => row(l.id, "summary-line", text(v, l.label), fmt(l.amount), l.id === "coupon" ? { "data-kind": "coupon" } : {}))
            : row("empty", "summary-line", text(v, o.emptyText) || "Your total shows here as you choose.", "\u00a0", { "data-sf-summary-empty": "" })}
          {tax && o.showTax !== false && (has && p.tax !== undefined ? row("tax", "summary-line", text(v, tax.label), fmt(p.tax), { "data-kind": "tax" }) : null)}
          {has && row("total", "summary-total", "Total", fmt(p.total))}
          {deposit && o.showDeposit !== false && (has && p.deposit !== undefined ? row("deposit", "summary-deposit", text(v, deposit.label) || "Due today", fmt(p.deposit)) : null)}
          {deposit && o.showBalance !== false && (has && p.balance !== undefined ? row("balance", "summary-balance", "Balance", fmt(p.balance)) : null)}
        </dl>
      </div>
    </Tag>
  );
}

function GroupBlock({ v, g }: { v: View; g: Group }) {
  const visible = v.ev.blocks[g.id]?.visible ?? true;
  return (
    <fieldset {...part(v, "group")} data-sf-block="" data-id={g.id} {...(g.width && g.width !== "full" ? { "data-width": g.width } : {})} {...(!visible ? { hidden: true, "data-sf-cond": "" } : {})}>
      {g.title && <legend {...part(v, "group-title")}>{text(v, g.title)}</legend>}
      {g.description && <div {...part(v, "group-description")} dangerouslySetInnerHTML={rich(v, g.description)} />}
      <div {...part(v, "blocks")}>
        {g.blocks.map((b) => (b.kind === "field" ? <FieldBlock key={b.key} v={v} f={b} /> : <ContentBlock key={b.id} v={v} c={b} />))}
      </div>
    </fieldset>
  );
}

// ── Steps, navigation, progress and endings ──────────────────────────────────

/** The steps on the current path, in order (§7.2). HTML from before counted every step, and goes on doing so until their first input (§11.8). */
const pathIndexes = (v: View): number[] => (v.old && (v.waiting || !v.live) ? v.def.steps.flatMap((_, i) => (v.ev.steps[i]?.visible ? [i] : [])) : stepPath(v.def, v.ev));

function Progress({ v }: { v: View }) {
  const pr = v.def.presentation.progress;
  if (v.def.presentation.mode === "conversational") return <QuestionProgress v={v} />;
  const path = pathIndexes(v);
  if (v.def.presentation.mode !== "steps" || path.length < 2 || (!pr.bar && !pr.count && !pr.time)) return null;
  const at = Math.max(0, path.indexOf(v.active));
  const time = estimateText(v.def);
  const resume = v.resumeAt?.n ?? 0;
  const state = (n: number) => (v.done || n < at ? { "data-state": "done" } : n === at ? { "aria-current": "step" as const } : {});
  // Each step's title under its segment, when the steps have titles.
  const titled = v.def.steps.some((s) => s.title);
  return (
    <div {...part(v, "progress")}>
      {(pr.count || pr.time) && (resume > at + 1
        ? <ResumeLine v={v} where={`step ${resume}`} />
        : <p {...part(v, "progress-text")} aria-hidden="true">
            {pr.count && <span data-sf-progress-count="">{`Step ${at + 1} of ${path.length}`}</span>}
            {pr.time && <span data-sf-progress-time="">{time}</span>}
          </p>
      )}
      {pr.bar && <>
        {/* A segment per step on their path, and one more for the thank-you, lit once it shows. */}
        <div data-sf-progress-bar="" aria-hidden="true" style={{ ["--sf-steps" as string]: path.length + 1 }}>
          {path.map((i, n) => <span key={v.def.steps[i]!.id} {...part(v, "progress-segment")} {...state(n)} />)}
          <span key="sf-done" {...part(v, "progress-segment")} data-segment="done" {...(v.done ? { "data-state": "done" } : {})} />
        </div>
        {titled && (
          <div data-sf-progress-labels="" aria-hidden="true" style={{ ["--sf-steps" as string]: path.length + 1 }}>
            {path.map((i, n) => <span key={v.def.steps[i]!.id} {...part(v, "progress-label")} {...state(n)}>{text(v, v.def.steps[i]!.title) || "\u00a0"}</span>)}
            <span key="sf-done" {...part(v, "progress-label")} data-segment="done" {...(v.done ? { "data-state": "done" } : {})}>Done</span>
          </div>
        )}
      </>}
    </div>
  );
}

/** Conversational progress (§4.1.1): "Question 5 of about 8" and one line that fills as they answer. */
function QuestionProgress({ v }: { v: View }) {
  const pr = v.def.presentation.progress;
  const q = questionAt(screenPath(v.def, v.ev), v.screen);
  if (q.of < 2 || (!pr.bar && !pr.count && !pr.time)) return null;
  const time = estimateText(v.def);
  const filled = v.done ? 1 : q.before / q.of;
  const resume = v.resumeAt?.n ?? 0;
  return (
    <div {...part(v, "progress")}>
      {(pr.count || pr.time) && (resume > q.n
        ? <ResumeLine v={v} where={`question ${resume}`} />
        : <p {...part(v, "progress-text")} aria-hidden="true">
            {pr.count && <span data-sf-progress-count="">{`Question ${q.n} of ${pathCanChange(v.def) ? "about " : ""}${q.of}`}</span>}
            {pr.time && <span data-sf-progress-time="">{time}</span>}
          </p>
      )}
      {pr.bar && <div data-sf-progress-bar="" data-kind="line" aria-hidden="true"><span {...part(v, "progress-fill")} style={{ ["--sf-progress" as string]: Math.round(filled * 1000) / 1000 }} /></div>}
    </div>
  );
}

/**
 * Back to saved answers with the form in view (§11.7): the progress line offers their step instead
 * of moving the page to it. Same line, same height; one tap takes them there.
 */
function ResumeLine({ v, where }: { v: View; where: string }) {
  return (
    <p {...part(v, "progress-text")} data-sf-resume="">
      <span>Welcome back.</span>{" "}
      <button {...part(v, "resume")} type="button">{`Carry on from ${where}`}</button>
    </p>
  );
}

/**
 * Save and finish later (docs/save-and-finish-later.md §2): in the page's HTML from the start but not
 * shown or focusable until the server says links are offered, so its room is kept and nothing moves
 * when it appears (a demo offers them from the start). Without JavaScript it's not there at all (the
 * no-script CSS).
 */
function SaveLater({ v }: { v: View }) {
  if (v.def.presentation.saveResume !== true) return null;
  const label = text(v, v.def.presentation.labels.saveLater) || "Save and finish later";
  return <button {...part(v, "button-save")} type="button" {...(!v.linkOffered ? { "data-sf-wait": "", tabIndex: -1, "aria-hidden": true } : {})}>{label}</button>;
}

/** What each screen says, and its two buttons (the second may be absent). Plain words, from the visitor's side. A demo emails nothing, and says so. */
function laterWords(l: LaterView, demo: boolean): { title: string; body: string[]; go?: string; back?: string } {
  switch (l.screen) {
    case "save": return {
      title: "Save your answers and finish later",
      body: [
        "We'll email you a link to finish on any device.",
        ...(l.files ? ["Files you've added aren't saved: add them again when you come back."] : []),
        ...(l.booking ? ["A time you've picked isn't held."] : []),
      ],
      go: "Email me a link", back: "Back to the form",
    };
    case "sent": return demo
      ? { title: "Your link would be on its way", body: [`On the live form, a link to finish on any device goes to ${l.email}. This is a demo: nothing is emailed.`], back: "Back to the form" }
      : { title: "Check your email", body: [`We sent a link to ${l.email}. Open it on the device you'll finish on: once opened, it works for an hour.`], back: "Back to the form" };
    case "paying": return { title: "You've started paying", body: ["Finish paying here, and your answers are sent."], back: "Back to the form" };
    case "welcome": return { title: "Welcome back. Your answers are saved.", body: [], go: "Show my saved answers", back: "Start the form instead" };
    case "dead": return { title: "This link no longer works", body: ["It may have expired, or the form was already sent."], go: "Start the form" };
  }
}

/** Save and finish later's screen, in the steps' own space (held at the step's height, as a closed form's message is). */
function LaterScreen({ v, l }: { v: View; l: LaterView }) {
  const H = `h${v.headingLevel}` as "h2";
  const id = `${v.idBase}-save`;
  const w = laterWords(l, !v.action);
  const busy = (l.screen === "save" || l.screen === "welcome") && l.busy;
  const error = l.screen === "save" || l.screen === "welcome" ? l.error : undefined;
  return (
    <div {...part(v, "save")} data-sf-in-form="" data-screen={l.screen} role="group" aria-labelledby={`${id}-title`}>
      <H {...part(v, "save-title")} id={`${id}-title`} tabIndex={-1}>{w.title}</H>
      {w.body.map((t) => <p key={t} {...part(v, "save-body")}>{t}</p>)}
      {l.screen === "save" && (
        <div {...part(v, "field")} data-type="email">
          <label {...part(v, "label")} htmlFor={`${id}-email`}>Your email</label>
          <input
            {...part(v, "save-input")}
            id={`${id}-email`}
            type="email"
            autoComplete="email"
            inputMode="email"
            defaultValue={l.email}
            aria-describedby={`${id}-error`}
            {...(l.error ? { "aria-invalid": true } : {})}
          />
        </div>
      )}
      {(l.screen === "save" || l.screen === "welcome") && <div {...part(v, "error")} id={`${id}-error`}>{error ?? ""}</div>}
      <div {...part(v, "nav")}>
        {w.go && <button {...part(v, "save-button")} type="button" {...(busy ? { "data-state": "loading", "aria-busy": true } : {})}>{w.go}</button>}
        {w.back && <button {...part(v, "save-back")} type="button">{w.back}</button>}
      </div>
    </div>
  );
}

/** Send, with "Sending…" in the same cell so the button is always as wide as the longer word and never changes size. */
function SubmitLabel({ v }: { v: View }) {
  const labels = v.def.presentation.labels;
  const sendLabel = text(v, labels.submit);
  const sendingLabel = labels.submitting ? text(v, labels.submitting) : "";
  if (!sendingLabel) return <>{sendLabel}</>;
  return <span data-sf-labels=""><span {...(v.busy ? { "data-sf-off": "" } : {})}>{sendLabel}</span><span {...(!v.busy ? { "data-sf-off": "" } : {})}>{sendingLabel}</span></span>;
}

/** Our wordmark, the porthole for its o: letters and ring in the text's colour, the sea always our blue. */
const LETTERS = WORDMARK_LETTERS.join("");
function Wordmark() {
  return (
    <svg viewBox={WORDMARK_VIEWBOX} width={wordmarkWidth(10)} height="10" overflow="visible" aria-hidden="true" focusable="false">
      <path d={LETTERS} fill="currentColor" />
      <g transform={WORDMARK_O}><path d={PORTHOLE_SEA} fill={SEA} /><circle cx="12" cy="12" r="9.9" fill="none" stroke="currentColor" strokeWidth="4.3" /></g>
    </svg>
  );
}

/**
 * The Free plan's badge: "Made with" and our wordmark, a pill in the button row on the side away from
 * the buttons (and at the foot of a thank-you), so it adds no height. Each row has its own copy, there
 * from the first HTML, so nothing moves when the script wakes. It's last in the row's code, so the
 * keyboard reaches Next before it; the styles draw it beside Back. On a narrow form it has a line of
 * its own under the buttons.
 */
function Badge({ v }: { v: View }) {
  if (!v.def.presentation.badge) return null;
  return (
    <span data-sf-badge-row="">
      <a {...part(v, "badge")} href="https://seaforms.io/?ref=badge" target="_blank" rel="noopener" aria-label="Made with Seaforms">
        <span data-sf-badge-text="">Made with</span>
        <Wordmark />
      </a>
    </span>
  );
}

function Nav({ v, index }: { v: View; index: number }) {
  const path = pathIndexes(v);
  const s = v.def.steps[index]!;
  const lastOnPath = path[path.length - 1] === index || (!path.includes(index) && index === v.def.steps.length - 1);
  const first = path[0] === index;
  const labels = v.def.presentation.labels;
  const single = v.def.presentation.mode === "single";
  // One page: Send goes under the last step on the visitor's path. The final step always has it too,
  // for visitors without JavaScript (every step shows for them, and only the final step's buttons).
  if (single && !lastOnPath && index !== v.def.steps.length - 1) return null;
  // The booking's picked time is this step's way on: its own buttons step aside, and with nothing
  // else to show (no Back, no Save and finish later) the row takes no room.
  const timeGo = timeGoSteps(v.def).has(index);
  const bare = timeGo && first && v.def.presentation.saveResume !== true && !v.def.presentation.badge;
  return (
    <div {...part(v, "nav")} {...(timeGo ? { "data-sf-time-go": "" } : {})} {...(bare ? { "data-sf-bare": "" } : {})}>
      {!single && <button {...part(v, "button-back")} type="button" {...(first ? { hidden: true } : {})}>{text(v, labels.back)}</button>}
      <SaveLater v={v} />
      <span data-sf-slot="">
        {!single && <button {...part(v, "button-next")} type="button" {...(lastOnPath ? { "data-sf-off": "", tabIndex: -1, "aria-hidden": true } : {})}>{text(v, s.nextLabel) || text(v, labels.next)}</button>}
        <button {...part(v, "button-submit")} type="submit" {...(!lastOnPath && !single ? { "data-sf-off": "", tabIndex: -1, "aria-hidden": true } : {})} {...(v.busy ? { "data-state": "loading", "aria-busy": true } : {})}><SubmitLabel v={v} /></button>
      </span>
      <Badge v={v} />
    </div>
  );
}

/**
 * One screen's buttons in conversational mode: Continue (or Send on the last), a keyboard hint,
 * and Back. Only one of Continue and Send shows, at its own width, as on a step.
 */
function ScreenNav({ v, s, last, first, endOfStep, textarea, timeGo }: { v: View; s: Step; last: boolean; first: boolean; endOfStep: boolean; textarea: boolean; timeGo: boolean }) {
  const labels = v.def.presentation.labels;
  const off = { "data-sf-off": "", tabIndex: -1, "aria-hidden": true } as const;
  return (
    <div {...part(v, "nav")} {...(timeGo ? { "data-sf-time-go": "" } : {})}>
      <span data-sf-slot="">
        <button {...part(v, "button-next")} type="button" {...(last ? off : {})}>{(endOfStep && text(v, s.nextLabel)) || text(v, labels.next)}</button>
        <button {...part(v, "button-submit")} type="submit" {...(!last ? off : {})} {...(v.busy ? { "data-state": "loading", "aria-busy": true } : {})}><SubmitLabel v={v} /></button>
      </span>
      <span {...part(v, "hint")} aria-hidden="true">
        press <kbd>Enter ↵</kbd>
        {/* Text between the keys sits in spans: builders like Webflow can't hold text after an element. */}
        {textarea && <><span> · </span><kbd>Shift</kbd><span> + </span><kbd>Enter</kbd><span> for a new line</span></>}
      </span>
      <SaveLater v={v} />
      <button {...part(v, "button-back")} type="button" {...(first ? { hidden: true } : {})}>{text(v, labels.back)}</button>
      <Badge v={v} />
    </div>
  );
}

/**
 * A step in conversational mode: its blocks as screens, one showing at a time like tabs. The form is
 * as tall as the question showing, and changes height only when the visitor moves on or back.
 */
function Screens({ v, s, index }: { v: View; s: Step; index: number }) {
  const all = screensOf(v.def);
  const path = screenPath(v.def, v.ev);
  const mine = all.filter((x) => x.step === index);
  const lastOfAll = all[all.length - 1];
  return (
    <>
      {s.blocks.map((b) => (b.kind === "field" && b.type === "hidden" ? <HiddenInput key={b.key} v={v} f={b} /> : null))}
      <div {...part(v, "screens")}>
        {mine.map((x) => {
          const at = path.findIndex((p) => p.id === x.id);
          const onPath = at >= 0;
          const q = questionAt(path, x.id);
          return (
            <ScreenSection
              key={x.id}
              v={v}
              s={s}
              x={x}
              active={!v.done && !v.closed && !v.later && index === v.active && x.id === v.screen}
              final={x === lastOfAll}
              last={onPath ? at === path.length - 1 : x === lastOfAll}
              first={onPath && at === 0}
              endOfStep={onPath ? path[at + 1]?.step !== index : x === mine[mine.length - 1]}
              {...(x.question && onPath ? { n: q.n } : {})}
            />
          );
        })}
      </div>
    </>
  );
}

function ScreenSection({ v, s, x, active, final, last, first, endOfStep, n }: { v: View; s: Step; x: Screen; active: boolean; final: boolean; last: boolean; first: boolean; endOfStep: boolean; n?: number }) {
  const b = blockOf(v.def, x);
  if (!b) return null;
  const intro = b.kind === "group" ? undefined : b.intro;
  return (
    <div
      {...part(v, "screen")}
      data-screen={x.id}
      data-kind={x.question ? "question" : "statement"}
      {...(active ? { "data-screen-active": "" } : v.live ? { inert: true } : {})}
      {...(final ? { "data-sf-final": "" } : {})}
      {...(!x.question ? { tabIndex: -1 } : {})}
    >
      {n !== undefined && <p {...part(v, "question-number")} aria-hidden="true">{n}<span data-sf-arrow=""> →</span></p>}
      {intro && <p {...part(v, "intro")}>{text(v, intro)}</p>}
      {b.kind === "field" ? <FieldBlock v={v} f={b} /> : b.kind === "group" ? <GroupBlock v={v} g={b} /> : <ContentBlock v={v} c={b} />}
      <ScreenNav v={v} s={s} last={last} first={first} endOfStep={endOfStep} textarea={b.kind === "field" && b.type === "textarea"} timeGo={b.kind === "field" && timeGoSteps(v.def).get(x.step) === b.key} />
    </div>
  );
}

/**
 * The time picked on an earlier step, as one short line at the top of each step after it
 * ("Thu 3 Dec · 1:00 pm"); pressing it goes back to the times. Only once a time is picked, which
 * happens on that earlier step, so it's there before this step shows and moves nothing.
 */
function BookingRecap({ v, index }: { v: View; index: number }) {
  const f = allFields(v.def).find((x): x is Extract<Field, { type: "booking" }> => x.type === "booking");
  const picked = f ? v.answers[f.key] : undefined;
  if (!f || typeof picked !== "string" || !picked || v.ev.blocks[f.key]?.visible === false) return null;
  const at = stepOfKey(v.def, f.key) >= 0 ? stepOfKey(v.def, f.key) : v.def.steps.findIndex((s) => s.blocks.some((b) => b.kind === "group" && b.blocks.some((x) => x.kind === "field" && x.key === f.key)));
  if (at < 0 || index <= at) return null;
  return (
    <button {...part(v, "booking-recap")} type="button" data-step-to={v.def.steps[at]!.id}>
      <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="8" cy="8" r="6.25" /><path d="M8 4.75V8l2.25 1.5" /></svg>
      <span className="sf-visually-hidden">Change the time: </span>
      <span>{recapLabel(picked, v.def.locale)}</span>
    </button>
  );
}

/**
 * The step that says why a send didn't go through: where the visitor is (on one page, under Send, which
 * is on the last step of their path). The form's last step may not be on their path at all. With
 * nothing to say, the empty line waits on the last step, as in every form already on a page.
 */
function sendErrorAt(v: View): number {
  if (!v.sendError) return v.def.steps.length - 1;
  return v.def.presentation.mode === "single" ? pathIndexes(v).at(-1) ?? v.def.steps.length - 1 : v.active;
}

function StepSection({ v, s, index }: { v: View; s: Step; index: number }) {
  const single = v.def.presentation.mode === "single";
  const convo = v.def.presentation.mode === "conversational";
  const visible = v.ev.steps[index]?.visible ?? true;
  const active = !v.done && !v.closed && !v.later && (single || index === v.active);
  const H = `h${v.headingLevel}` as "h2";
  const final = index === v.def.steps.length - 1;
  const checkErrors = (s.checks ?? []).filter((c) => v.errors[c.id]);
  const leaving = !active && v.leaving === index;
  // Steps out of view are hidden by CSS. Once JavaScript runs they're also inert, so nothing in them
  // can take focus. Never in the HTML: without JavaScript every step shows and must work.
  return (
    <section
      {...part(v, "step")}
      data-step={s.id}
      id={`${v.idBase}-step-${s.id}`}
      {...(s.title ? { "aria-labelledby": `${v.idBase}-step-${s.id}-title` } : { "aria-label": `Step ${index + 1}` })}
      {...(active ? { "data-step-active": "" } : v.live ? { inert: true } : {})}
      {...(leaving ? { "data-step-leaving": "", "aria-hidden": true } : {})}
      {...(final ? { "data-sf-final": "" } : {})}
      {...(!visible || (single && !v.old && !pathIndexes(v).includes(index)) ? { hidden: true, "data-sf-cond": "" } : {})}
    >
      {s.title && <H {...part(v, "step-title")} id={`${v.idBase}-step-${s.id}-title`} tabIndex={-1}>{text(v, s.title)}</H>}
      {s.description && <div {...part(v, "step-description")} dangerouslySetInnerHTML={rich(v, s.description)} />}
      {!single && <BookingRecap v={v} index={index} />}
      {active && index === v.active && v.savedNote && <p {...part(v, "save-note")}>{v.savedNote}</p>}
      {convo ? <Screens v={v} s={s} index={index} /> : (
        <div {...part(v, "blocks")}>
          {s.blocks.map((b) => {
            const k = blockId(b);
            if (b.kind === "field") return <FieldBlock key={k} v={v} f={b} />;
            if (b.kind === "group") return <GroupBlock key={k} v={v} g={b} />;
            return <ContentBlock key={k} v={v} c={b} />;
          })}
        </div>
      )}
      {(s.checks ?? []).length > 0 && (
        <div {...part(v, "check-error")} id={`${v.idBase}-step-${s.id}-checks`}>{checkErrors.map((c) => <p key={c.id}>{v.errors[c.id]}</p>)}</div>
      )}
      {!convo && <Nav v={v} index={index} />}
      {index === sendErrorAt(v) && <div {...part(v, "error")} data-sf-send="" id={`${v.idBase}-send-error`}>{v.sendError ?? ""}</div>}
    </section>
  );
}

/** `#sf-done-<formId>-<endingId>` is where the server sends no-JS visitors (§10.4). A second copy of the form on the page gets its own suffix. */
const endingAnchor = (v: View, ending: string): string => `sf-done-${v.def.id}-${ending}${v.idBase === `sf-${v.def.id}` ? "" : v.idBase.slice(`sf-${v.def.id}`.length)}`;

/** Add the booked time to their own calendar: Google, Apple (an .ics file, which any calendar opens) and Outlook. */
function CalendarLinks({ v, e }: { v: View; e: BookedEvent }) {
  const l = calendarLinks(e);
  return (
    <div {...part(v, "ending-calendar")} role="group" aria-label="Add it to your calendar">
      <a {...part(v, "ending-calendar-link")} data-calendar="google" href={l.google} target="_blank" rel="noopener">Google Calendar</a>
      <a {...part(v, "ending-calendar-link")} data-calendar="apple" href={l.ics} download="booking.ics">Apple</a>
      <a {...part(v, "ending-calendar-link")} data-calendar="outlook" href={l.outlook} target="_blank" rel="noopener">Outlook</a>
    </div>
  );
}

/** "Show their answers" on a thank-you (§4.6): every answer they sent, as a review lists them, and the price where the form has one. */
function SentAnswers({ v }: { v: View }) {
  const groups = answerGroups(v, () => true);
  return (
    <>
      <div {...part(v, "review")}>
        <AnswerList v={v} groups={groups} />
        {!v.live && !groups.length && <p data-sf-review-empty="">Their answers show here.</p>}
      </div>
      {(v.ev.pricing?.lines.length ?? 0) > 0 && <Summary v={v} shared={{}} o={v.def.presentation.summary ?? {}} />}
    </>
  );
}

function EndingSection({ v, e }: { v: View; e: Ending }) {
  const H = `h${v.headingLevel}` as "h2";
  const active = v.done === e.id;
  return (
    <section
      {...part(v, "ending")}
      data-ending={e.id}
      id={endingAnchor(v, e.id)}
      tabIndex={-1}
      aria-labelledby={`${v.idBase}-ending-${e.id}-title`}
      {...(active ? { "data-ending-active": "" } : {})}
    >
      <H {...part(v, "ending-title")} id={`${v.idBase}-ending-${e.id}-title`}>{text(v, e.title)}</H>
      {e.body && <div {...part(v, "ending-body")} dangerouslySetInnerHTML={rich(v, e.body)} />}
      {active && v.booked && <CalendarLinks v={v} e={v.booked} />}
      {/* Only once it's sent: nobody has an answer before. HTML from before held an empty price here, out of sight. */}
      {e.showSummary && (active ? <SentAnswers v={v} /> : v.old && <Summary v={v} shared={{}} o={v.def.presentation.summary ?? {}} />)}
      <Badge v={v} />
    </section>
  );
}

// ── The whole form ───────────────────────────────────────────────────────────

/** Keys of every field the page renders, for `sf_keys` (§10.3): an absent checkbox then reads as false, not unanswered. */
export const renderedKeys = (def: FormDefinition): string[] => allFields(def).map((f) => f.key);

/** The whole form. `formProps` carries the browser runtime's event handlers; the server renders without them. */
export function FormMarkup({ v, formRef, formProps, children }: { v: View; formRef?: Ref<HTMLFormElement>; formProps?: FormHTMLAttributes<HTMLFormElement>; children?: ReactNode }) {
  const def = v.def;
  const aside = def.presentation.summary;
  const steps = (
    <div {...part(v, "steps")} {...(v.hold ? { style: { minHeight: `${v.hold}px` }, "data-sf-held": "" } : {})}>
      {def.steps.map((s, i) => <StepSection key={s.id} v={v} s={s} index={i} />)}
      {def.endings.map((e) => <EndingSection key={e.id} v={v} e={e} />)}
      {v.closed && <div {...part(v, "closed")} data-sf-in-form="" role="status"><p>{v.closed}</p></div>}
      {v.later && !v.closed && !v.done && <LaterScreen v={v} l={v.later} />}
    </div>
  );
  return (
    <form
      {...formProps}
      ref={formRef}
      {...part(v, "form", v.className)}
      id={v.idBase}
      data-form={def.id}
      data-mode={def.presentation.mode}
      data-sf-markup={v.old ? undefined : MARKUP}
      method="post"
      encType="multipart/form-data"
      action={v.action}
      {...(v.done ? { "data-state": "done" } : {})}
    >
      {/* Raw, not as React text: React 18 (Framer's server, among others) escapes ">" in text, and a
          style rule with "&gt;" in it does nothing until the script arrives and redraws it.
          A page drawn by an earlier renderer keeps the rules it was drawn with: React leaves them be. */}
      <style data-sf-style="" suppressHydrationWarning={!!v.old} dangerouslySetInnerHTML={{ __html: STRUCTURE_CSS }} />
      {v.static ? <style data-sf-static="" dangerouslySetInnerHTML={{ __html: noScriptCss(v.idBase, !v.action) }} /> : <noscript><style dangerouslySetInnerHTML={{ __html: noScriptCss(v.idBase, !v.action) }} /></noscript>}
      <input type="hidden" name="sf_rev" value={def.revision} readOnly />
      <input type="hidden" name="sf_hash" value={def.hash ?? ""} readOnly />
      <input type="hidden" name="sf_keys" value={renderedKeys(def).join(",")} readOnly />
      <input type="hidden" name="sf_page" value={v.fills?.sf_page ?? ""} readOnly data-sf-page="" />
      <div data-sf-hp="" aria-hidden="true">
        <label htmlFor={`${v.idBase}-hp`}>Leave this empty</label>
        <input id={`${v.idBase}-hp`} type="text" name="sf_hp" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
      <Progress v={v} />
      {aside ? <div data-sf-body="" data-aside="">{steps}<Summary v={v} shared={{}} o={aside} aside /></div> : steps}
      <div {...part(v, "human-check")} {...(v.check?.open ? { "data-state": "open" } : {})}>{v.check?.frame}</div>
      <div {...part(v, "status")} role="status" aria-live="polite">{v.status}</div>
      {children}
    </form>
  );
}

/** Shown instead of a form whose features this version can't display yet (§4.9): never a broken form. */
export function UpdateNotice({ v }: { v: Pick<View, "classNames" | "className" | "idBase" | "def"> }) {
  const c = [v.classNames.closed, v.className].filter(Boolean).join(" ");
  return (
    <div data-sf="closed" data-form={v.def.id} id={v.idBase} {...(c ? { className: c } : {})}>
      <p>This form needs an update to display. Please try again later.</p>
    </div>
  );
}

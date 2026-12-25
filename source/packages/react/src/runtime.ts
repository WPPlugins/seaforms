/**
 * The browser half of the form (schema §11): small pure helpers the interactive `<Form>` uses.
 * The live form is read with the same parser the server uses for posts made without JavaScript,
 * so a visitor with JavaScript and one without always reach the same answers.
 */
import { messageText, parseNoJs, stepFields, typeAnswers, type Answers, type Evaluation, type Field, type FileRef, type FormDefinition } from "@seaforms/core";

/** Values only the browser knows (§4.5.2, §10.3): each hidden field's value and the page address (`sf_page`). */
export function pageFills(fields: Map<string, Field>): Record<string, string> {
  const out: Record<string, string> = { sf_page: window.location.href.slice(0, 2000) };
  for (const f of fields.values()) if (f.type === "hidden") out[f.key] = hiddenValue(f.source);
  return out;
}

/** The keys that can carry an error on a step: its fields, their "Other" boxes, and its checks. */
export function stepKeys(def: FormDefinition, index: number): string[] {
  const s = def.steps[index];
  if (!s) return [];
  return [...stepFields(s).flatMap((f) => (f.type === "choice" && f.other ? [f.key, `${f.key}__other`] : [f.key])), ...(s.checks ?? []).map((c) => c.id)];
}

/** Keys on a step that have an error right now, in the order they appear. */
export const stepErrors = (def: FormDefinition, ev: Evaluation, index: number): string[] =>
  stepKeys(def, index).filter((k) => ev.errors[k] !== undefined);

/** The message for each key whose error the visitor should see, with the form's `tokens` filled in. */
export function errorTexts(def: FormDefinition, ev: Evaluation, shown: ReadonlySet<string>, fields: Map<string, Field>, tokens: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  const checks = new Map(def.steps.flatMap((s) => (s.checks ?? []).map((c) => [c.id, c] as const)));
  for (const k of shown) {
    const err = ev.errors[k];
    if (!err) continue;
    out[k] = messageText(def, fields.get(k.replace(/__other$/, "")), err, checks.get(k)?.message, tokens);
  }
  return out;
}

/**
 * The visitor's answers, read from the live form exactly as the server reads a post (§10.3).
 * Files the visitor picked count as answers too, so size, type and count are checked before upload.
 */
export function readAnswers(form: HTMLFormElement, def: FormDefinition): Answers {
  const answers = typeAnswers(def, parseNoJs(new FormData(form))) as Answers;
  // Picked files, read from each file input itself.
  for (const input of form.querySelectorAll<HTMLInputElement>("input[type=file][name^='sf[']")) {
    const key = /^sf\[([a-z0-9_]+)\]/.exec(input.name)?.[1];
    const list = [...(input.files ?? [])].filter((f) => f.name || f.size).map((f, i): FileRef => ({ id: `local-${i}`, name: f.name, size: f.size, type: f.type }));
    if (key && list.length) answers[key] = list;
  }
  return answers;
}

/**
 * The answers as they're sent: the effective ones, and what the visitor cleared where the question has
 * a starting answer. Left out, that would be put back (§6.1.1), and charged.
 */
export function answersToSend(ev: Evaluation, answers: Answers, fields: Map<string, Field>): Answers {
  const cleared = [...fields.values()].filter((f) => "default" in f && f.default !== undefined && ev.blocks[f.key]?.visible && !(f.key in ev.effective) && f.key in answers);
  return { ...ev.effective, ...Object.fromEntries(cleared.flatMap((f) => (answers[f.key] === "" || (Array.isArray(answers[f.key]) && !(answers[f.key] as unknown[]).length) ? [[f.key, answers[f.key]]] : []))) as Answers };
}

type QuantityField = Extract<Field, { type: "quantity" }>;
/** The smallest and largest counts allowed: steps go up from the smallest, so the largest may be under `max` (§7.5). */
export function quantityEnds(f: QuantityField): { lo: number; top: number } {
  const lo = f.min ?? 0, step = f.step ?? 1;
  return { lo, top: lo + Math.max(0, Math.floor((f.max - lo) / step)) * step };
}
/** The next count + or − goes to: always one the question takes, from whatever was typed. */
export function nextQuantity(f: QuantityField, n: number, dir: 1 | -1): number {
  const { lo, top } = quantityEnds(f), step = f.step ?? 1, at = (n - lo) / step;
  return Math.min(top, Math.max(lo, lo + (dir > 0 ? Math.floor(at) + 1 : Math.ceil(at) - 1) * step));
}

/** True when the visitor typed or picked something before JavaScript arrived. */
export function formIsDirty(form: HTMLFormElement): boolean {
  for (const el of form.elements) {
    if (el instanceof HTMLInputElement) {
      if (el.type === "hidden" || el.name === "sf_hp") continue;
      if (el.type === "checkbox" || el.type === "radio" ? el.checked !== el.defaultChecked : el.type === "file" ? (el.files?.length ?? 0) > 0 : el.value !== el.defaultValue) return true;
    } else if (el instanceof HTMLTextAreaElement) {
      if (el.value !== el.defaultValue) return true;
    } else if (el instanceof HTMLSelectElement) {
      // Read the starting choice from the HTML itself: a single list with nothing marked starts on its first option.
      const marked = [...el.options].filter((o) => o.hasAttribute("selected"));
      if (el.multiple ? [...el.options].some((o) => o.selected !== o.hasAttribute("selected")) : el.value !== ((marked.at(-1) ?? el.options[0])?.value ?? "")) return true;
    }
  }
  return false;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const controlsOf = (form: HTMLFormElement, key: string): Control[] =>
  [...form.querySelectorAll<Control>(`[name="sf[${key}]"], [name="sf[${key}][]"]`)];

/** Changed since the HTML came: nothing we fill in may replace it. */
function touched(e: Control): boolean {
  if (e instanceof HTMLSelectElement) {
    const marked = [...e.options].filter((o) => o.hasAttribute("selected"));
    return e.multiple ? [...e.options].some((o) => o.selected !== o.hasAttribute("selected")) : e.value !== ((marked.at(-1) ?? e.options[0])?.value ?? "");
  }
  return e instanceof HTMLInputElement && (e.type === "radio" || e.type === "checkbox") ? e.checked !== e.defaultChecked : e.value !== e.defaultValue;
}

/** The answer a control belongs to, from its name: `<key>`, or `<key>__other`. */
export const nameOf = (e: { name?: string | undefined }): string | undefined => /^sf\[([a-z0-9_]+)\]/.exec(e.name ?? "")?.[1];

/**
 * The answers the visitor changed before JavaScript arrived. Only true of the HTML as it came: React
 * writes each answer back as its control's starting value, so from then on the form keeps its own
 * list from what they do (`changed` in form-body.tsx).
 */
export const changedNames = (form: HTMLFormElement): string[] =>
  [...form.querySelectorAll<Control>("[name^='sf[']:not([type=hidden])")].filter(touched).flatMap((e) => nameOf(e) ?? []);

/** Puts one answer into a question's controls, whatever kind they are. */
function setControls(f: Field, els: Control[], value: unknown): void {
  const values = (Array.isArray(value) ? value : [value]).map((v) => String(v));
  for (const e of els) {
    if (e instanceof HTMLSelectElement) for (const o of e.options) o.selected = values.includes(o.value);
    else if (e instanceof HTMLInputElement && e.type === "checkbox" && (f.type === "checkbox" || f.type === "consent")) e.checked = value === true;
    else if (e instanceof HTMLInputElement && (e.type === "radio" || e.type === "checkbox")) e.checked = values.includes(e.value);
    else e.value = value === undefined || value === null ? "" : String(value);
  }
}

/**
 * Fills questions in from the page's link (`prefill: { param }`, schema §4.5): run once as the
 * script starts, before the answers are read. Never over something the visitor already changed,
 * never for consent, files, payment or booking. Returns whether anything was filled.
 */
export function applyPrefill(form: HTMLFormElement, fields: Map<string, Field>, search: string = window.location.search): boolean {
  const q = new URLSearchParams(search);
  let filled = false;
  for (const f of fields.values()) {
    const param = (f as { prefill?: { param: string } }).prefill?.param;
    if (!param || !q.has(param) || ["consent", "file", "payment", "booking", "hidden"].includes(f.type)) continue;
    const raw = q.get(param)!.slice(0, 500);
    const els = controlsOf(form, f.key);
    if (!els.length || els.some(touched)) continue;
    setControls(f, els, f.type === "checkbox" ? /^(1|true|yes|on)$/i.test(raw) : f.type === "choice" && f.multiple ? raw.split(",").map((v) => v.trim()) : raw);
    filled = true;
  }
  return filled;
}

/**
 * A returning visitor's saved answers (schema §11.7), put back into the form. Never over
 * something they've changed since the page loaded (`changed`); files are picked again. Returns
 * whether anything was filled.
 */
export function restoreAnswers(form: HTMLFormElement, fields: Map<string, Field>, answers: Record<string, unknown>, changed: ReadonlySet<string>): boolean {
  let filled = false;
  for (const [key, value] of Object.entries(answers)) {
    const f = fields.get(key.replace(/__other$/, ""));
    if (!f || ["file", "payment", "booking", "hidden"].includes(f.type)) continue;
    const els = controlsOf(form, key);
    if (!els.length || changed.has(key)) continue;
    setControls(f, els, value);
    filled = true;
  }
  return filled;
}

/** Puts a read-only question back to its answer: browsers honour `readonly` on typed boxes only, so a pick is undone here. */
export function keepAnswer(form: HTMLFormElement, f: Field, answer: unknown): void {
  setControls(f, controlsOf(form, f.key), answer === undefined && "default" in f ? f.default : answer);
}

/** Light text means a dark page: the browser's own parts of a control (a date's icon, a list that opens) follow it. */
export function isOnDark(el: Element): boolean {
  const color = getComputedStyle(el).color;
  const [a = 0, b = 0, c = 0] = (color.match(/-?[\d.]+(?:e-?\d+)?/gi) ?? []).map(Number);
  if (/^okl/.test(color)) return a > .7;                       // oklch and oklab start with their lightness
  if (/^l/.test(color)) return a > 65;                         // lab and lch, out of 100
  const of = /^color\(/.test(color) ? 1 : 255;
  return (0.299 * a + 0.587 * b + 0.114 * c) / of > .6;
}

/** A hidden field's value from the page (§4.5.2): a query parameter, the page itself, or a constant. */
export function hiddenValue(source: unknown, loc: Location = window.location, doc: Document = document): string {
  const s = source as { query?: string; const?: string; page?: "url" | "path" | "title" | "referrer" };
  if (typeof s.const === "string") return s.const;
  if (typeof s.query === "string") return new URLSearchParams(loc.search).get(s.query)?.slice(0, 500) ?? "";
  switch (s.page) {
    case "url": return loc.href.slice(0, 2000);
    case "path": return loc.pathname.slice(0, 2000);
    case "title": return doc.title.slice(0, 500);
    case "referrer": return doc.referrer.slice(0, 2000);
    default: return "";
  }
}

/** Where to put the keyboard for an error: the field's own control, or the first option of a group. */
export function controlFor(form: HTMLFormElement, idBase: string, key: string): HTMLElement | null {
  const direct = form.querySelector<HTMLElement>(`#${CSS.escape(`${idBase}-${key}`)}`);
  if (direct) return direct;
  const wrap = form.querySelector(`[data-sf=field][data-key="${CSS.escape(key)}"]`);
  return wrap?.querySelector<HTMLElement>("input:checked:not([type=hidden])") ?? wrap?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea") ?? null;
}

// ── Conversational mode (§4.1.1) ─────────────────────────────────────────────

/** Where the keyboard goes on a new screen: its answer (the picked option of a group), or the statement itself. */
export function screenFocus(el: HTMLElement | null): HTMLElement | null {
  if (!el) return null;
  if (el.dataset.kind === "statement") return el;
  const controls = [...el.querySelectorAll<HTMLElement>("input:not([type=hidden]), select, textarea")]
    .filter((c) => !c.closest("[hidden]") && !(c as HTMLInputElement).disabled);
  const first = controls[0];
  if (first instanceof HTMLInputElement && first.type === "radio") {
    return controls.find((c): c is HTMLInputElement => c instanceof HTMLInputElement && c.name === first.name && c.checked) ?? first;
  }
  return first ?? el.querySelector<HTMLElement>("[data-sf-slot] > :not([data-sf-off])");
}

/** The keyboard is in something that takes typing, where letters and arrows belong to it. */
export function isTyping(t: Element): boolean {
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t as HTMLElement).isContentEditable) return true;
  return t instanceof HTMLInputElement && !["radio", "checkbox", "button", "submit", "file", "range", "color"].includes(t.type);
}

/** ↑ goes back from a one-line box, a tick box, a button or a statement; never from a date, a list or a group of options, where the arrows already do something. */
export function upGoesBack(t: Element, screen: HTMLElement): boolean {
  if (t === screen || t instanceof HTMLButtonElement) return true;
  return t instanceof HTMLInputElement && ["text", "email", "tel", "url", "search", "number", "checkbox"].includes(t.type);
}

/** Shift+Tab from here would leave the question backwards: nothing before it on the screen takes the keyboard. */
export function isFirstStop(t: Element, screen: HTMLElement): boolean {
  if (t === screen) return true;
  const stops = [...screen.querySelectorAll<HTMLElement>("input:not([type=hidden]), select, textarea, button, a[href], [tabindex]")]
    .filter((x) => x.tabIndex >= 0 && !(x as HTMLInputElement).disabled && (x.checkVisibility?.() ?? true));
  const at = stops.indexOf(t as HTMLElement);
  if (at < 0) return false;
  // A group of options is one stop: its other options don't count.
  return stops.slice(0, at).every((x) => x instanceof HTMLInputElement && x.type === "radio" && x.name === (t as HTMLInputElement).name);
}

export const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A quiet fade, the only motion the form uses (never a slide). Skipped when the visitor asks for less motion. */
export function fadeIn(el: Element | null, ms = 180): void {
  if (!el || typeof (el as HTMLElement).animate !== "function" || prefersReducedMotion()) return;
  (el as HTMLElement).animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: "ease-out" });
}

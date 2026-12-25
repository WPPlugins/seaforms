/**
 * The builder's small parts, styled by builder.css through the host's skin: rows with a label on
 * the left (how Webflow's and Framer's own panels lay out properties), text that saves as you type,
 * toggles, segmented choices and menus.
 */
import { logos } from "@seaforms/brand/logos";
import { useBuilderRoot } from "./aui/portal.tsx";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";

export function Row({ label, children, hint, stack }: { label: string; children: ReactNode; hint?: ReactNode; stack?: boolean }) {
  const id = useId();
  return (
    <div className={`sfb-row${stack ? " sfb-row-stack" : ""}`}>
      <label className="sfb-row-label" htmlFor={id}>{label}</label>
      <div className="sfb-row-control" id={`${id}-wrap`}>
        <LabelFor id={id}>{children}</LabelFor>
        {hint && <p className="sfb-hint">{hint}</p>}
      </div>
    </div>
  );
}

/**
 * A page of settings (Settings, Integrations) is groups of these: what it is and what it does on
 * the left, its control on the right, so each one reads as a sentence and a choice. `wide` puts a
 * big control (a message box) under the words instead. A narrow panel stacks them.
 */
export function Setting({ title, description, children, wide, tag, logo }: { title: string; description?: ReactNode; children: ReactNode; wide?: boolean; /** Beside the title: a plan tag. */ tag?: ReactNode; /** A row naming a connected app: that provider's mark. */ logo?: string }) {
  const id = useId();
  const mark = logo ? logos[logo] : undefined;
  return (
    <div className="sfb-setting" data-wide={wide || undefined} data-logo={mark ? logo : undefined}>
      {mark && <span aria-hidden="true" className="sfb-setting-logo" dangerouslySetInnerHTML={{ __html: mark }} />}
      <div className="sfb-setting-text">
        {tag ? <span className="sfb-setting-head"><label className="sfb-setting-title" htmlFor={id}>{title}</label>{tag}</span> : <label className="sfb-setting-title" htmlFor={id}>{title}</label>}
        {description && <p className="sfb-setting-desc">{description}</p>}
      </div>
      <div className="sfb-setting-control"><LabelFor id={id}>{children}</LabelFor></div>
    </div>
  );
}

/** A setting that's drawn both on a page of settings and in the inspector: a Setting there, a Row here. `wide` puts its control under its words in both. */
export function Line({ inspector, title, description, wide, tag, children }: { inspector?: boolean; title: string; description?: ReactNode; wide?: boolean; tag?: ReactNode; children: ReactNode }) {
  return inspector ? <Row label={title} hint={description} stack={wide}>{children}</Row> : <Setting title={title} description={description} wide={wide} tag={tag}>{children}</Setting>;
}

/** A card of settings with a heading, and a line under it when the heading needs one. With `folded`, its heading opens it: for what few forms need. */
export function Group({ title, description, children, aside, folded }: { title: string; description?: ReactNode; children: ReactNode; aside?: ReactNode; folded?: boolean }) {
  const [open, setOpen] = useState(false);
  if (folded) {
    return (
      <section className="sfb-group sfb-section" data-open={open || undefined}>
        <header className="sfb-group-head sfb-group-fold">
          <div><h3><button type="button" className="sfb-group-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><span className="sfb-caret" aria-hidden="true" />{title}</button></h3>{description && <p>{description}</p>}</div>
          {aside}
        </header>
        {open && children}
      </section>
    );
  }
  return (
    <section className="sfb-group">
      <header className="sfb-group-head">
        <div><h3>{title}</h3>{description && <p>{description}</p>}</div>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** Gives the first control inside a row the row label's id, so clicking the label focuses it. */
function LabelFor({ id, children }: { id: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    // A form control, or a switch (clicking the title flips it). Never a button with words of its own,
    // like an option of a segmented control or a "+ Add" link: a label would replace its name.
    const el = ref.current?.querySelector<HTMLElement>("input, textarea, select, [contenteditable=true], button[role=switch]");
    if (el && !el.id) el.id = id;
  });
  return <span ref={ref} className="sfb-contents">{children}</span>;
}

/**
 * A text box that edits as you type, but keeps your caret: the value from outside only replaces
 * what's typed when it changes for another reason (an undo, another question selected). What the
 * owner can't take yet (half an address) stays in the box to be finished.
 */
export function Text({ value, onChange, placeholder, multiline, rows, mono, invalid, onBlur, ariaLabel, autoFocus, maxLength, inputRef }: {
  value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean; rows?: number; mono?: boolean; invalid?: boolean; onBlur?: () => void; ariaLabel?: string; autoFocus?: boolean; maxLength?: number;
  /** For putting text in at the cursor (an answer in a thank-you). */
  inputRef?: { current: HTMLInputElement | HTMLTextAreaElement | null };
}) {
  const [draft, setDraft] = useState(value);
  const last = useRef(value);
  if (value !== last.current) { last.current = value; if (value !== draft) setDraft(value); }
  const props = {
    className: `sfb-input${mono ? " sfb-mono" : ""}`,
    value: draft,
    placeholder,
    "aria-invalid": invalid || undefined,
    "aria-label": ariaLabel,
    autoFocus,
    maxLength,
    onBlur,
    onChange: (e: { target: { value: string } }) => { setDraft(e.target.value); onChange(e.target.value); },
  };
  const ref = inputRef as React.Ref<HTMLTextAreaElement> & React.Ref<HTMLInputElement> | undefined;
  return multiline ? <textarea {...props} ref={ref} rows={rows ?? 3} /> : <input type="text" {...props} ref={ref} />;
}

const numberIn = (text: string) => (text.trim() === "" ? undefined : Number(text));

/** A number box; empty means "not set". */
export function NumberInput({ value, onChange, min, max, step, placeholder, ariaLabel, invalid, autoFocus, onFocus, onBlur }: { value: number | undefined; onChange: (v: number | undefined) => void; min?: number; max?: number; step?: number; placeholder?: string; ariaLabel?: string; autoFocus?: boolean; onFocus?: () => void; onBlur?: () => void; invalid?: boolean }) {
  const [draft, setDraft] = useState(value === undefined ? "" : String(value));
  const last = useRef(value);
  if (value !== last.current) { last.current = value; if (value !== numberIn(draft)) setDraft(value === undefined ? "" : String(value)); }
  return (
    <input className="sfb-input sfb-number" type="number" inputMode="decimal" value={draft} min={min} max={max} step={step ?? "any"} placeholder={placeholder} aria-label={ariaLabel} aria-invalid={invalid || undefined} autoFocus={autoFocus} onFocus={onFocus} onBlur={onBlur}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = numberIn(e.target.value);
        if (n === undefined || Number.isFinite(n)) onChange(n);
      }} />
  );
}

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="sfb-toggle" disabled={disabled} onClick={() => onChange(!on)} />;
}

/**
 * One of a few, side by side. Pressing the one that's already on does nothing. It's one stop for
 * Tab, and the arrow keys walk along it; Space or Enter picks, so passing over one changes nothing.
 */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; title?: string; tag?: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  const on = Math.max(0, options.findIndex((o) => o.value === value));
  const walk = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")], at = all.indexOf(e.target as HTMLElement);
    if (!by || at < 0) return;
    e.preventDefault();
    all[(at + by + all.length) % all.length]!.focus();
  };
  return (
    <div className="sfb-seg" role="radiogroup" aria-label={label} onKeyDown={walk}>
      {options.map((o, i) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} tabIndex={i === on ? 0 : -1} data-tip={o.title} onClick={() => { if (o.value !== value) onChange(o.value); }}>{o.label}{o.tag}</button>
      ))}
    </div>
  );
}

/** Some of a list, by ticking them, kept in the list's own order; one that's picked but isn't in the list stays. `least`: why the last one can't be unticked, where there has to be one. */
export function TickList({ label, items, value, onChange, least }: { label: string; items: readonly { id: string; label: string }[]; value: readonly string[]; onChange: (ids: string[]) => void; least?: string }) {
  const [said, setSaid] = useState(false);
  return (
    <>
      <div className="sfb-checks" role="group" aria-label={label}>
        {items.map((x) => (
          <label key={x.id}>
            <input type="checkbox" checked={value.includes(x.id)} onChange={(e) => {
              const next = [...items.map((i) => i.id).filter((id) => (id === x.id ? e.target.checked : value.includes(id))), ...value.filter((id) => !items.some((i) => i.id === id))];
              setSaid(!next.length && !!least);
              if (next.length || !least) onChange(next);
            }} />
            {x.label}
          </label>
        ))}
      </div>
      {said && <p className="sfb-hint" role="status">{least}</p>}
    </>
  );
}

export function Select<T extends string>({ value, options, onChange, label, placeholder }: { value: T | ""; options: { value: T; label: string; group?: string; disabled?: boolean }[]; onChange: (v: T) => void; label?: string; placeholder?: string }) {
  const groups = [...new Set(options.map((o) => o.group ?? ""))];
  const render = (list: typeof options) => list.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>);
  return (
    <span className="sfb-select-wrap">
      <select className="sfb-input sfb-select" value={value} aria-label={label} onChange={(e) => onChange(e.target.value as T)}>
        {placeholder !== undefined && <option value="" disabled>{placeholder}</option>}
        {groups.length > 1 ? groups.map((g) => <optgroup key={g} label={g}>{render(options.filter((o) => (o.group ?? "") === g))}</optgroup>) : render(options)}
      </select>
      <svg className="sfb-select-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.5 8 10l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </span>
  );
}

export function Section({ title, children, aside, open: initial = true }: { title: string; children: ReactNode; aside?: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <section className="sfb-section" data-open={open || undefined}>
      <header className="sfb-section-head">
        <button type="button" className="sfb-section-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="sfb-caret" aria-hidden="true" />{title}
        </button>
        {aside}
      </header>
      {open && <div className="sfb-section-body">{children}</div>}
    </section>
  );
}

/** Copies text, true when it did. A framed panel may not be allowed the clipboard API: a selected field still copies. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const el = document.createElement("textarea");
    el.value = text;
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.append(el);
    el.select();
    const ok = document.execCommand("copy");
    el.remove();
    return ok;
  }
}

export function IconButton({ label, onClick, children, disabled, tone }: { label: string; onClick: () => void; children: ReactNode; disabled?: boolean; tone?: "danger" }) {
  return <button type="button" className={`sfb-icon${tone ? ` sfb-${tone}` : ""}`} aria-label={label} data-tip={label} onClick={onClick} disabled={disabled}>{children}</button>;
}

/**
 * One tooltip for everything in the builder with a data-tip: shown after a short pause on hover or
 * keyboard focus (at once when moving from one to the next), above unless there's no room, kept on
 * screen, gone on a click, a scroll or Escape. Never on touch, where a press is the action.
 */
export function Tips() {
  const anchor = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ text: string; x: number; y: number; below: boolean } | null>(null);
  useEffect(() => {
    const root = anchor.current?.closest(".sfb");
    if (!root) return;
    let timer = 0;
    let current: HTMLElement | null = null;
    let warmUntil = 0;
    const hide = () => {
      clearTimeout(timer);
      if (current) warmUntil = Date.now() + 300;
      current = null;
      setTip(null);
    };
    const show = (el: HTMLElement) => {
      if (el === current) return;
      current = el;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const text = el.dataset.tip;
        if (current !== el || !el.isConnected || !text) return;
        const r = el.getBoundingClientRect();
        const below = r.top < 40;
        setTip({ text, x: r.left + r.width / 2, y: below ? r.bottom + 6 : r.top - 6, below });
      }, Date.now() < warmUntil ? 0 : 400);
    };
    const target = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null);
    const over = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const el = target(e);
      if (el && root.contains(el)) show(el);
      else if (current) hide();
    };
    const focus = (e: FocusEvent) => { const el = target(e); if (el && el.matches(":focus-visible")) show(el); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") hide(); };
    root.addEventListener("pointerover", over as EventListener);
    root.addEventListener("pointerleave", hide);
    root.addEventListener("pointerdown", hide);
    root.addEventListener("focusin", focus as EventListener);
    root.addEventListener("focusout", hide);
    root.addEventListener("keydown", key as EventListener);
    window.addEventListener("scroll", hide, true);
    return () => {
      clearTimeout(timer);
      root.removeEventListener("pointerover", over as EventListener);
      root.removeEventListener("pointerleave", hide);
      root.removeEventListener("pointerdown", hide);
      root.removeEventListener("focusin", focus as EventListener);
      root.removeEventListener("focusout", hide);
      root.removeEventListener("keydown", key as EventListener);
      window.removeEventListener("scroll", hide, true);
    };
  }, []);
  // Centred on what it describes, but never past the window's edges.
  useLayoutEffect(() => {
    const el = bubble.current;
    if (!el || !tip) return;
    const w = el.offsetWidth;
    const left = Math.max(8, Math.min(tip.x - w / 2, window.innerWidth - w - 8));
    el.style.left = `${left}px`;
    el.style.setProperty("--sfb-tip-arrow", `${Math.max(10, Math.min(tip.x - left, w - 10))}px`);
  }, [tip]);
  return (
    <span ref={anchor} hidden={!tip}>
      {tip && <div ref={bubble} role="tooltip" className="sfb-tip" data-below={tip.below || undefined} style={{ top: tip.y, left: tip.x }}>{tip.text}</div>}
    </span>
  );
}

export function Button({ children, onClick, kind = "secondary", disabled, busy, type = "button", title }: { children: ReactNode; onClick?: () => void; kind?: "primary" | "secondary" | "quiet" | "danger"; disabled?: boolean; busy?: boolean; type?: "button" | "submit"; title?: string }) {
  return <button type={type} data-tip={title} className={`sfb-button sfb-${kind}`} onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined}>{children}</button>;
}

/** A menu that opens under its button and closes on a pick, a click outside, or Escape. */
export function Menu({ label, button, children, align = "start" }: { label: string; button: ReactNode; children: (close: () => void) => ReactNode; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const keys = useBuilderRoot();
  // Placed against the window, not its pane, so a narrow pane never cuts it off; flips up near the bottom.
  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    const b = ref.current!.getBoundingClientRect();
    const m = menu.current!.getBoundingClientRect();
    const left = Math.max(8, Math.min(align === "end" ? b.right - m.width : b.left, innerWidth - m.width - 8));
    const below = b.bottom + 4;
    setPos({ top: below + m.height > innerHeight - 8 ? Math.max(8, b.top - m.height - 4) : below, left });
  }, [open, align]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    keys?.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); keys?.removeEventListener("keydown", key); };
  }, [open, keys]);
  return (
    <div className="sfb-menu-wrap" ref={ref}>
      <button type="button" className="sfb-menu-button" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div ref={menu} className="sfb-menu" role="menu" style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden", top: 0, left: 0 }}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

export function MenuItem({ onClick, children, glyph, hint, current }: { onClick: () => void; children: ReactNode; glyph?: ReactNode; hint?: string; current?: boolean }) {
  return (
    <button type="button" role="menuitem" className="sfb-menu-item" aria-current={current || undefined} onClick={onClick}>
      {glyph !== undefined && <span className="sfb-glyph" aria-hidden="true">{glyph}</span>}
      <span className="sfb-menu-text">{children}</span>
      {hint && <span className="sfb-menu-hint">{hint}</span>}
    </button>
  );
}

export const Glyph = ({ children }: { children: ReactNode }) => <span className="sfb-glyph" aria-hidden="true">{children}</span>;

/** Arrow icons drawn as text, so they take the skin's colours. */
export const Up = () => <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 10 8 6.5l3.5 3.5" /></svg>;
export const Down = () => <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 6 8 9.5 11.5 6" /></svg>;

/** Line icons in the builders' own manner: 16px, 1.5 stroke, the text colour. */
const icon = (d: string) => () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
export const TrashIcon = icon("M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M6.8 7v4M9.2 7v4");
export const CopyIcon = icon("M5.5 5.5V3h7.5v7.5h-2.5M3 5.5h7.5V13H3z");
/** Things held together: corners around two lines. */
export const GroupIcon = icon("M5.5 3H3v2.5M10.5 3H13v2.5M5.5 13H3v-2.5M10.5 13H13v-2.5M6 6.5h4M6 9.5h4");
export const UndoIcon = icon("M5.5 3.5 3 6l2.5 2.5M3 6h6.5a3.5 3.5 0 0 1 0 7H7");
export const RedoIcon = icon("M10.5 3.5 13 6l-2.5 2.5M13 6H6.5a3.5 3.5 0 0 0 0 7H9");
export const BackIcon = icon("M9.5 3.5 5 8l4.5 4.5");
export const LockIcon = icon("M4.5 7.5h7v5.5h-7zM6 7.5V5.5a2 2 0 0 1 4 0v2");
export const CheckIcon = icon("M3.5 8.5 6.5 11.5 12.5 4.5");
export const ChevronIcon = icon("M6.5 3.5 11 8l-4.5 4.5");
/** A form: a page with two answer boxes and a button. */
export const FormIcon = icon("M3.5 2.5h9v11h-9zM5.5 5h5M5.5 7.5h5M5.5 10.5h2.5");
export const PlusIcon = icon("M8 3.5v9M3.5 8h9");
export const AlertIcon = icon("M8 2.5 14 13H2zM8 6.5v3M8 11.2v.1");
export const RefreshIcon = icon("M13 8a5 5 0 1 1-1.5-3.6M13 3v2.6h-2.6");
/** Ask AI's mark (its header button and tab). */
export const SparkIcon = icon("M8 2.5v2.2M8 11.3v2.2M2.5 8h2.2M11.3 8h2.2M4.2 4.2l1.5 1.5M10.3 10.3l1.5 1.5M4.2 11.8l1.5-1.5M10.3 5.7l1.5-1.5");
export const InfoIcon = icon("M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 7.3v3.7M8 5v.1");

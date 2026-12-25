import { X } from "lucide-react";
import { useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";

const words = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] ?? "");

/** One of them, with an × to take it out. */
export function Chip({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <span className="sfb-tag sf:inline-flex sf:min-w-0 sf:max-w-full sf:items-center sf:gap-0.5 sf:rounded-sm sf:bg-foreground/10 sf:ps-1.5 sf:pe-0.5 sf:text-foreground">
      <span className="sf:truncate">{name}</span>
      <button type="button" aria-label={`Remove ${name}`} title={`Remove ${name}`} onClick={onRemove}
        className="sf:grid sf:size-4 sf:shrink-0 sf:place-items-center sf:rounded-sm sf:text-muted-foreground sf:hover:bg-foreground/15 sf:hover:text-foreground">
        <X aria-hidden="true" className="sf:size-3" strokeWidth={2.25} />
      </button>
    </span>
  );
}

/**
 * A list of short values typed into one box, each a chip with an × once it's in: Enter, a separator
 * (comma, and space where values have none) or pasting several puts them in; Backspace in the empty
 * box takes the last one out. Each is cleaned (`clean`) and checked (`problem`): one that isn't
 * right stays in the box with a line saying why, and one already there is left as it is. What's
 * typed but not put in yet goes in when the box loses focus. Enter and Backspace are typing in a
 * text box, not shortcuts, so this works where shortcuts aren't allowed (Webflow).
 */
export function ListInput({ values, onChange, label, placeholder, split = /[\s,;]+/, clean = (s) => s.trim(), problem, maxLength }: {
  values: readonly string[];
  onChange: (values: string[]) => void;
  /** Names the box, and each chip's button ("Remove example.com"). */
  label: string;
  placeholder?: string;
  /** What separates values in typing and pasting. Never global (`g`): it's tested one key at a time. */
  split?: RegExp;
  /** A value as it's kept (lower case, a link reduced to its domain); "" drops it. */
  clean?: (raw: string) => string;
  /** Why a cleaned value can't go in, or nothing when it can. */
  problem?: (value: string) => string | undefined;
  maxLength?: number;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [said, setSaid] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const errorId = useId();

  /** Puts in what's in `text`; returns what stays in the box (the ones that aren't right). */
  const add = (text: string): string => {
    const next = [...values];
    const added: string[] = [];
    const bad: string[] = [];
    let why = "";
    let again = "";
    for (const value of text.split(split).map(clean).filter(Boolean)) {
      const wrong = problem?.(value);
      if (wrong) { bad.push(value); why ||= wrong; continue; }
      if (next.includes(value)) { again = value; continue; }
      next.push(value);
      added.push(value);
    }
    if (added.length) onChange(next);
    setError(why);
    setSaid(added.length ? `Added ${words(added)}.` : again ? `${again} is already in.` : why);
    return bad.join(", ");
  };

  const remove = (i: number) => {
    const gone = values[i]!;
    onChange(values.filter((_, j) => j !== i));
    setSaid(`Removed ${gone}.`);
    box.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" || (e.key.length === 1 && split.test(e.key))) {
      // Enter never sends a form around it; a separator goes nowhere on its own.
      e.preventDefault();
      if (draft.trim()) setDraft(add(draft));
    } else if (e.key === "Backspace" && draft === "" && values.length) {
      e.preventDefault();
      remove(values.length - 1);
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (!split.test(text.trim())) return;
    e.preventDefault();
    const el = e.currentTarget;
    setDraft(add(draft.slice(0, el.selectionStart ?? draft.length) + text + draft.slice(el.selectionEnd ?? draft.length)));
  };

  // A separator that came in without a key press of its own (a phone's keyboard, autofill): what's before it goes in.
  const onType = (text: string) => {
    setError("");
    const parts = text.split(split);
    const rest = parts.pop() ?? "";
    if (!parts.join("").trim()) return setDraft(text.replace(/^\s+/, ""));
    const left = add(parts.join(","));
    setDraft(left ? `${left}, ${rest}` : rest);
  };

  return (
    <div className="sfb-ui sfb-values">
      {/* Clicking anywhere in the box but a chip's button types in it, as in a text box. */}
      <div className="sfb-input sfb-tags" data-invalid={error ? true : undefined} onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); box.current?.focus(); } }}>
        {values.map((v, i) => (
          <Chip key={v} name={v} onRemove={() => remove(i)} />
        ))}
        <input ref={box} type="text" value={draft} aria-label={label} placeholder={values.length ? undefined : placeholder} maxLength={maxLength}
          aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
          autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="done"
          onChange={(e) => onType(e.target.value)} onKeyDown={onKeyDown} onPaste={onPaste}
          onBlur={() => { if (draft.trim()) setDraft(add(draft)); }} />
      </div>
      {error && <p id={errorId} className="sfb-values-error">{error}</p>}
      <span role="status" className="sf:sr-only">{said}</span>
    </div>
  );
}

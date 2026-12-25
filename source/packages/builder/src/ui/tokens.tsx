// Answers inside text ({name}, {total}) as people read them: a small tag with the question's
// name, never the code (schema §8). And the list of answers that can go in a thank-you.
import { allFields, depositOf, hasPrice, type FormDefinition } from "@seaforms/core";
import { Fragment, useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";

const TOKEN = /\{\{|\}\}|\{([a-z][a-z0-9_]*)(?:\|([^{}]*))?\}/g;
const PRICING: Record<string, string> = { subtotal: "Subtotal", total: "Total", deposit: "Deposit", balance: "Balance", tax: "Tax" };
const humane = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const short = (label: string) => { const l = label.replace(/[?:.]\s*$/, "").trim(); return l.length > 24 ? `${l.slice(0, 23).trimEnd()}…` : l; };

/** What a token is called in the builder: the question's label, a variable's label, or the price line. */
export function tokenName(def: FormDefinition, key: string): string {
  const f = allFields(def).find((x) => x.key === key);
  if (f) return short(f.label || humane(key));
  const v = def.variables?.find((x) => x.name === key);
  if (v) return short(v.label || humane(key));
  return PRICING[key] ?? humane(key);
}

/** Text with each token drawn as a tag; the fallback ("or there") is in its tooltip. */
export function Tokened({ def, text }: { def: FormDefinition; text: string }): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    out.push(text.slice(last, m.index));
    if (m[0] === "{{") out.push("{");
    else if (m[0] === "}}") out.push("}");
    else {
      const name = tokenName(def, m[1]!);
      out.push(<span key={m.index} className="sfb-token" data-tip={m[2] !== undefined ? `${name}, or “${m[2]}” if it’s empty` : `Their answer to ${name}`}>{name}</span>);
    }
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out.map((p, i) => <Fragment key={i}>{p}</Fragment>)}</>;
}

/** What can go into a thank-you: every question's answer, then the prices if the form has them. */
export function insertable(def: FormDefinition): { key: string; name: string }[] {
  const out: { key: string; name: string }[] = [];
  for (const f of allFields(def)) if (f.type !== "payment" && f.type !== "hidden") out.push({ key: f.key, name: tokenName(def, f.key) });
  for (const v of def.variables ?? []) out.push({ key: v.name, name: tokenName(def, v.name) });
  if (hasPrice(def)) for (const k of ["subtotal", "total"] as const) out.push({ key: k, name: PRICING[k]! });
  if (depositOf(def)) out.push({ key: "deposit", name: "Deposit" }, { key: "balance", name: "Balance" });
  return out;
}

/**
 * A text box that shows answers as tags, never as code: "Thanks, [Name]." where the text is
 * "Thanks, {name}.". Typing edits the words; a tag goes as one piece (Backspace removes it); answers
 * go in from "+ Insert an answer" at the caret. The value is the plain schema text, with { and }
 * typed as words escaped as {{ and }}.
 */
export interface TokenFieldHandle { insert: (key: string) => void }
export function TokenField({ def, value, onChange, multiline, rows = 4, invalid, ariaLabel, placeholder, handle }: {
  def: FormDefinition; value: string; onChange: (v: string) => void; multiline?: boolean; rows?: number; invalid?: boolean; ariaLabel?: string; placeholder?: string; handle?: Ref<TokenFieldHandle>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null);
  const caret = useRef<Range | null>(null);

  const chip = (raw: string, key: string, fallback?: string) => {
    const el = document.createElement("span");
    el.className = "sfb-token";
    el.contentEditable = "false";
    el.dataset.token = raw;
    const name = tokenName(def, key);
    el.dataset.tip = fallback !== undefined ? `${name}, or “${fallback}” if it’s empty` : `Their answer to ${name}`;
    el.textContent = name;
    return el;
  };
  const draw = (text: string) => {
    const nodes: Node[] = [];
    let last = 0;
    for (const m of text.matchAll(TOKEN)) {
      if (m.index > last) nodes.push(document.createTextNode(text.slice(last, m.index)));
      if (m[0] === "{{") nodes.push(document.createTextNode("{"));
      else if (m[0] === "}}") nodes.push(document.createTextNode("}"));
      else nodes.push(chip(m[0], m[1]!, m[2]));
      last = m.index + m[0].length;
    }
    if (last < text.length) nodes.push(document.createTextNode(text.slice(last)));
    return nodes;
  };
  const read = (el: Node): string => {
    let out = "";
    el.childNodes.forEach((n, i) => {
      if (n.nodeType === Node.TEXT_NODE) out += (n.textContent ?? "").replace(/\{/g, "{{").replace(/\}/g, "}}");
      else if (n instanceof HTMLElement) {
        if (n.dataset.token) out += n.dataset.token;
        else if (n.tagName === "BR") out += i === el.childNodes.length - 1 ? "" : "\n";
        else out += (out && !out.endsWith("\n") && /^(DIV|P)$/.test(n.tagName) ? "\n" : "") + read(n);
      }
    });
    return out;
  };
  const emit = () => {
    const el = box.current;
    if (!el) return;
    const v = read(el).replace(/\u00a0/g, " ");
    shown.current = v;
    onChange(v);
  };

  // Draw the value when it changes from outside (an undo, another question); never while typing.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || shown.current === value) return;
    el.replaceChildren(...draw(value));
    shown.current = value;
  });

  useImperativeHandle(handle, () => ({
    insert: (key: string) => {
      const el = box.current;
      if (!el) return;
      el.focus();
      const sel = getSelection();
      let range = caret.current && el.contains(caret.current.startContainer) ? caret.current : null;
      if (!range) { range = document.createRange(); range.selectNodeContents(el); range.collapse(false); }
      const before = range.startContainer.nodeType === Node.TEXT_NODE ? (range.startContainer.textContent ?? "").slice(0, range.startOffset) : "";
      const node = chip(`{${key}}`, key);
      const frag = document.createDocumentFragment();
      if (before && !/\s$/.test(before)) frag.append(document.createTextNode(" "));
      frag.append(node, document.createTextNode("\u00a0"));
      range.deleteContents();
      const tail = frag.lastChild!;
      range.insertNode(frag);
      const after = document.createRange();
      after.setStart(tail, 1);
      after.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(after);
      emit();
    },
  }));

  const remember = () => {
    const sel = getSelection();
    if (sel?.rangeCount && box.current?.contains(sel.anchorNode)) caret.current = sel.getRangeAt(0).cloneRange();
  };

  return (
    <div
      ref={box}
      className="sfb-input sfb-tokenfield"
      data-multiline={multiline || undefined}
      style={multiline ? { minHeight: `calc(${rows} * 1.45em + 12px)` } : undefined}
      role="textbox"
      aria-multiline={multiline || undefined}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      data-placeholder={placeholder}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      onInput={emit}
      onKeyUp={remember}
      onMouseUp={remember}
      onBlur={remember}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (multiline) document.execCommand("insertLineBreak");
        }
      }}
      onPaste={(e) => {
        e.preventDefault();
        const text = e.clipboardData.getData("text/plain");
        document.execCommand("insertText", false, multiline ? text : text.replace(/\s*\n\s*/g, " "));
      }}
    />
  );
}

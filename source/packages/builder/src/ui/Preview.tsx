/**
 * The live preview: our real form markup (what the page carries before the script runs), with the
 * site's matched look, inside a shadow root so neither the builder's styles nor the form's leak.
 * Clicking a question or a step title selects it; the selection is outlined. Questions that only
 * show on some paths are shown too, marked, so everything can be edited.
 */
import { Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { FormDefinition } from "@seaforms/core";
import { FormPreview } from "@seaforms/react";
import theme from "@seaforms/react/theme.css?raw";
import { locate } from "../model.ts";
import type { Look } from "./host.ts";
import type { Selection } from "./useEditor.ts";

const PREVIEW_CSS = `
:host { display: block; }
.page { padding: 28px 28px 32px; border-radius: 3px; }
/* The form is for looking at here: clicks pick what to edit, nothing types or toggles. */
[data-sf=form] * { pointer-events: none; }
[data-sf-block], [data-sf=step-title], [data-sf=ending] { pointer-events: auto; cursor: pointer; }
[data-sf-block] [data-sf-block] { pointer-events: auto; }
[data-sf-block], [data-sf=step-title] { border-radius: 0.25rem; outline: 0.125rem solid transparent; outline-offset: 0.25rem; transition: outline-color .12s ease; }
/* The builder's own blue (the skin's accent, inherited through the shadow root). */
[data-sf-block]:hover, [data-sf=step-title]:hover { outline-color: color-mix(in srgb, var(--sfb-accent, #146ef5) 45%, transparent); }
[data-sfb-sel] { outline-color: var(--sfb-accent, #146ef5) !important; }
[data-sfb-cond] { opacity: .62; }
/* Boxes made to sit over a photo vanish on a flat colour: outlined here so they can be seen and picked. */
.page[data-faint] [data-sf=form] :is(input:not([type=radio]):not([type=checkbox]), select, textarea) { outline: 1px dashed color-mix(in srgb, currentColor 30%, transparent); outline-offset: -1px; }
[data-sfb-cond]::before { content: "Shows on some paths"; display: block; margin-bottom: 4px; font: 500 10.5px/1.4 system-ui, sans-serif; letter-spacing: .02em; color: var(--sfb-accent, #146ef5); }
`;

class Guard extends Component<{ children: ReactNode; reset: unknown }, { error: string | null }> {
  override state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) { return { error: e instanceof Error ? e.message : String(e) }; }
  override componentDidUpdate(prev: { reset: unknown }) { if (prev.reset !== this.props.reset && this.state.error) this.setState({ error: null }); }
  override render() {
    return this.state.error ? <div className="preview-error" style={{ padding: 16, font: "13px system-ui", color: "#888" }}>The preview will be back once the problem marked in red is fixed.</div> : this.props.children;
  }
}

export function stepOf(def: FormDefinition, s: Selection): number {
  if (!s) return 0;
  if (s.kind === "step") return Math.max(0, def.steps.findIndex((x) => x.id === s.id));
  if (s.kind === "block") return locate(def, s.id)?.stepIndex ?? 0;
  return def.steps.length - 1;
}

export function Preview({ def, look, selection, onSelect, device, step, onFaint }: {
  def: FormDefinition; look: Look | null; selection: Selection; onSelect: (s: Selection) => void; device: "desktop" | "phone"; step: number;
  /** Told whether the answer boxes had to be outlined to be seen. */
  onFaint?: (faint: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [root, setRoot] = useState<ShadowRoot | null>(null);
  useLayoutEffect(() => {
    const el = host.current!;
    setRoot(el.shadowRoot ?? el.attachShadow({ mode: "open" }));
  }, []);

  const ending = selection?.kind === "ending" ? selection.id : undefined;
  const screen = def.presentation.mode === "conversational" && selection?.kind === "block" ? topLevel(def, selection.id) : undefined;

  // Outline what's selected, mark what only shows sometimes, and bring the selection into view.
  useEffect(() => {
    if (!root) return;
    for (const el of root.querySelectorAll("[data-sfb-sel],[data-sfb-cond]")) { el.removeAttribute("data-sfb-sel"); el.removeAttribute("data-sfb-cond"); }
    for (const s of def.steps) for (const b of s.blocks) {
      const marks = b.kind === "group" ? [b, ...b.blocks] : [b];
      for (const m of marks) if (m.visibleWhen) root.querySelector(cssFor(m.kind === "field" ? m.key : m.id))?.setAttribute("data-sfb-cond", "");
    }
    let sel: Element | null = null;
    if (selection?.kind === "block") sel = root.querySelector(cssFor(selection.id));
    if (selection?.kind === "step") sel = root.querySelector(`[data-step="${CSS.escape(selection.id)}"] [data-sf=step-title]`) ?? root.querySelector(`[data-step="${CSS.escape(selection.id)}"]`);
    if (sel) { sel.setAttribute("data-sfb-sel", ""); sel.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
  });

  // Do the answer boxes stand out from the background they're shown on? (Not when they're see-through
  // and the page puts a photo behind the form, which the preview can't show.)
  const [faint, setFaint] = useState(false);
  useEffect(() => {
    const page = root?.querySelector(".page");
    const box = root?.querySelector("[data-sf-block] :is(input:not([type=radio]):not([type=checkbox]):not([type=hidden]), textarea, select)");
    if (!page || !box) return;
    const ground = colour(getComputedStyle(page).backgroundColor) ?? [255, 255, 255, 1];
    const st = getComputedStyle(box);
    const over = (c: number[] | null) => (c ? c.slice(0, 3).map((v, i) => v * c[3]! + ground[i]! * (1 - c[3]!)) : ground.slice(0, 3));
    const fill = over(colour(st.backgroundColor));
    const line = st.borderStyle === "none" || parseFloat(st.borderWidth) === 0 ? fill : over(colour(st.borderColor));
    const g = ground.slice(0, 3);
    const f = contrast(fill, g) < 1.1 && contrast(line, g) < 1.1;
    setFaint(f);
    onFaint?.(f);
  }, [root, look, def, onFaint]);

  const click = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const t = e.target as Element;
    const block = t.closest("[data-sf-block]") as HTMLElement | null;
    if (block) { const id = block.dataset.key ?? block.dataset.id; if (id) return onSelect({ kind: "block", id }); }
    const stepEl = t.closest("[data-step]") as HTMLElement | null;
    if (t.closest("[data-sf=step-title]") && stepEl?.dataset.step) return onSelect({ kind: "step", id: stepEl.dataset.step });
    const end = t.closest("[data-ending]") as HTMLElement | null;
    if (end?.dataset.ending) onSelect({ kind: "ending", id: end.dataset.ending });
  };

  return (
    <div ref={host} className="sfb-frame" data-device={device}>
      {root && createPortal(
        <>
          <style>{theme}</style>
          {look?.css && <style>{look.css}</style>}
          <style>{PREVIEW_CSS}</style>
          <div className="page" {...(faint ? { "data-faint": "" } : {})} onClickCapture={click} onMouseDownCapture={(e) => e.preventDefault()}
            style={{ background: ground(look), color: look?.color ?? "#111", colorScheme: scheme(ground(look)), fontFamily: look?.font ? `${look.font}, system-ui, sans-serif` : "system-ui, sans-serif" }}>
            <Guard reset={def}>
              <FormPreview key={starts(def)} schema={def} step={step} showAll {...(screen ? { screen } : {})} {...(ending ? { ending } : {})} />
            </Guard>
          </div>
        </>,
        root,
      )}
    </div>
  );
}

/**
 * What the preview draws the form on: the site's own background where the form goes, else (a photo behind
 * it, or nothing measured) white or near-black, whichever the site's text reads on, so light text never
 * lands on white.
 */
export function ground(look: Look | null): string {
  if (look?.background) return look.background;
  const text = look?.color ? colour(look.color) : null;
  return text && contrast(text.slice(0, 3), [255, 255, 255]) < contrast(text.slice(0, 3), [17, 17, 17]) ? "#111" : "#fff";
}

let paint: CanvasRenderingContext2D | null | undefined;

/**
 * A computed colour as [r, g, b, alpha] (0–255, alpha 0–1). rgb() and color(srgb …) are read directly;
 * anything else the browser computes (oklab() from a color-mix, say) is painted on a 1×1 canvas and read back.
 */
export function colour(css: string): number[] | null {
  const n = css.match(/-?[\d.]+%?/g)?.map((x) => (x.endsWith("%") ? parseFloat(x) / 100 : parseFloat(x)));
  if (n && n.length >= 3 && css.startsWith("color(srgb")) return [n[0]! * 255, n[1]! * 255, n[2]! * 255, n[3] ?? 1];
  if (n && n.length >= 3 && css.startsWith("rgb")) return [n[0]!, n[1]!, n[2]!, n[3] ?? 1];
  if (paint === undefined) {
    try { const c = document.createElement("canvas"); c.width = c.height = 1; paint = c.getContext("2d", { willReadFrequently: true }); } catch { paint = null; }
  }
  if (!paint) return null;
  paint.clearRect(0, 0, 1, 1);
  paint.fillStyle = "rgba(0, 0, 0, 0)";
  paint.fillStyle = css;
  paint.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!, a! / 255];
}

/** The form's own controls (checkboxes, date pickers) drawn for the page's background, not the panel's theme. */
function scheme(background: string | undefined): "light" | "dark" {
  const c = background ? colour(background) : null;
  return c && contrast(c.slice(0, 3), [0, 0, 0]) < contrast(c.slice(0, 3), [255, 255, 255]) ? "dark" : "light";
}

/** WCAG contrast ratio between two opaque colours (0–255 channels). */
export function contrast(a: number[], b: number[]): number {
  const lum = (c: number[]) => {
    const [r, g, bl] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/**
 * What its questions start as. The form is drawn afresh when one changes: a browser fills a box or
 * ticks an answer from its starting value only as it's first drawn.
 */
const starts = (def: FormDefinition) => JSON.stringify(def.steps.flatMap((s) => s.blocks.flatMap((b) => (b.kind === "group" ? b.blocks : [b])))
  .flatMap((b) => (b.kind === "field" && "default" in b && b.default !== undefined ? [[b.key, b.default]] : [])));

const cssFor = (ref: string) => `[data-sf-block][data-key="${CSS.escape(ref)}"],[data-sf-block][data-id="${CSS.escape(ref)}"]`;

/** In conversational forms a screen is a top-level block: a question in a group shows on its group's screen. */
function topLevel(def: FormDefinition, ref: string): string | undefined {
  const p = locate(def, ref);
  if (!p) return undefined;
  return p.group ? p.group.id : ref;
}

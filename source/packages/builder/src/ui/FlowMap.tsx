/**
 * The form's flow as a diagram, drawn for you and read-only (dagre lays it out). Each step is a card
 * of its questions. Where something is asked only sometimes the flow forks: an arrow into it with the
 * condition on it ("if Budget is over $10k"), and one past it marked "otherwise". After Sent, the
 * thank-yous fork the same way. A step with a sometimes-asked question inside is an area holding the
 * pieces it splits into. Click a question or step to open it in Build.
 *
 * It sits on a canvas: drag or scroll to move around, pinch or Ctrl+scroll to zoom, and the controls
 * zoom in and out, back to 100% and fit the whole form on screen.
 */
import { Graph, layout } from "@dagrejs/dagre";
import type { Condition, FormDefinition, Issue } from "@seaforms/core";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { refOf } from "../model.ts";
import { describe } from "./conditions.ts";
import { KindIcon } from "./icons.tsx";
import { Tokened } from "./tokens.tsx";
import type { Selection } from "./useEditor.ts";

interface Row { ref: string; label: React.ReactNode; title: string; icon: React.ReactNode; off?: string }
interface Head { n: number; title: string; step: string; off?: string }
type Kind = "start" | "sent" | "card" | "head" | "run" | "ending";
interface Node { id: string; kind: Kind; head?: Head; rows: Row[]; conds: Condition[]; parent?: string; label?: React.ReactNode; title?: string; open?: Selection; off?: string; w: number; h: number }
interface Edge { id: string; from: string; to: string; label?: string; branch: boolean; otherwise: boolean; hidden: boolean; lw: number }

const W = 264, HEAD = 38, ROW = 30, PAD = 6;
const MIN = 0.2, MAX = 2;

/** "if Budget is over $10k", or "unless …" for a condition that's a "not". */
const said = (def: FormDefinition, c: Condition) => ("not" in c ? `unless ${describe(def, c.not)}` : `if ${describe(def, c)}`);
const key = (c: Condition) => JSON.stringify(c);
const textWidth = (s: string) => Math.min(280, 22 + s.length * 6.9);
const clamp = (k: number) => Math.min(MAX, Math.max(MIN, k));

/** What can never show, from the path check: by step id, block ref or ending id, with the reason. */
function never(def: FormDefinition, issues: readonly Issue[]) {
  const out = new Map<string, string>();
  for (const i of issues) {
    if (i.code !== "unreachable" && i.code !== "ending_unused") continue;
    const e = /^endings\[(\d+)\]$/.exec(i.path);
    if (e) { const end = def.endings[Number(e[1])]; if (end) out.set(end.id, i.message); continue; }
    const m = /^steps\[(\d+)\](?:\.blocks\[(\d+)\])?$/.exec(i.path);
    const step = m ? def.steps[Number(m[1])] : undefined;
    if (!m || !step) continue;
    const b = m[2] !== undefined ? step.blocks[Number(m[2])] : undefined;
    out.set(b ? refOf(b) : step.id, i.message);
  }
  return out;
}

/**
 * The boxes in flow order. Each step's questions are cut into runs that share the same conditions:
 * a step that's one run is one card; otherwise it's an area with its title and a box per run.
 */
function nodesOf(def: FormDefinition, off: Map<string, string>): Node[] {
  const out: Node[] = [{ id: "start", kind: "start", rows: [], conds: [], label: "Start", w: 76, h: 30 }];
  def.steps.forEach((s, i) => {
    const stepConds = s.visibleWhen ? [s.visibleWhen] : [];
    const head: Head = { n: i + 1, title: s.title || `Step ${i + 1}`, step: s.id, ...(off.has(s.id) ? { off: off.get(s.id)! } : {}) };
    const runs: { conds: Condition[]; rows: Row[] }[] = [];
    const walk = (blocks: typeof s.blocks, inherited: Condition[]) => {
      for (const b of blocks) {
        const ref = refOf(b);
        const conds = b.visibleWhen ? [...inherited, b.visibleWhen] : inherited;
        if (b.kind === "group") { walk(b.blocks as typeof s.blocks, conds); continue; }
        if (b.kind !== "field" || b.type === "hidden") continue;
        const row: Row = { ref, label: b.label ? <Tokened def={def} text={b.label} /> : "Untitled question", title: b.label || "Untitled question", icon: <KindIcon field={b.type} />, ...(off.has(ref) ? { off: off.get(ref)! } : {}) };
        const last = runs[runs.length - 1];
        if (last && last.conds.map(key).join() === conds.map(key).join()) last.rows.push(row);
        else runs.push({ conds, rows: [row] });
      }
    };
    walk(s.blocks, []);
    if (runs.length <= 1 && !(runs[0]?.conds.length)) {
      const rows = runs[0]?.rows ?? [];
      out.push({ id: `step:${s.id}`, kind: "card", head, rows, conds: stepConds, w: W, h: HEAD + Math.max(1, rows.length) * ROW + PAD });
      return;
    }
    out.push({ id: `head:${s.id}`, kind: "head", head, rows: [], conds: stepConds, parent: s.id, w: W, h: 24 });
    runs.forEach((r, k) => out.push({ id: `run:${s.id}:${k}`, kind: "run", rows: r.rows, conds: [...stepConds, ...r.conds], parent: s.id, w: W, h: r.rows.length * ROW + PAD * 2 }));
  });
  out.push({ id: "sent", kind: "sent", rows: [], conds: [], label: "Sent", w: 76, h: 30 });
  return out;
}

/**
 * The arrows: from each box to the next one everyone gets, forking to each box on the way that only
 * some get (with its condition), the arrow past them marked "otherwise".
 */
function edgesOf(def: FormDefinition, nodes: Node[]): Edge[] {
  const out: Edge[] = [];
  nodes.forEach((p, i) => {
    if (p.kind === "sent") return;
    const taken: Condition[][] = [];
    for (let j = i + 1; j < nodes.length; j++) {
      const q = nodes[j]!;
      const extra = q.conds.filter((c) => !p.conds.some((d) => key(d) === key(c)));
      // Inside a fork already drawn (the rest of a step only some reach): reached through it.
      if (extra.length && taken.some((t) => t.every((c) => extra.some((e) => key(e) === key(c))))) continue;
      if (!extra.length) {
        const label = taken.length ? "otherwise" : undefined;
        // A step's title joins its first box without an arrow: they read as one.
        out.push({ id: `${p.id}>${q.id}`, from: p.id, to: q.id, branch: false, otherwise: !!label, hidden: p.kind === "head" && !label, lw: label ? textWidth(label) : 0, ...(label ? { label } : {}) });
        break;
      }
      const label = extra.map((c) => said(def, c)).join(", and ");
      out.push({ id: `${p.id}>${q.id}`, from: p.id, to: q.id, label, branch: true, otherwise: false, hidden: false, lw: textWidth(label) });
      taken.push(extra);
    }
  });
  return out;
}

/** A line through dagre's points with soft corners. */
function rounded(pts: { x: number; y: number }[]): string {
  if (pts.length < 2) return "";
  let d = `M${pts[0]!.x} ${pts[0]!.y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]!, a = pts[i - 1]!, b = pts[i + 1]!;
    const la = Math.hypot(p.x - a.x, p.y - a.y) || 1, lb = Math.hypot(b.x - p.x, b.y - p.y) || 1;
    const r = Math.min(12, la / 2, lb / 2);
    d += ` L${p.x - ((p.x - a.x) / la) * r} ${p.y - ((p.y - a.y) / la) * r} Q${p.x} ${p.y} ${p.x + ((b.x - p.x) / lb) * r} ${p.y + ((b.y - p.y) / lb) * r}`;
  }
  const last = pts[pts.length - 1]!;
  return `${d} L${last.x} ${last.y}`;
}

function useDiagram(def: FormDefinition, issues: readonly Issue[]) {
  return useMemo(() => {
    const off = never(def, issues);
    const nodes = nodesOf(def, off);
    const edges = edgesOf(def, nodes);
    def.endings.forEach((e, i) => {
      nodes.push({ id: `end:${e.id}`, kind: "ending", rows: [], conds: [], label: e.title ? <Tokened def={def} text={e.title} /> : "Thank-you", title: e.title || "Thank-you", open: { kind: "ending", id: e.id }, ...(off.has(e.id) ? { off: off.get(e.id)! } : {}), w: W, h: 40 });
      const label = e.when ? said(def, e.when) : def.endings.length > 1 && i === def.endings.length - 1 ? "everyone else" : undefined;
      edges.push({ id: `sent>end:${e.id}`, from: "sent", to: `end:${e.id}`, branch: !!e.when, otherwise: !e.when && !!label, hidden: false, lw: label ? textWidth(label) : 0, ...(label ? { label } : {}) });
    });

    const g = new Graph({ compound: true });
    g.setGraph({ rankdir: "TB", nodesep: 32, ranksep: 26, edgesep: 16, marginx: 0, marginy: 0 });
    g.setDefaultEdgeLabel(() => ({}));
    const areas = new Set(nodes.flatMap((n) => (n.parent ? [n.parent] : [])));
    for (const a of areas) g.setNode(`area:${a}`, { width: 0, height: 0, paddingX: 14, paddingY: 2 });
    for (const n of nodes) {
      g.setNode(n.id, { width: n.w, height: n.h });
      if (n.parent) g.setParent(n.id, `area:${n.parent}`);
    }
    for (const e of edges) g.setEdge(e.from, e.to, e.label ? { width: e.lw, height: 24, labelpos: "c" } : {});
    layout(g);

    const placed = nodes.map((n) => { const p = g.node(n.id); return { ...n, x: (p.x ?? 0) - n.w / 2, y: (p.y ?? 0) - n.h / 2 }; });
    // A split step is drawn as a card around its pieces, its title in the card's head like any step's.
    const boxes = [...areas].map((a) => { const c = g.node(`area:${a}`); return { id: a, head: nodes.find((n) => n.kind === "head" && n.parent === a)?.head, x: (c.x ?? 0) - c.width / 2, y: (c.y ?? 0) - c.height / 2, w: c.width, h: c.height }; });
    const lines = edges.map((e) => { const l = g.edge(e.from, e.to); return { ...e, d: rounded(l.points ?? []), lx: l.x ?? 0, ly: l.y ?? 0 }; });
    // Everything's bounds (dagre's own size can leave out an area's padding).
    const xs = [...placed.map((p) => [p.x, p.x + p.w]), ...boxes.map((b) => [b.x, b.x + b.w])].flat();
    const ys = [...placed.map((p) => [p.y, p.y + p.h]), ...boxes.map((b) => [b.y, b.y + b.h])].flat();
    const minX = Math.min(...xs), minY = Math.min(...ys);
    return { placed, boxes, lines, minX, minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
  }, [def, issues]);
}

function StepHead({ head, onOpen, current }: { head: Head; onOpen: (s: Selection) => void; current?: true }) {
  return (
    <button type="button" className="sfb-flow-head" aria-current={current} onClick={() => onOpen({ kind: "step", id: head.step })} data-tip={head.off ?? (head.title.length > 30 ? head.title : undefined)}>
      <span className="sfb-num">{head.n}</span>
      <span className="sfb-flow-text">{head.title}</span>
      {head.off && <span className="sfb-flow-never">Never shown</span>}
    </button>
  );
}

/** Where the canvas is looking: moved by (x, y) on screen, at zoom k. */
interface View { x: number; y: number; k: number }

export function FlowMap({ def, issues, selected, shortcuts = true, onOpen }: {
  def: FormDefinition; issues: readonly Issue[]; selected?: Selection;
  /** Zoom from the keyboard as well as the buttons (not where the host rules shortcuts out). */ shortcuts?: boolean;
  onOpen: (s: Selection) => void;
}) {
  const picked = (kind: string, id: string) => (selected?.kind === kind && selected.id === id) || undefined;
  const d = useDiagram(def, issues);
  const uid = useId().replace(/:/g, "");
  const canvas = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View | null>(null);
  const [ease, setEase] = useState(false);
  const [dragging, setDragging] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;

  /** The whole form on screen; never bigger than 100%. */
  const fitted = useCallback((): View | null => {
    const el = canvas.current;
    if (!el || !el.clientWidth) return null;
    const pad = 32, cw = el.clientWidth, ch = el.clientHeight;
    const k = clamp(Math.min(1, (cw - pad * 2) / d.width, (ch - pad * 2) / d.height));
    return { k, x: (cw - d.width * k) / 2 - d.minX * k, y: Math.max(pad, (ch - d.height * k) / 2) - d.minY * k };
  }, [d]);
  /** On opening: the whole form if it can be read that small, or else its top at a readable size. */
  const opening = useCallback((): View | null => {
    const f = fitted();
    const el = canvas.current;
    if (!f || !el || f.k >= 0.7) return f;
    const k = Math.min(1, Math.max(0.7, (el.clientWidth - 64) / d.width));
    return { k, x: (el.clientWidth - d.width * k) / 2 - d.minX * k, y: 32 - d.minY * k };
  }, [fitted, d]);

  // The first view once the canvas has a size; after that, a canvas that changes width keeps what
  // was in its middle in its middle (a panel opening beside it, a window resized).
  const width = useRef(0);
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const sized = () => {
      const w = el.clientWidth, was = width.current;
      width.current = w;
      if (!viewRef.current) { const v = opening(); if (v) setView(v); }
      else if (was && w && w !== was) setView((v) => (v ? { ...v, x: v.x + (w - was) / 2 } : v));
    };
    sized();
    const ro = new ResizeObserver(sized);
    ro.observe(el);
    return () => ro.disconnect();
  }, [opening]);

  const go = (v: View | null) => { if (!v) return; setEase(true); setView(v); window.setTimeout(() => setEase(false), 220); };
  const zoomAt = useCallback((factor: number, cx: number, cy: number, animate = false) => {
    const v = viewRef.current;
    if (!v) return;
    const k = clamp(v.k * factor);
    const next = { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k };
    if (animate) { setEase(true); setView(next); window.setTimeout(() => setEase(false), 220); } else setView(next);
  }, []);
  const centre = () => { const el = canvas.current; return el ? ([el.clientWidth / 2, el.clientHeight / 2] as const) : ([0, 0] as const); };

  // Scroll moves around; pinch or Ctrl/Cmd+scroll zooms at the pointer. (A native listener: React's is passive.)
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
      else setView((v) => (v ? { ...v, x: v.x - e.deltaX, y: v.y - e.deltaY } : v));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoomAt]);

  // Drag anywhere to move around; a press that doesn't move is still a click.
  const drag = useRef<{ id: number; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null);
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || !view || (e.target as HTMLElement).closest(".sfb-flow-controls")) return;
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    if (!g.moved) { g.moved = true; setDragging(true); canvas.current?.setPointerCapture(e.pointerId); }
    setView((v) => (v ? { ...v, x: g.vx + dx, y: g.vy + dy } : v));
  };
  const up = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    drag.current = null;
    if (!g.moved) return;
    setDragging(false);
    canvas.current?.releasePointerCapture(e.pointerId);
    // Swallow the click that ends a drag, so it doesn't open what it ended on.
    const stop = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); };
    window.addEventListener("click", stop, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
  };

  const keys = (e: React.KeyboardEvent) => {
    const [cx, cy] = centre();
    if (e.key === "+" || e.key === "=") zoomAt(1.25, cx, cy, true);
    else if (e.key === "-") zoomAt(0.8, cx, cy, true);
    else if (e.key === "0") zoomAt(1 / (view?.k ?? 1), cx, cy, true);
    else if (e.key === "!" || (e.key === "1" && e.shiftKey)) go(fitted());
    else return;
    e.preventDefault();
  };

  const v = view ?? { x: 0, y: 0, k: 1 };
  const grid = 20 * v.k;
  return (
    <div ref={canvas} className="sfb-flow" tabIndex={0} aria-label="How the form flows" data-dragging={dragging || undefined}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={shortcuts ? keys : undefined}
      style={{ backgroundSize: `${grid}px ${grid}px`, backgroundPosition: `${v.x}px ${v.y}px`, visibility: view ? undefined : "hidden" }}>
      <div className="sfb-flow-plane" data-ease={ease || undefined} style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.k})` }}>
        {d.boxes.map((a) => (
          <div key={a.id} className="sfb-flow-card" data-kind="area" data-off={a.head?.off ? "" : undefined} style={{ left: a.x, top: a.y, width: a.w, height: a.h }}>
            {a.head && <StepHead head={a.head} onOpen={onOpen} current={picked("step", a.head.step)} />}
          </div>
        ))}
        <svg className="sfb-flow-lines" aria-hidden="true">
          <defs>
            <marker id={`${uid}-a`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M1.5 1.5 8.5 5 1.5 8.5" className="sfb-flow-tip" /></marker>
            <marker id={`${uid}-b`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M1.5 1.5 8.5 5 1.5 8.5" className="sfb-flow-tip" data-branch="" /></marker>
          </defs>
          {d.lines.filter((l) => !l.hidden).map((l) => (
            <path key={l.id} d={l.d} data-branch={l.branch || undefined} data-otherwise={l.otherwise || undefined} markerEnd={`url(#${uid}-${l.branch ? "b" : "a"})`} />
          ))}
        </svg>
        {d.lines.filter((l) => l.label && !l.hidden).map((l) => (
          <span key={l.id} className="sfb-flow-when" data-branch={l.branch || undefined} style={{ left: l.lx, top: l.ly }} data-tip={l.lw >= 280 ? l.label : undefined}>{l.label}</span>
        ))}
        {d.placed.map((n) => {
          const box = { left: n.x, top: n.y, width: n.w, height: n.h };
          if (n.kind === "start" || n.kind === "sent") return <span key={n.id} className="sfb-flow-pill" style={box}>{n.label}</span>;
          if (n.kind === "ending") {
            return (
              <button key={n.id} type="button" className="sfb-flow-card sfb-flow-ending" aria-current={n.open?.kind === "ending" ? picked("ending", n.open.id) : undefined} data-off={n.off ? "" : undefined} style={box} onClick={() => n.open && onOpen(n.open)} data-tip={n.off ?? (n.title && n.title.length > 30 ? n.title : undefined)}>
                <span className="sfb-glyph"><KindIcon other="ending" /></span>
                <span className="sfb-flow-text">{n.label}</span>
                {n.off && <span className="sfb-flow-never">Never shown</span>}
              </button>
            );
          }
          // A split step's title is drawn by its card (above); this box only keeps its place.
          if (n.kind === "head") return null;
          return (
            <div key={n.id} className="sfb-flow-card" data-kind={n.kind} data-off={n.head?.off ? "" : undefined} style={box}>
              {n.head && <StepHead head={n.head} onOpen={onOpen} current={picked("step", n.head.step)} />}
              {n.rows.length === 0 && <span className="sfb-flow-row" data-empty="">No questions yet</span>}
              {n.rows.map((r) => (
                <button key={r.ref} type="button" className="sfb-flow-row" aria-current={picked("block", r.ref)} data-off={r.off ? "" : undefined} onClick={() => onOpen({ kind: "block", id: r.ref })} data-tip={r.off ?? (r.title.length > 32 ? r.title : undefined)}>
                  <span className="sfb-glyph">{r.icon}</span>
                  <span className="sfb-flow-text">{r.label}</span>
                  {r.off && <span className="sfb-flow-never">Never asked</span>}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      <div className="sfb-flow-controls" role="toolbar" aria-label="Zoom">
        <button type="button" aria-label="Zoom out" data-tip="Zoom out" onClick={() => { const [cx, cy] = centre(); zoomAt(0.8, cx, cy, true); }} disabled={v.k <= MIN}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9" /></svg>
        </button>
        <button type="button" className="sfb-flow-pct" aria-label="Zoom to 100%" data-tip="Zoom to 100%" onClick={() => { const [cx, cy] = centre(); zoomAt(1 / v.k, cx, cy, true); }}>{Math.round(v.k * 100)}%</button>
        <button type="button" aria-label="Zoom in" data-tip="Zoom in" onClick={() => { const [cx, cy] = centre(); zoomAt(1.25, cx, cy, true); }} disabled={v.k >= MAX}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9M8 3.5v9" /></svg>
        </button>
        <span className="sfb-flow-sep" aria-hidden="true" />
        <button type="button" aria-label="Fit to screen" data-tip="Fit to screen" onClick={() => go(fitted())}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6V3.5a1 1 0 0 1 1-1H6M10 2.5h2.5a1 1 0 0 1 1 1V6M13.5 10v2.5a1 1 0 0 1-1 1H10M6 13.5H3.5a1 1 0 0 1-1-1V10" /></svg>
        </button>
      </div>
    </div>
  );
}

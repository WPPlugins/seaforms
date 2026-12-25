/**
 * Numbers and amounts worked out from the answers: the one formula editor (a calculation's, a
 * charge's and a payment's), and the amount box that's a percent or the form's currency (a charge's
 * and a deposit's).
 *
 * A formula is rows, worked out top to bottom (formula.ts), or text. "Write a formula" starts from
 * what the rows say; "Back to steps" is there whenever rows can say it. Text is checked with core's
 * own parser as it's typed: one that can't be read says why and isn't saved.
 */
import { ExprError, FUNCTIONS, isPricedField, parseExpr, type Field, type FnName, type Variable } from "@seaforms/core";
import { useRef, useState } from "react";
import { fromExpr, toExpr, type Formula, type Op, type Source } from "../formula.ts";
import { IconButton, Line, Menu, MenuItem, NumberInput, Segmented, Select, Text, TrashIcon } from "./controls.tsx";
import { useRefusal } from "./QuestionSettings.tsx";

/** What a formula may read. */
export interface Reads { questions: readonly Field[]; calculations: readonly Variable[] }

const OPS: { value: Op; label: string; title: string }[] = [
  { value: "+", label: "+", title: "Plus" }, { value: "-", label: "−", title: "Minus" },
  { value: "*", label: "×", title: "Times" }, { value: "/", label: "÷", title: "Divided by" },
];
const ROUND = [{ value: "none", label: "Don’t round" }, { value: "0", label: "Whole number" }, ...[1, 2, 3, 4].map((n) => ({ value: String(n), label: `${n} decimal place${n === 1 ? "" : "s"}` }))];

const isNumber = (f: Field) => f.type === "number" || f.type === "quantity" || f.type === "rating";
const counted = (f: Field) => f.type === "choice" || f.type === "quantity" || f.type === "file";
const called = (f: Field) => f.label || f.key;

/** What a new formula starts from: the last calculation when asked for one (an amount usually is one), else the first number answered. */
export function startExpr(reads: Reads, o: { calculation?: boolean } = {}): string {
  const calc = o.calculation ? reads.calculations.at(-1)?.name : undefined;
  return calc ?? reads.questions.find(isNumber)?.key ?? (o.calculation ? "10" : "0");
}

/** Why this can't be a formula, or null when it can. */
export function formulaProblem(text: string): string | null {
  if (!text.trim()) return "Write a formula, like rooms * 40.";
  try { parseExpr(text); return null; } catch (e) {
    return e instanceof ExprError ? `${e.message.replace(/\.?$/, "")}${e.at > 0 && e.at < text.length ? `, at “${text.slice(e.at, e.at + 12)}”` : ""}. The last one that works is kept.` : "This can’t be read yet.";
  }
}

export function FormulaEditor({ reads, name, value, onChange, inspector, round = true }: {
  reads: Reads; name: string; value: string; onChange: (expr: string, merge?: string) => void;
  /** In the inspector, as its rows. */ inspector?: boolean;
  /** Whether rounding and limits are offered as rows: an amount of money is rounded to its currency anyway. */ round?: boolean;
}) {
  const f = fromExpr(value);
  const [writing, setWriting] = useState(false);
  // What's typed that can't be read yet; the form keeps the last one that could.
  const [half, setHalf] = useState<{ text: string; over: string } | null>(null);
  const [tooLong, setTooLong] = useState(false);
  const typed = half && half.over === value ? half.text : value;
  const box = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const write = (text: string) => {
    if (formulaProblem(text)) return setHalf({ text, over: value });
    setHalf(null);
    onChange(text, "expr");
  };
  if (f && !writing) {
    const set = (next: Formula, typing?: string) => {
      const expr = toExpr(next), fits = !formulaProblem(expr);
      setTooLong(!fits);
      if (fits) onChange(expr, typing);
    };
    return (
      <>
        <Line inspector={inspector} title="Start with" wide={inspector}>
          <div className="sfb-amount"><SourcePicker reads={reads} value={f.first} label={`${name}: start with`} onChange={(first, typing) => set({ ...f, first }, typing ? "step-1" : undefined)} /></div>
        </Line>
        {f.rest.map((r, i) => (
          <Line inspector={inspector} key={i} title="Then" wide>
            <div className="sfb-amount sfb-formula-step">
              <Segmented label={`${name}: step ${i + 2}`} value={r.op} options={OPS} onChange={(op) => set({ ...f, rest: f.rest.map((x, n) => (n === i ? { ...x, op } : x)) })} />
              <SourcePicker reads={reads} value={r.src} label={`${name}: step ${i + 2} value`} onChange={(src, typing) => set({ ...f, rest: f.rest.map((x, n) => (n === i ? { ...x, src } : x)) }, typing ? `step-${i + 2}` : undefined)} />
              <IconButton label={`Remove step ${i + 2}`} tone="danger" onClick={() => set({ ...f, rest: f.rest.filter((_, n) => n !== i) })}><TrashIcon /></IconButton>
            </div>
          </Line>
        ))}
        {tooLong && <p className="sfb-error sfb-pad" role="status">That’s as long as a formula can be. Make a second calculation and start this one with it.</p>}
        <div className="sfb-group-foot sfb-owner-foot sfb-actions">
          <button type="button" className="sfb-link" onClick={() => set({ ...f, rest: [...f.rest, { op: "+", src: { kind: "number", value: 0 } }] })}>+ Add a step</button>
          <button type="button" className="sfb-link" onClick={() => setWriting(true)}>Write a formula</button>
        </div>
        {(round || f.round !== undefined) && (
          <Line inspector={inspector} title="Round to">
            <Select label={`${name}: round to`} value={f.round === undefined ? "none" : String(f.round)} options={ROUND}
              onChange={(r) => { const { round: _, ...rest } = f; set(r === "none" ? rest : { ...rest, round: Number(r) }); }} />
          </Line>
        )}
        <Line inspector={inspector} title="Keep it between" description="Empty for no limit." wide>
          <div className="sfb-amount">
            <NumberInput ariaLabel={`${name}: at least`} placeholder="At least" value={f.least} onChange={(n) => { const { least: _, ...rest } = f; set(n === undefined ? rest : { ...rest, least: n }, "least"); }} />
            <NumberInput ariaLabel={`${name}: at most`} placeholder="At most" value={f.most} onChange={(n) => { const { most: _, ...rest } = f; set(n === undefined ? rest : { ...rest, most: n }, "most"); }} />
          </div>
        </Line>
      </>
    );
  }
  const wrong = formulaProblem(typed);
  const insert = (text: string) => {
    const el = box.current, from = el?.selectionStart ?? typed.length, to = el?.selectionEnd ?? typed.length;
    write(typed.slice(0, from) + text + typed.slice(to));
  };
  return (
    <Line inspector={inspector} title="Formula" wide description={wrong ? <span className="sfb-error">{wrong}</span> : "Worked out with + − × ÷ (as + - * /) and brackets. A question or calculation goes in by its name in the form’s data."}>
      <div className="sfb-stack">
        <Text ariaLabel={`${name}: formula`} multiline rows={2} mono inputRef={box} value={typed} invalid={!!wrong} maxLength={500} onChange={(t) => write(t.replace(/\n/g, " "))} />
        <div className="sfb-actions">
          <Menu label={`Put something in ${name}’s formula`} button={<span className="sfb-link">+ Put something in</span>}>
            {(close) => parts(reads).map(([title, list]) => list.length > 0 && (
              <div key={title}>
                <div className="sfb-menu-group">{title}</div>
                {list.map((p) => <MenuItem key={p.put} hint={p.hint} onClick={() => { close(); insert(p.put); }}>{p.says}</MenuItem>)}
              </div>
            ))}
          </Menu>
          {f ? <button type="button" className="sfb-link" onClick={() => { setHalf(null); setWriting(false); }}>Back to steps</button>
            : <button type="button" className="sfb-link" onClick={() => { setHalf(null); setWriting(false); onChange(startExpr(reads)); }}>Start over with steps</button>}
        </div>
      </div>
    </Line>
  );
}

interface Part { says: string; put: string; hint?: string }
/**
 * What each function is for, with one that works as it is: core's list, so a new one has to be said
 * here. `n` is a number to work on, `k` any question, `pick` one answer of a choice, `day` a date
 * question; a function with nothing here to read isn't offered.
 */
const USES: Record<FnName, (o: { n: string; k?: string; pick?: string; day?: string; priced?: string }) => Omit<Part, "hint"> | null> = {
  if: ({ k, pick }) => (pick || k ? { says: "One number if something’s so, else another", put: `if(${pick ?? `answered(${k})`}, 10, 0)` } : null),
  selected: ({ pick }) => (pick ? { says: "1 if they picked an answer, else 0", put: pick } : null),
  answered: ({ k }) => (k ? { says: "1 if they answered, else 0", put: `answered(${k})` } : null),
  count: ({ k }) => (k ? { says: "How many they picked", put: `count(${k})` } : null),
  price: ({ priced }) => (priced ? { says: "What a question adds to the price", put: `price(${priced})` } : null),
  days: ({ day }) => (day ? { says: "Days from today to a date", put: `days(${day})` } : null),
  min: ({ n }) => ({ says: "The smallest of these", put: `min(${n}, 100)` }),
  max: ({ n }) => ({ says: "The largest of these", put: `max(${n}, 1)` }),
  sum: ({ n }) => ({ says: "These added together", put: `sum(${n}, 1)` }),
  round: ({ n }) => ({ says: "Rounded, to 2 decimals", put: `round(${n}, 2)` }),
  floor: ({ n }) => ({ says: "Rounded down", put: `floor(${n})` }),
  ceil: ({ n }) => ({ says: "Rounded up", put: `ceil(${n})` }),
  abs: ({ n }) => ({ says: "Without its minus", put: `abs(${n})` }),
};

/** Everything that can go in a formula, by what it is. */
function parts(reads: Reads): [string, Part[]][] {
  const qs = reads.questions.filter((f) => f.type !== "payment" && f.type !== "booking");
  const choice = qs.find((f) => f.type === "choice" && f.options.length);
  const about = {
    n: qs.find(isNumber)?.key ?? reads.calculations[0]?.name ?? "10",
    k: (qs.find((f) => f.type === "choice") ?? qs[0])?.key,
    pick: choice?.type === "choice" ? `selected(${choice.key}, "${choice.options[0]!.value}")` : undefined,
    day: qs.find((f) => f.type === "date")?.key,
    priced: qs.find(isPricedField)?.key,
  };
  return [
    ["Answers", qs.filter(isNumber).map((f) => ({ says: called(f), put: f.key }))],
    ["Calculations", reads.calculations.map((v) => ({ says: v.label ?? v.name, put: v.name }))],
    ["Prices", qs.filter(isPricedField).map((f) => ({ says: `Price of ${called(f)}`, put: `price(${f.key})` }))],
    ["How many", qs.filter(counted).map((f) => ({ says: `How many: ${called(f)}`, put: `count(${f.key})` }))],
    ["Picked (1 or 0)", qs.flatMap((f) => (f.type === "choice" ? f.options.map((o) => ({ says: `${called(f)}: ${o.label}`, put: `selected(${f.key}, "${o.value}")` })) : []))],
    ["Days until", qs.filter((f) => f.type === "date").map((f) => ({ says: called(f), put: `days(${f.key})` }))],
    ["Working it out", (Object.keys(FUNCTIONS) as FnName[]).flatMap((fn) => { const p = USES[fn](about); return p ? [{ ...p, hint: p.put.length > 24 ? `${fn}(…)` : p.put }] : []; })],
  ];
}

/** Where a value comes from: an answer, a question's price, how many were picked, another calculation, or a number. */
function SourcePicker({ reads, value, label, onChange }: { reads: Reads; value: Source; label: string; onChange: (s: Source, typing?: boolean) => void }) {
  const all = reads.questions;
  const options = [
    ...all.filter(isNumber).map((f) => ({ value: `answer:${f.key}`, label: called(f), group: "Answers" })),
    ...reads.calculations.map((x) => ({ value: `answer:${x.name}`, label: x.label ?? x.name, group: "Calculations" })),
    ...all.filter(isPricedField).map((f) => ({ value: `price:${f.key}`, label: `Price of ${called(f)}`, group: "Prices" })),
    ...all.filter(counted).map((f) => ({ value: `count:${f.key}`, label: `How many: ${called(f)}`, group: "How many" })),
    { value: "number", label: "A number", group: "Number" },
  ];
  const current = value.kind === "number" ? "number" : `${value.kind}:${value.key}`;
  const known = options.some((o) => o.value === current);
  return (
    <>
      <Select label={label} value={known ? current : ""} placeholder={known ? undefined : "Pick a value (the one it read is gone)"} options={options} onChange={(v) => {
        if (v === "number") return onChange({ kind: "number", value: value.kind === "number" ? value.value : 0 });
        const [kind, key] = v.split(":") as ["answer" | "price" | "count", string];
        onChange({ kind, key });
      }} />
      {value.kind === "number" && <NumberInput ariaLabel={`${label}: number`} value={value.value} onChange={(n) => onChange({ kind: "number", value: n ?? 0 }, true)} />}
    </>
  );
}

// ── A percent, or an amount in the form's currency ───────────────────────────

export type Share = { percent: number } | { fixed: number };
/** The kinds an amount comes in, and one changed to the other: what was typed stays, held to 100 for a percent. */
export const asShare = (kind: "percent" | "fixed", was: Share | undefined): Share => {
  const n = was ? ("percent" in was ? was.percent : was.fixed) : 10;
  return kind === "percent" ? { percent: Math.min(100, n) } : { fixed: n };
};

/** How much: a percent or an amount, never nothing. What can't be kept isn't written, and says why once they've left the box. */
export function ShareBox({ value, label, onChange }: { value: Share; label: string; onChange: (v: Share, merge?: string) => void }) {
  const percent = "percent" in value;
  const now = percent ? value.percent : value.fixed;
  const box = useRefusal(now);
  return (
    <>
      <NumberInput ariaLabel={label} min={0} max={percent ? 100 : undefined} step={percent ? 0.5 : 1} value={now} invalid={box.invalid} onBlur={box.onBlur}
        onChange={(n) => box.take(n === undefined || n <= 0 ? "Write a number more than 0." : percent && n > 100 ? "100% at most." : undefined, () => onChange(percent ? { percent: n! } : { fixed: n! }, "amount"))} />
      {box.said}
    </>
  );
}

/**
 * A box that always has words in it (a calculation's name, a line in the price). Left empty, its old
 * words come back, or its ordinary ones where there are some, and a line says so.
 */
export function Named({ value, usual, label, why, onChange, maxLength = 60 }: { value: string; /** What it says unless it's changed. */ usual?: string; label: string; /** Said when it's left empty. */ why?: string; onChange: (v: string) => void; maxLength?: number }) {
  const [empty, setEmpty] = useState(false);
  const [back, setBack] = useState(0);   // how many times its words were put back, so the box is drawn again
  const [said, setSaid] = useState(false);
  return (
    <div className="sfb-stack">
      <Text key={back} ariaLabel={label} value={value} placeholder={usual} maxLength={maxLength}
        onChange={(v) => { setEmpty(!v.trim()); setSaid(false); if (v.trim()) onChange(v); }}
        onBlur={() => { if (!empty) return; setEmpty(false); setBack((n) => n + 1); setSaid(true); if (usual) onChange(usual); }} />
      {said && <p className="sfb-hint" role="status">{why ?? "It needs some words, so the last ones are back."}</p>}
    </div>
  );
}

/**
 * "Show when…": rows of what's compared, how, and with what. A row reads a question's answer, what
 * was typed for its "Something else", a calculation or the price; rows are joined by "all" or "any",
 * with groups of rows joined the other way, and the whole is When or Unless. Only what's known by
 * then can be picked (model.ts `comparable`), because a later answer isn't there yet.
 *
 * A condition written somewhere else that's deeper than that is read back as a sentence and can be
 * replaced, never silently changed.
 *
 * A row that no longer works (its question was deleted, its comparison doesn't fit the question
 * any more, its answer was removed) still shows what it compared, so it can be pointed at another
 * question, comparison or answer rather than only deleted.
 */
import { KeyRe, opWords, type Condition, type Field, type FormDefinition, type PriceFigure } from "@seaforms/core";
import { createContext, useContext, useState } from "react";
import type { Comparable } from "../model.ts";
import type { AnswerLabel } from "../problems.ts";
import { answersOf, asRows, comparisonsOf, daysFromToday, describe, fromRows, goneName, isGroup, nameOf, opOf, PRICE_WORDS, readOf, relativeDay, relativeDays, roughDays, sourceOf, startNumber, startRow, valueFor, valueWords, type Atom, type Row } from "./conditions.ts";
import { Button, IconButton, NumberInput, Segmented, Select, Text, TrashIcon } from "./controls.tsx";

/**
 * What a removed answer was called, as the editor remembers it, so its row shows “New business”
 * (no longer an answer), not the value it's stored under. The editor provides it; without it, or
 * when nothing remembers the answer, the row shows the value.
 */
export const RemovedAnswers = createContext<AnswerLabel | undefined>(undefined);

/** What a new row starts as: the first thing there is to compare. */
export function firstRow(reads: Comparable): Atom | undefined {
  const f = reads.questions.find((x) => x.type !== "payment");
  if (f) return startRow(f);
  if (reads.calculations[0]) return startNumber({ variable: reads.calculations[0].name });
  return reads.prices[0] ? startNumber({ pricing: reads.prices.includes("total") ? "total" : reads.prices[0] }) : undefined;
}

export function ConditionEditor({ def, value, onChange, reads, empty = "Always", says = "Shows when", needed }: {
  def: FormDefinition;
  value: Condition | undefined;
  /** `typing` names the box while something's typed in one of its rows, so a run of letters is one undo step. */
  onChange: (c: Condition | undefined, typing?: string) => void;
  /** What it may compare (model.ts `comparable`). */
  reads: Comparable;
  /** What no condition means here. */
  empty?: string;
  /** How a condition that's more than rows is read back. */
  says?: string;
  /** There has to be a condition here (a check's, a thank-you's), so replacing one starts a new row rather than clearing it. */
  needed?: boolean;
}) {
  const shape = asRows(value);
  const first = firstRow(reads);
  if (!shape) {
    return (
      <div className="sfb-cond">
        <p className="sfb-said">{says} <b>{describe(def, value!)}</b>.</p>
        <p className="sfb-hint">This was written outside the builder. You can replace it with a simpler rule.</p>
        <div><Button onClick={() => onChange(needed && first ? fromRows("all", [first]) : undefined)}>Replace it</Button></div>
      </div>
    );
  }
  const { join, rows, not } = shape;
  const set = (next: Row[], j = join, typing?: string) => onChange(fromRows(j, next, not), typing);
  if (rows.length === 0) {
    return (
      <div className="sfb-cond-empty">
        {!first
          ? <p className="sfb-hint">{empty}. A condition can use questions that come before this one.</p>
          : <><p className="sfb-said">{empty}.</p><button type="button" className="sfb-link" onClick={() => set([first])}>+ Only when an answer matches</button></>}
      </div>
    );
  }
  const other = join === "all" ? "any" : "all";
  const put = (i: number, r: Row, typing?: string) => set(rows.map((x, j) => (j === i ? r : x)), join, typing);
  const drop = (i: number) => set(rows.filter((_, j) => j !== i));
  return (
    <div className="sfb-cond">
      <Segmented label="When or unless" value={not ? "unless" : "when"} onChange={(v) => onChange(fromRows(join, rows, v === "unless"))}
        options={[{ value: "when", label: "When", title: "It applies when these match" }, { value: "unless", label: "Unless", title: "It applies except when these match" }]} />
      {rows.length > 1 && (
        <div className="sfb-cond-join">
          <Segmented label="Match" value={join} onChange={(j) => set(rows, j)} options={[{ value: "all", label: "all" }, { value: "any", label: "any" }]} />
          <span>of these match</span>
        </div>
      )}
      {rows.map((row, i) => (isGroup(row) ? (
        <div key={i} className="sfb-cond-group" role="group" aria-label={`Group of conditions: ${other} of these`}>
          <div className="sfb-cond-line"><span className="sfb-said">{other === "any" ? "Any" : "All"} of these</span><IconButton label="Remove this group" onClick={() => drop(i)} tone="danger"><TrashIcon /></IconButton></div>
          {row.rows.map((r, n) => (
            <RowEditor key={n} def={def} row={r} reads={reads}
              onChange={(x, typing) => put(i, { rows: row.rows.map((y, m) => (m === n ? x : y)) }, typing && `${i}.${n}.${typing}`)}
              onRemove={() => (row.rows.length === 1 ? drop(i) : put(i, { rows: row.rows.filter((_, m) => m !== n) }))} />
          ))}
          {first && <button type="button" className="sfb-link" onClick={() => put(i, { rows: [...row.rows, first] })}>{other === "any" ? "+ Or another" : "+ And another"}</button>}
        </div>
      ) : (
        <RowEditor key={i} def={def} row={row} reads={reads} onChange={(r, typing) => put(i, r, typing && `${i}.${typing}`)} onRemove={() => drop(i)} />
      )))}
      {first && (
        <div className="sfb-cond-add">
          <button type="button" className="sfb-link" onClick={() => set([...rows, first])}>{rows.length > 1 && join === "any" ? "+ Or another" : "+ And another"}</button>
          <button type="button" className="sfb-link" onClick={() => set([...rows, { rows: [first] }])} data-tip={`Rows of their own, where ${other} of them has to match`}>+ Add a group</button>
        </div>
      )}
    </div>
  );
}

/** Everything a row can be pointed at, under its heading, and the row each one starts as. */
function sources(reads: Comparable): { value: string; label: string; group: string; start: () => Atom }[] {
  return [
    ...reads.questions.filter((f) => f.type !== "payment").flatMap((f) => [
      { value: f.key, label: f.label || f.key, group: "Questions", start: () => startRow(f) },
      // A long name with __other on it is more than the format takes, so the form couldn't be saved with it.
      ...(f.type === "choice" && f.other && KeyRe.test(`${f.key}__other`) ? [{ value: `${f.key}__other`, label: `${f.other.label}: what they typed (${f.label || f.key})`, group: "Questions", start: (): Atom => ({ field: `${f.key}__other`, op: "contains", value: "" }) }] : []),
    ]),
    ...reads.calculations.map((v) => ({ value: `variable:${v.name}`, label: v.label || v.name, group: "Calculations", start: () => startNumber({ variable: v.name }) })),
    ...reads.prices.map((p: PriceFigure) => ({ value: `pricing:${p}`, label: PRICE_WORDS[p], group: "Price", start: () => startNumber({ pricing: p }) })),
  ];
}

function RowEditor({ def, row, reads, onChange, onRemove }: { def: FormDefinition; row: Atom; reads: Comparable; onChange: (a: Atom, typing?: string) => void; onRemove: () => void }) {
  const list = sources(reads);
  const own = sourceOf(row);
  const name = nameOf(def, row);
  const heading = "field" in row ? "Questions" : "variable" in row ? "Calculations" : "Price";
  const options: { value: string; label: string; group: string }[] = list.map(({ value, label, group }) => ({ value, label, group }));
  if (!list.some((o) => o.value === own)) options.unshift({ value: own, group: heading, label: name === undefined ? `${goneName(row)} (not in the form)` : `${name} (${"pricing" in row ? "can’t be used here" : "comes later"})` });
  const f = "field" in row ? readOf(def, row.field)?.f : undefined;
  const ops = comparisonsOf(def, row);
  const op = opOf(def, row);
  const on = "field" in row ? { field: row.field } : "variable" in row ? { variable: row.variable } : { pricing: row.pricing };
  return (
    <div className="sfb-cond-row">
      <div className="sfb-cond-line">
        <Select label="Condition question" value={own} options={options} onChange={(k) => { const to = list.find((o) => o.value === k); if (to) onChange(to.start()); }} />
        <IconButton label="Remove this condition" onClick={onRemove} tone="danger"><TrashIcon /></IconButton>
      </div>
      {name !== undefined ? (
        <>
          <Select label="Condition comparison" value={op?.id ?? ""} placeholder={op ? undefined : `${opWords(row.op)} (doesn't fit this question)`} options={ops.map((o) => ({ value: o.id, label: o.label }))}
            onChange={(id) => { const o = ops.find((x) => x.id === id)!; onChange({ ...on, op: o.op, ...valueFor(f, o, row.value) }); }} />
          {op ? <ValueEditor f={f} kind={op.value} value={row.value} onChange={(v, typing) => onChange({ ...row, value: v }, typing)} />
            : row.value !== undefined && <p className="sfb-said">{valueWords(row.value)}</p>}
        </>
      ) : (
        <p className="sfb-said">{`${opWords(row.op)} ${valueWords(row.value)}`.trim()}</p>
      )}
    </div>
  );
}

function ValueEditor({ f, kind, value, onChange }: { f: Field | undefined; kind: string; value: unknown; onChange: (v: unknown, typing?: string) => void }) {
  const answers = f ? answersOf(f) : [];
  const known = (v: unknown) => answers.some((o) => o.value === v);
  const removed = useContext(RemovedAnswers);
  const gone = (v: string) => `“${(f && removed?.(f.key, v)) ?? v}”`;
  switch (kind) {
    case "option": {
      if (f?.type !== "choice") return null;
      const v = String(value ?? "");
      return <Select label="Condition answer" value={known(v) ? v : ""} placeholder={known(v) ? undefined : `${gone(v)} (no longer an answer)`} options={answers} onChange={(x) => onChange(x)} />;
    }
    case "options": {
      if (f?.type !== "choice") return null;
      const list = Array.isArray(value) ? (value as string[]) : [];
      const picked = new Set(list);
      const stale = list.filter((v) => !known(v));
      return (
        <>
          <div className="sfb-checks" role="group" aria-label="Answers">
            {answers.map((o) => (
              <label key={o.value}>
                <input type="checkbox" checked={picked.has(o.value)} onChange={(e) => {
                  const next = new Set(picked);
                  if (e.target.checked) next.add(o.value); else next.delete(o.value);
                  onChange(answers.map((x) => x.value).filter((v) => next.has(v)));
                }} />
                {o.label}
              </label>
            ))}
          </div>
          {stale.length > 0 && <p className="sfb-hint">Also {stale.map(gone).join(", ")}, no longer {stale.length === 1 ? "an answer" : "answers"}. Ticking or unticking one takes {stale.length === 1 ? "it" : "them"} out.</p>}
        </>
      );
    }
    case "text": return <Text ariaLabel="Text" value={String(value ?? "")} onChange={(v) => onChange(v, "text")} />;
    case "number": return <NumberInput ariaLabel="Number" value={typeof value === "number" ? value : undefined} onChange={(n) => onChange(n ?? 0, "number")} />;
    case "range": {
      const [lo, hi] = Array.isArray(value) ? (value as [number, number]) : [0, 10];
      return (
        <div className="sfb-cond-line">
          <NumberInput ariaLabel="From" value={lo} onChange={(n) => onChange([n ?? 0, hi], "from")} />
          <span className="sfb-muted">and</span>
          <NumberInput ariaLabel="To" value={hi} onChange={(n) => onChange([lo, n ?? 0], "to")} />
        </div>
      );
    }
    case "date": return <DateValue value={value} onChange={onChange} />;
    case "time": return <input className="sfb-input" type="time" aria-label="Time" value={String(value ?? "")} onChange={(e) => onChange(e.target.value, "time")} />;
    default: return null;
  }
}

/** A set date, or a number of days before or after the visitor's own day. One counted in weeks, months or years reads in words until it's changed. */
function DateValue({ value, onChange }: { value: unknown; onChange: (v: unknown, typing?: string) => void }) {
  const said = relativeDay(value);
  const days = relativeDays(value);
  // Nought is "today" either way, so which side it's on is kept here while the number's being typed.
  const [side, setSide] = useState(days !== undefined && days < 0 ? -1 : 1);
  const sign = days ? Math.sign(days) : side;
  const put = (n: number, way: number, typing?: string) => { setSide(way); onChange(daysFromToday(n * way), typing); };
  return (
    <>
      <Segmented label="Compared with" value={said ? "days" : "date"} options={[{ value: "date", label: "A date" }, { value: "days", label: "Days from today" }]}
        onChange={(k) => { if ((k === "days") !== !!said) onChange(k === "days" ? "today" : new Date().toISOString().slice(0, 10)); }} />
      {!said ? <input className="sfb-input" type="date" aria-label="Date" value={String(value ?? "")} onChange={(e) => onChange(e.target.value, "date")} />
        : days === undefined ? <p className="sfb-said">{said} <button type="button" className="sfb-link" onClick={() => onChange(daysFromToday(roughDays(value)))}>Count it in days</button></p>
        : (
          <div className="sfb-cond-line sfb-cond-days">
            <NumberInput ariaLabel="Days" min={0} max={9999} step={1} value={Math.abs(days)} onChange={(n) => put(Math.abs(n ?? 0), sign, "days")} />
            <Select label="Before or after today" value={sign < 0 ? "before" : "after"} options={[{ value: "after", label: "days after today" }, { value: "before", label: "days before today" }]}
              onChange={(v) => put(Math.abs(days) || 1, v === "after" ? 1 : -1)} />
          </div>
        )}
    </>
  );
}

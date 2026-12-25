/**
 * The form's outline: steps, the questions in them, and the thank-yous. Click to select; drag a
 * question (or a step) to move it, or use its grip's arrow keys, which walk it through the whole
 * form; "+ Add" puts a question or some text into a step.
 */
import { allFields, hasPrice, paymentField, takesCodes, type Block, type Capability, type Condition, type FieldType } from "@seaforms/core";
import { useRef, useState } from "react";
import { PlanBadge, usePlan } from "./plan.tsx";
import { CONTENT_KINDS, KINDS } from "../catalog.ts";
import { addContent, addEnding, addField, addGroup, addPicture, addStep, moveBlock, moveBlockTo, moveEnding, moveEndingTo, moveStep, moveStepTo, refOf, wontPublish, type Picture } from "../model.ts";
import { answeredRow, describe } from "./conditions.ts";
import { KindIcon } from "./icons.tsx";
import { Tokened } from "./tokens.tsx";
import { Glyph, Menu, MenuItem } from "./controls.tsx";
import { PicturePicker } from "./PicturePicker.tsx";
import { Grip, Reorder, useEnd, useRow, type Place } from "./drag.tsx";
import type { Editor } from "./useEditor.ts";

type RowData =
  | { kind: "block"; ref: string; step: string; group?: string; index: number; isGroup: boolean; name: string; icon: React.ReactNode }
  | { kind: "end"; step: string; name: string }
  | { kind: "step"; id: string; index: number; name: string }
  | { kind: "ending"; id: string; index: number; last: boolean; name: string };

export function Outline({ ed }: { ed: Editor }) {
  const { def } = ed.doc;
  const bad = new Set(ed.problems.filter((p) => p.severity === "error").map((p) => p.ref ? `block ${p.ref}` : p.step ? `step ${p.step}` : `ending ${p.ending}`));
  const count = def.steps.reduce((n, s) => n + s.blocks.reduce((m, b) => m + (b.kind === "group" ? b.blocks.length : 1), 0), 0);
  /** The step a picture is being chosen for: its block goes in with the picture. */
  const [picturing, setPicturing] = useState<string | null>(null);
  const current = (kind: string, id: string) => ed.selection?.kind === kind && ed.selection.id === id;

  // A question goes next to another (into its group, if it's in one) or at the end of a step; a group
  // never into a group; a step next to another step.
  const accepts = (held: RowData, at: RowData) => held.kind === "step" ? at.kind === "step"
    : held.kind === "ending" ? at.kind === "ending" && !at.last
    : held.kind === "block" && (at.kind === "end" || (at.kind === "block" && !(held.isGroup && at.group)));
  const dropped = (held: RowData, at: RowData, place: Place) => {
    if (held.kind === "step" && at.kind === "step") {
      let to = at.index + (place === "after" ? 1 : 0);
      if (held.index < to) to--;
      if (to !== held.index) ed.apply((d) => moveStepTo(d, held.id, to));
      return;
    }
    if (held.kind === "ending" && at.kind === "ending") {
      const to = at.index + (place === "after" ? 1 : 0) - (held.index < at.index + (place === "after" ? 1 : 0) ? 1 : 0);
      if (to !== held.index) ed.apply((d) => moveEndingTo(d, held.id, to));
      return;
    }
    if (held.kind !== "block") return;
    if (at.kind === "end") return ed.apply((d) => moveBlockTo(d, held.ref, { step: at.step }));
    if (at.kind !== "block" || at.ref === held.ref) return;
    let index = at.index + (place === "after" ? 1 : 0);
    const same = held.step === at.step && held.group === at.group;
    if (same && held.index < index) index--;
    if (same && index === held.index) return;
    ed.apply((d) => moveBlockTo(d, held.ref, { step: at.step, ...(at.group ? { group: at.group } : {}), index }));
  };

  const item = (b: Block, depth: number, step: string, index: number, group?: string): React.ReactNode => {
    const ref = refOf(b);
    const name = b.kind === "field" ? b.label || "Untitled question" : b.kind === "group" ? b.title || "Group" : contentName(b);
    const glyph = b.kind === "field" ? <KindIcon field={b.type} /> : b.kind === "group" ? <KindIcon other="group" /> : <KindIcon content={b.type} />;
    const meta = bad.has(`block ${ref}`) ? <span className="sfb-item-meta" data-tone="error" data-tip="Has a problem">●</span>
      : b.visibleWhen ? <span className="sfb-item-meta" data-tone="logic" data-tip={`Shows when ${describe(def, b.visibleWhen)}`}>if</span>
      : b.kind === "field" && !b.required && b.type !== "hidden" && b.type !== "checkbox" && b.type !== "payment" ? <span className="sfb-item-meta">optional</span> : null;
    const data: RowData = { kind: "block", ref, step, ...(group ? { group } : {}), index, isGroup: b.kind === "group", name, icon: glyph };
    // Its own name for screen readers (not its grip's too): the label and its marker.
    const said = `${name}${bad.has(`block ${ref}`) ? ", has a problem" : b.visibleWhen ? " if" : meta ? " optional" : ""}`;
    return (
      <div key={ref}>
        <BlockRow id={`b:${ref}`} data={data} said={said} depth={depth} current={current("block", ref)} onSelect={() => ed.select({ kind: "block", id: ref })}
          grip={<Grip id={ref} label={name} onMove={(delta) => { ed.apply((d) => moveBlock(d, ref, delta)); }} />}>
          <Glyph>{glyph}</Glyph>
          <span className="sfb-item-text">{b.kind === "field" && b.label ? <Tokened def={def} text={b.label} /> : name}</span>
          {meta}
        </BlockRow>
        {b.kind === "group" && b.blocks.map((c, i) => item(c as Block, depth + 1, step, i, b.id))}
      </div>
    );
  };

  return (
    <nav className="sfb-outline" aria-label="Form outline">
      <div className="sfb-pane-head"><span>Steps</span><span>{count} {count === 1 ? "item" : "items"}</span></div>
      <Reorder<RowData> accepts={accepts} onDrop={dropped} label={(h) => `Moving ${h.name}`}
        ghost={(h) => <>{h.kind === "block" ? <Glyph>{h.icon}</Glyph> : h.kind === "step" ? <span className="sfb-num">{h.index + 1}</span> : null}<span className="sfb-item-text">{h.name}</span></>}>
        {def.steps.map((s, i) => {
          const title = s.title || `Step ${i + 1}`;
          return (
            <div className="sfb-step" key={s.id}>
              <StepRow id={`s:${s.id}`} data={{ kind: "step", id: s.id, index: i, name: title }} said={`${i + 1} ${title}${s.visibleWhen ? " if" : ""}`} draggable={def.steps.length > 1} current={current("step", s.id)} onSelect={() => ed.select({ kind: "step", id: s.id })}
                grip={def.steps.length > 1 ? <Grip id={`step:${s.id}`} label={title} onMove={(delta) => { ed.apply((d) => moveStep(d, s.id, delta)); }} /> : null}>
                <span className="sfb-num">{i + 1}</span>
                <span className="sfb-item-text">{title}</span>
                {bad.has(`step ${s.id}`) && <span className="sfb-item-meta" data-tone="error">●</span>}
                {s.visibleWhen && <span className="sfb-item-meta" data-tone="logic" data-tip={`Shows when ${describe(def, s.visibleWhen)}`}>if</span>}
              </StepRow>
              {s.blocks.map((b, k) => item(b, 1, s.id, k))}
              <StepEnd id={`e:${s.id}`} data={{ kind: "end", step: s.id, name: title }}>
                <AddMenu wont={(t) => wontPublish(def, t)} priced={hasPrice(def)} codes={takesCodes(def)} pays={!!paymentField(def)} onField={(type) => ed.apply((d) => addField(d, { step: s.id }, type, ed.frozen))} onContent={(type) => ed.apply((d) => addContent(d, { step: s.id }, type))}
                  onGroup={() => ed.apply((d) => addGroup(d, s.id, ed.frozen))} onPicture={() => setPicturing(s.id)} />
                {picturing === s.id && <NewPicture ed={ed} onPick={(p) => ed.apply((d) => addPicture(d, { step: s.id }, p))} onClose={() => setPicturing(null)} />}
              </StepEnd>
            </div>
          );
        })}
      </Reorder>
      <button type="button" className="sfb-newstep" onClick={() => ed.apply((d) => { const r = addStep(d, undefined, ed.frozen); return { doc: r.doc, select: { kind: "step", id: r.step } }; })}>+ New step</button>

      <div className="sfb-endings">
        <div className="sfb-pane-head"><span>After sending</span></div>
        {/* The first that fits is shown, so the order matters for those with a rule; the last is for everyone else and stays last. */}
        <Reorder<RowData> accepts={accepts} onDrop={dropped} label={(h) => `Moving ${h.name}`} ghost={(h) => <><Glyph><KindIcon other="ending" /></Glyph><span className="sfb-item-text">{h.name}</span></>}>
          {def.endings.map((e, i) => {
            const last = i === def.endings.length - 1, name = e.title || "Thank-you";
            const moves = !last && def.endings.length > 2;
            return (
              <BlockRow key={e.id} id={`t:${e.id}`} data={{ kind: "ending", id: e.id, index: i, last, name }} draggable={moves} depth={1} current={current("ending", e.id)} onSelect={() => ed.select({ kind: "ending", id: e.id })}
                said={`${name}${e.when ? " if" : def.endings.length > 1 ? " otherwise" : ""}${bad.has(`ending ${e.id}`) ? ", has a problem" : ""}`}
                grip={moves ? <Grip id={`ending:${e.id}`} label={name} onMove={(delta) => { ed.apply((d) => moveEnding(d, e.id, delta)); }} /> : null}>
                <Glyph><KindIcon other="ending" /></Glyph>
                <span className="sfb-item-text">{e.title ? <Tokened def={def} text={e.title} /> : "Thank-you"}</span>
                {e.when ? <span className="sfb-item-meta" data-tone="logic" data-tip={`When ${describe(def, e.when)}`}>if</span> : def.endings.length > 1 ? <span className="sfb-item-meta">otherwise</span> : null}
                {bad.has(`ending ${e.id}`) && <span className="sfb-item-meta" data-tone="error">●</span>}
              </BlockRow>
            );
          })}
        </Reorder>
        {def.endings.length > 1 && <p className="sfb-hint sfb-endings-hint">The first one that fits is shown.</p>}
        <button type="button" className="sfb-add" onClick={() => {
          const q = allFields(def).find((f) => f.type !== "payment");
          if (!q) return ed.say("Add a question first: a different thank-you depends on an answer.");
          ed.apply((d) => { const r = addEnding(d, answeredRow(q) as Condition); return { doc: r.doc, select: { kind: "ending", id: r.id } }; });
        }}>+ Thank-you for some answers</button>
      </div>
    </nav>
  );
}

const pick = (onSelect: () => void) => ({
  onClick: onSelect,
  onKeyDown: (e: React.KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onSelect(); } },
});

function BlockRow({ id, data, said, draggable = true, depth, current, onSelect, grip, children }: { id: string; data: RowData; said: string; draggable?: boolean; depth: number; current: boolean; onSelect: () => void; grip: React.ReactNode; children: React.ReactNode }) {
  const { bind } = useRow(id, data, { disabled: !draggable });
  return (
    <div role="button" tabIndex={0} className="sfb-item" data-depth={depth} aria-current={current} aria-label={said} {...bind} {...pick(onSelect)}>
      {children}
      {grip && <span className="sfb-moves">{grip}</span>}
    </div>
  );
}

function StepRow({ id, data, said, draggable, current, onSelect, grip, children }: { id: string; data: RowData; said: string; draggable: boolean; current: boolean; onSelect: () => void; grip: React.ReactNode; children: React.ReactNode }) {
  const { bind } = useRow(id, data, { disabled: !draggable });
  return (
    <div role="button" tabIndex={0} className="sfb-step-row" aria-current={current} aria-label={said} {...bind} {...pick(onSelect)}>
      {children}
      {grip && <span className="sfb-moves">{grip}</span>}
    </div>
  );
}

function StepEnd({ id, data, children }: { id: string; data: RowData; children: React.ReactNode }) {
  const end = useEnd(id, data);
  return <div className="sfb-step-end" {...end}>{children}</div>;
}

function contentName(b: Extract<Block, { kind: "content" }>): string {
  if (b.type === "text") return (b.body ?? "").replace(/[*_[\]()]/g, "").split("\n")[0]!.slice(0, 60) || "Text";
  return CONTENT_KINDS.find((c) => c.type === b.type)?.name ?? b.type;
}

/** Where a new picture block's picture comes from. Nothing's added until there is one; Cancel adds nothing, even if one was on its way. */
function NewPicture({ ed, onPick, onClose }: { ed: Editor; onPick: (p: Picture) => void; onClose: () => void }) {
  const stopped = useRef(false);
  return (
    <div className="sfb-new-picture" role="group" aria-label="New picture">
      <PicturePicker pictures={ed.pictures} name="Picture" size="block" value={undefined} onPick={(p) => { if (!stopped.current) { onPick(p); onClose(); } }} onLost={(why) => { if (!stopped.current) ed.say(`The picture wasn't added. ${why}`); }} onRemove={onClose} onCancel={() => { stopped.current = true; onClose(); }} />
    </div>
  );
}

export function AddMenu({ wont, onField, onContent, onGroup, onPicture, priced, codes, pays }: { /** Why a form with this type in it couldn't go on the page. */ wont?: (t: FieldType) => string | undefined; onField: (t: FieldType) => void; onContent: (t: "text" | "divider" | "summary" | "review" | "coupon") => void; /** A group to put questions in. */ onGroup?: () => void; /** A picture: it asks for one first. */ onPicture?: () => void; /** Something in the form has a price, so a price summary has something to add up, and a discount code box something to take money off. */ priced?: boolean; /** There's a discount code box already; another is for another path. */ codes?: boolean; /** It takes a payment already: one per form. */ pays?: boolean }) {
  const groups = [...new Set(KINDS.map((k) => k.group))];
  const plan = usePlan();
  // Above the plan: offered with its tag, and adding one says once what it needs.
  const capOf = (t: string): Capability | null => (t === "booking" ? "booking" : t === "file" ? "files" : t === "summary" ? "summary" : null);
  const tried = (t: string) => { const c = capOf(t); if (c) plan.tried(c); };
  const tag = (t: string) => { const c = capOf(t); return c ? <PlanBadge c={c} /> : null; };
  return (
    <Menu label="Add to this step" button={<span className="sfb-add">+ Add</span>}>
      {(close) => (
        <div className="sfb-menu-cols">
          {groups.map((g) => (
            <div key={g}>
              <div className="sfb-menu-group">{g}</div>
              {KINDS.filter((k) => k.group === g && (k.type !== "payment" || (plan.payments && !pays))).map((k) => <MenuItem key={k.type} glyph={<KindIcon field={k.type} />} {...(wont?.(k.type) ? { hint: wont(k.type)! } : {})} onClick={() => { close(); tried(k.type); onField(k.type); }}>{k.name}{tag(k.type)}</MenuItem>)}
            </div>
          ))}
          <div>
            <div className="sfb-menu-group">Content</div>
            {CONTENT_KINDS.filter((c) => (c.type === "coupon" || c.type === "summary" ? priced : c.type === "image" ? onPicture : c.addable !== false)).map((c) => <MenuItem key={c.type} glyph={<KindIcon content={c.type} />} {...(c.type === "coupon" && codes ? { hint: "For another path through the form" } : {})} onClick={() => { close(); if (c.type === "image") return onPicture!(); tried(c.type); onContent(c.type as "text"); }}>{c.name}{tag(c.type)}</MenuItem>)}
            {onGroup && <MenuItem glyph={<KindIcon other="group" />} onClick={() => { close(); onGroup(); }}>Group</MenuItem>}
          </div>
        </div>
      )}
    </Menu>
  );
}

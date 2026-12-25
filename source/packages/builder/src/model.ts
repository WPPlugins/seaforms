/**
 * The builder's edits, as plain functions: each takes a document and returns a new one, so the
 * builder can undo anything and every host (the Webflow panel, the Framer plugin, the dashboard)
 * edits forms the same way. Nothing here knows about React or the network.
 *
 * A document is the form's definition, and nothing else: its logic is the Show when (`visibleWhen`)
 * and Required when (`requiredWhen`) on each question, block and step (§6.4), the same conditions an
 * AI tool or the API writes, so an edit made anywhere is the form's.
 *
 * Names (§4.10): a question's key follows its label until the form is first published, then it's
 * frozen, because answers are stored under it. The same goes for a choice's option values.
 */
import {
  addsUp, allContent, allFields, compatible, dependsOnPrice, hasPrice, isPricedField, makesPrice, keyFrom, KeyRe, madeFrom, NOTHING_FROZEN, OPTION_VALUE_MAX, optionName, optionValueFrom, placedFields, pricesFor, renameAnswer, renameInCondition, renameInText, unique,
  type Block, type Check, type Condition, type Content, type Ending, type Field, type FieldType, type FormDefinition, type Frozen, type Group, type MessageKey, type Option, type PriceFigure, type Step, type Variable,
} from "@seaforms/core";
import { kindOf, starter } from "./catalog.ts";
import { renameInExpr, renameOptionInExpr } from "./formula.ts";
import { brokenBy, comparing, eachCondition, eachFormula, eachText, multipleIn, NO_USES, readsCalculation, retypeIn, waitsFor, withoutAnswer, type Uses } from "./references.ts";

export type { Uses } from "./references.ts";

export interface Doc { def: FormDefinition }

// Names already published (§4.10) are core's, so the server's AI edits keep them the same way.
export { frozenBy, NOTHING_FROZEN, type Frozen } from "@seaforms/core";

/** A draft as the server keeps it (its definition), made into a document. */
export const fromDraft = (definition: FormDefinition): Doc => ({ def: definition });

/** The document as the server saves it: `PUT /v1/forms/{id}/draft`'s body. */
export const toDraft = (doc: Doc) => ({ definition: doc.def });

// ── Finding things ───────────────────────────────────────────────────────────
/** A block's name: a question's key, or a group's or content block's id. */
export const refOf = (b: Block): string => (b.kind === "field" ? b.key : b.id);

export interface Place { step: Step; stepIndex: number; list: Block[]; index: number; block: Block; group?: Group }

export function locate(def: FormDefinition, ref: string): Place | null {
  for (const [stepIndex, step] of def.steps.entries()) {
    for (const [index, block] of step.blocks.entries()) {
      if (refOf(block) === ref) return { step, stepIndex, list: step.blocks, index, block };
      if (block.kind === "group") {
        const i = block.blocks.findIndex((b) => refOf(b) === ref);
        if (i >= 0) return { step, stepIndex, list: block.blocks as Block[], index: i, block: block.blocks[i]!, group: block };
      }
    }
  }
  return null;
}

/** Every question, in order (core's walk). */
export const fields = (def: FormDefinition): Field[] => allFields(def);

export const field = (def: FormDefinition, key: string): Field | undefined => fields(def).find((f) => f.key === key);

/** Every name in the form's one namespace (§4.10), plus step, block, check and ending ids. */
export function names(def: FormDefinition): Set<string> {
  const out = new Set<string>();
  for (const s of def.steps) {
    out.add(s.id);
    for (const b of s.blocks) {
      out.add(refOf(b));
      if (b.kind === "field" && b.type === "choice" && b.other) out.add(`${b.key}__other`);
      if (b.kind === "group") for (const c of b.blocks) { out.add(refOf(c)); if (c.kind === "field" && c.type === "choice" && c.other) out.add(`${c.key}__other`); }
    }
  }
  for (const s of def.steps) for (const c of s.checks ?? []) out.add(c.id);   // a check's error goes by its id, beside the questions' own (§6.7)
  for (const e of def.endings) out.add(e.id);
  for (const v of def.variables ?? []) out.add(v.name);
  for (const c of def.charges ?? []) out.add(c.id);
  for (const t of ["subtotal", "total", "deposit", "balance", "tax"]) out.add(t);
  return out;
}

// ── Editing ──────────────────────────────────────────────────────────────────
export class EditError extends Error {}

/** A copy to change. A picture that loses its last use goes with it, so one undo brings both back. */
function edit(doc: Doc, change: (def: FormDefinition) => void): Doc {
  const def = structuredClone(doc.def);
  change(def);
  if (def.assets) {
    const now = pictureUses(def);
    for (const id of pictureUses(doc.def).keys()) if (!now.has(id)) delete def.assets[id];
    if (!Object.keys(def.assets).length) delete def.assets;
  }
  return { def };
}

/** Each picture that's used, by its id, and in how many places: on answers and in picture blocks. */
function pictureUses(def: FormDefinition): Map<string, number> {
  const uses = new Map<string, number>();
  const use = (id: string | undefined) => { if (id) uses.set(id, (uses.get(id) ?? 0) + 1); };
  for (const f of fields(def)) if (f.type === "choice") for (const o of f.options) use(o.asset);
  for (const c of allContent(def)) use(c.asset);
  return uses;
}

function mustFind(def: FormDefinition, ref: string): Place {
  const p = locate(def, ref);
  if (!p) throw new EditError(`There's no "${ref}" in this form.`);
  return p;
}

const stepById = (def: FormDefinition, id: string) => {
  const i = def.steps.findIndex((s) => s.id === id);
  if (i < 0) throw new EditError(`There's no step "${id}".`);
  return { step: def.steps[i]!, index: i };
};

/** Where something new goes: a step (and a group in it), and a position (default: the end). */
export interface At { step: string; group?: string; index?: number }

function listAt(def: FormDefinition, at: At): Block[] {
  const { step } = stepById(def, at.step);
  if (!at.group) return step.blocks;
  const g = step.blocks.find((b) => b.kind === "group" && b.id === at.group) as Group | undefined;
  if (!g) throw new EditError(`There's no group "${at.group}" in that step.`);
  return g.blocks as Block[];
}

const insert = <T,>(list: T[], item: T, index?: number) => list.splice(index === undefined ? list.length : Math.max(0, Math.min(index, list.length)), 0, item);

/** A new question of this type, named from its first label so it can't clash with anything, published or not. */
export function addField(doc: Doc, at: At, type: FieldType, frozen: Frozen = NOTHING_FROZEN, label = kindOf(type).label): { doc: Doc; ref: string } {
  let ref = "";
  const out = edit(doc, (def) => {
    const taken = new Set([...names(def), ...frozen.keys]);
    ref = unique(keyFrom(label), taken);
    const f = { kind: "field", key: ref, label, ...starter(type), ...(type === "checkbox" || type === "hidden" ? {} : { required: true }) } as Field;
    chargeWhatsShown(def, f);
    const list = listAt(def, at);
    // At the end of a step that takes a payment, it goes above the payment: that stays the last question (§5.7).
    const pays = type === "payment" ? -1 : list.findIndex((b) => b.kind === "group" ? b.blocks.some((c) => c.kind === "field" && c.type === "payment") : b.kind === "field" && b.type === "payment");
    insert(list, f, at.index ?? (pays < 0 ? undefined : pays));
  });
  return { doc: out, ref };
}

/**
 * A new Payment question charges what the visitor is shown: the total on a form that adds one up,
 * as every payment template does (event tickets and the landcare donation charge the total). With
 * nothing priced it starts at the catalogue's fixed amount, for the owner to change. A deposit is
 * the payment's own (§5.7), so a new payment starts without one.
 */
function chargeWhatsShown(def: FormDefinition, f: Field) {
  if (f.type === "payment" && addsUp(def)) f.amount = { from: "total" };
}

/**
 * Takes a question's prices off (its answers', a tick box's, or a quantity's price each), in one
 * edit. The question stays as it is otherwise; Undo puts them back.
 */
export function takePricesOff(doc: Doc, ref: string): Doc {
  return edit(doc, (def) => {
    const p = mustFind(def, ref);
    const f = p.block;
    if (f.kind !== "field") throw new EditError(`"${ref}" isn't a question.`);
    if (f.type === "choice") for (const o of f.options) delete o.price;
    if (f.type === "checkbox") delete f.price;
    if (f.type === "quantity" || f.type === "number") delete f.unitPrice;
  });
}

/** What the whole order has (§5.3), and the form's own currency: each one set, or taken away with undefined. */
export interface OrderPatch { currency?: string; charges?: NonNullable<FormDefinition["charges"]>; tax?: FormDefinition["tax"]; minimum?: FormDefinition["minimum"] }

export function updateOrder(doc: Doc, patch: OrderPatch): Doc {
  return edit(doc, (def) => {
    const before = def.charges ?? [];
    setProps(def, patch as Partial<FormDefinition>);
    const gone = before.filter((c) => !def.charges?.some((x) => x.id === c.id)).map((c) => c.id);
    if (gone.length) forgetPointers(def, new Set(gone));
    if (def.charges && !def.charges.length) delete def.charges;
  });
}

/** Counts a calculation in the price as its own line, or stops: then its line goes from any price summary that lists it. */
export function setCalculationPriced(doc: Doc, name: string, on: boolean): Doc {
  return edit(doc, (def) => {
    const v = def.variables?.find((x) => x.name === name);
    if (!v) return;
    if (on) { v.addToPrice = true; return; }
    delete v.addToPrice;
    forgetLines(def, new Set([name]));
  });
}

/** Takes a calculation out, with its line in any price summary that lists it. What else read it stays, and `uses` says what. */
export function deleteCalculation(doc: Doc, name: string): { doc: Doc; uses: Uses } {
  let uses = NO_USES;
  const out = edit(doc, (def) => {
    def.variables = (def.variables ?? []).filter((v) => v.name !== name);
    if (!def.variables.length) delete def.variables;
    const gone = new Set([name]);
    forgetPointers(def, gone);
    uses = brokenBy(def, gone);
  });
  return { doc: out, uses };
}

/** A line of text with a calculation's value, after the last question it waits for (at the end when it waits for none). */
export function showCalculation(doc: Doc, v: Pick<Variable, "name" | "label">): { doc: Doc; ref: string } {
  const waits = waitsFor(doc.def, v.name);
  const last = placedFields(doc.def).filter((p) => waits.has(p.field.key)).at(-1);
  const p = last && locate(doc.def, last.field.key);
  const added = addContent(doc, p ? { step: p.step.id, ...(p.group ? { group: p.group.id } : {}), index: p.index + 1 } : { step: doc.def.steps.at(-1)!.id }, "text");
  return { doc: updateContent(added.doc, added.ref, { body: `${v.label ?? "Calculation"}: {${v.name}|–}` }), ref: added.ref };   // a dash until the visitor starts
}

/** Where the form is: how its dates and prices are written, and what "today" means in it (§7.9). */
export const updateRegion = (doc: Doc, patch: { locale?: string; timezone?: string }): Doc => edit(doc, (def) => setProps(def, patch));

/**
 * The question a newsletter needs to add only people who said yes: an optional tick box, right after
 * the form's email question (at the end of the last step if it has none).
 */
export function addNewsletterOptIn(doc: Doc, frozen: Frozen = NOTHING_FROZEN): { doc: Doc; ref: string } {
  const email = [...fields(doc.def)].find((f) => f.type === "email");
  const place = email ? locate(doc.def, email.key) : null;
  const at: At = place ? { step: place.step.id, ...(place.group ? { group: place.group.id } : {}), index: place.index + 1 } : { step: doc.def.steps.at(-1)!.id };
  const added = addField(doc, at, "consent", frozen, "Newsletter");
  return updateField(added.doc, added.ref, { required: undefined, body: "Send me the occasional newsletter" }, frozen);
}

export function addContent(doc: Doc, at: At, type: Content["type"]): { doc: Doc; ref: string } {
  let ref = "";
  const out = edit(doc, (def) => {
    ref = unique(type, names(def), "-");
    const c: Content = { kind: "content", id: ref, type, ...(type === "text" ? { body: "A few words for your visitors." } : {}), ...(type === "summary" ? { summary: { lines: "all", showDeposit: true } } : {}), ...(type === "review" ? { review: { steps: "all", editLinks: true } } : {}) };
    insert(listAt(def, at), c, at.index);
  });
  return { doc: out, ref };
}

/** A picture block, with its picture: it has nothing to show without one, so it isn't added until one's chosen. */
export function addPicture(doc: Doc, at: At, picture: Picture): { doc: Doc; ref: string } {
  const added = addContent(doc, at, "image");
  return { doc: setBlockPicture(added.doc, added.ref, picture), ref: added.ref };
}

// ── Groups ───────────────────────────────────────────────────────────────────
/** A new group in a step, with one short answer to start, so it's never empty. */
export function addGroup(doc: Doc, step: string, frozen: Frozen = NOTHING_FROZEN): { doc: Doc; ref: string } {
  const added = addField(doc, { step }, "text", frozen);
  return putInGroup(added.doc, added.ref, frozen);
}

/** Puts a question or block in a group of its own, where it is; others are moved in from there. */
export function putInGroup(doc: Doc, ref: string, frozen: Frozen = NOTHING_FROZEN): { doc: Doc; ref: string } {
  let id = "";
  const out = edit(doc, (def) => {
    const p = mustFind(def, ref);
    if (p.group || p.block.kind === "group") throw new EditError("A group can't go inside another group.");
    id = unique("group", new Set([...names(def), ...frozen.keys]), "-");
    p.list[p.index] = { kind: "group", id, blocks: [p.block] };
  });
  return { doc: out, ref: id };
}

/**
 * Takes a group away and leaves what was in it, in order. What was shown by the group's rule still
 * is: each thing in it takes the rule, with its own when it has one. `lost` is whether it had words
 * of its own, which go with it.
 */
export function ungroup(doc: Doc, id: string): { doc: Doc; ref: string; lost: boolean } {
  let ref = "", lost = false;
  const out = edit(doc, (def) => {
    const p = mustFind(def, id);
    if (p.block.kind !== "group") throw new EditError(`"${id}" isn't a group.`);
    const g = p.block, when = g.visibleWhen;
    lost = !!(g.title || g.description);
    if (when) for (const b of g.blocks) b.visibleWhen = b.visibleWhen ? both(when, b.visibleWhen) : structuredClone(when);
    p.list.splice(p.index, 1, ...(g.blocks as Block[]));
    ref = refOf(g.blocks[0] as Block);
  });
  return { doc: out, ref, lost };
}

/** Two rules as one, both of which have to hold: one list when either is already a list of "all". */
function both(a: Condition, b: Condition): Condition {
  const parts = (c: Condition): Condition[] => ("all" in c ? c.all : [c]);
  return { all: structuredClone([...parts(a), ...parts(b)]) };
}

/** Whether a key still follows its label: it's the label's slug, or that slug made unique. */
const followsLabel = (key: string, label: string) => madeFrom(key, keyFrom(label));
const valueFollows = (value: string, label: string) => madeFrom(value, optionValueFrom(label), "-", OPTION_VALUE_MAX);

function setProps<T extends object>(target: T, patch: Partial<T>) {
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete (target as Record<string, unknown>)[k];
    else (target as Record<string, unknown>)[k] = v;
  }
}

/**
 * Swaps a key in every place the definition names it: conditions (its "Something else" text too),
 * formulas, checks, the billing email, price summaries and {tokens} in text.
 */
function renameKey(def: FormDefinition, from: string, to: string) {
  eachCondition(def, (site) => site.set(renameInCondition(site.when, from, to)));
  eachFormula(def, (f) => f.set(renameInExpr(f.expr, from, to)));
  for (const s of def.steps) for (const c of s.checks ?? []) if (c.fields) c.fields = c.fields.map((k) => (k === from ? to : k));
  for (const f of fields(def)) if (f.type === "payment" && f.receiptEmailField === from) f.receiptEmailField = to;
  for (const s of summaries(def)) if (s.lines !== "all") s.lines = s.lines.map((k) => (k === from ? to : k));
  // Tokens in text ({name}, {name|there}, {name__first}, {topic__other}).
  eachText(def, (t) => renameInText(t, from, to));
}

/** The form's price summaries: each block's, and the one beside the form. */
function summaries(def: FormDefinition): NonNullable<Content["summary"]>[] {
  return [...allContent(def).map((c) => c.summary), def.presentation.summary].filter((s) => s !== undefined);
}

/**
 * Takes out what pointed at something that's gone and did nothing else, so removing it changes
 * nothing for visitors: a check's pointer at the question, its line in a price summary, and a step in a review of answers.
 */
function forgetPointers(def: FormDefinition, gone: ReadonlySet<string>) {
  for (const s of def.steps) for (const c of s.checks ?? []) if (c.fields) {
    const left = c.fields.filter((k) => !gone.has(k));
    if (left.length) c.fields = left; else delete c.fields;
  }
  forgetLines(def, gone);
  for (const s of def.steps) for (const b of s.blocks) for (const c of b.kind === "group" ? b.blocks : [b]) {
    if (c.kind === "content" && c.review && c.review.steps !== "all") c.review.steps = c.review.steps.filter((id) => !gone.has(id));
  }
}

/** Takes these lines out of every price summary that lists them. One left with none of its own would hide the total too, so it's back to showing them all. */
function forgetLines(def: FormDefinition, gone: ReadonlySet<string>) {
  for (const s of summaries(def)) if (s.lines !== "all" && s.lines.some((l) => gone.has(l))) {
    const left = s.lines.filter((l) => !gone.has(l));
    s.lines = left.length ? left : "all";
  }
}

/** The chosen billing email is gone or no longer an email: back to the form's first one (§5.7). */
function forgetBillingEmail(def: FormDefinition, gone: ReadonlySet<string>) {
  for (const f of fields(def)) if (f.type === "payment" && f.receiptEmailField && gone.has(f.receiptEmailField)) delete f.receiptEmailField;
}

export type FieldPatch = Partial<Omit<Field, "kind" | "type">> & Record<string, unknown>;

/**
 * Changes a question. A new label renames its key too while the key still follows the label and
 * nothing has been published under it. A key set by hand is checked and kept. Returns the
 * question's key afterwards, which the builder's selection follows.
 *
 * Switching "More than one" on or off turns the comparisons on its answers into the ones that mean
 * the same ("is" and "includes"). Turning "Something else" off leaves the rules that read it for
 * the owner to change, and `uses` says which.
 */
export function updateField(doc: Doc, ref: string, patch: FieldPatch, frozen: Frozen = NOTHING_FROZEN): { doc: Doc; ref: string; uses: Uses } {
  let next = ref, uses = NO_USES;
  const out = edit(doc, (def) => {
    const p = mustFind(def, ref);
    if (p.block.kind !== "field") throw new EditError(`"${ref}" isn't a question.`);
    const f = p.block;
    const { key: wanted, ...rest } = patch;
    let key = f.key;
    if (!frozen.keys.has(f.key)) {
      const taken = names(def); taken.delete(f.key);
      for (const k of frozen.keys) taken.add(k);
      if (typeof wanted === "string" && wanted !== f.key) {
        if (!KeyRe.test(wanted)) throw new EditError("A key is lower-case letters, numbers and underscores, and starts with a letter.");
        if (taken.has(wanted)) throw new EditError(`"${wanted}" is already used in this form.`);
        key = wanted;
      } else if (typeof rest.label === "string" && rest.label.trim() && (!f.label.trim() || followsLabel(f.key, f.label))) {
        // A label cleared and typed again still names the key (it can't be told from one set by hand then).
        key = unique(keyFrom(rest.label), taken);
      }
    }
    const wasMultiple = f.type === "choice" && !!f.multiple, hadOther = f.type === "choice" && !!f.other;
    setProps(f as Record<string, unknown>, rest);
    if (f.type === "choice" && !!f.multiple !== wasMultiple) {
      const multiple = !!f.multiple;
      eachCondition(def, (site) => site.set(multipleIn(site.when, f.key, multiple)));
      if (f.default !== undefined) f.default = multiple ? (Array.isArray(f.default) ? f.default : [f.default]) : Array.isArray(f.default) ? f.default[0] : f.default;
      if (f.default === undefined) delete f.default;
    }
    if (f.type === "choice" && hadOther && !f.other) uses = brokenBy(def, new Set([f.key]));
    if (key !== f.key) {
      const from = f.key;
      f.key = key;
      next = key;
      renameKey(def, from, key);
    }
  });
  return { doc: out, ref: next, uses };
}

const BASE: (keyof Field | "labelHidden")[] = ["label", "labelHidden", "dataLabel", "help", "required", "requiredWhen", "visibleWhen", "width", "intro", "readOnly", "prefill", "messages"];
const TEXTY = new Set<FieldType>(["text", "textarea", "email", "url", "phone"]);
/** What a link can't fill in: the visitor's own yes, their files, a time to book, a payment; a Hidden question has its own setting for it. */
export const NO_PREFILL: ReadonlySet<FieldType> = new Set<FieldType>(["consent", "file", "booking", "payment", "hidden"]);

/**
 * Makes a question another type. Shared settings (label, help, required, its Show when and Required
 * when, width) carry over; the rest starts fresh. A published key stays only between types whose answers mean the same thing
 * (§4.10); otherwise the question gets a new key, so old answers never mix with new ones.
 *
 * Rules on it follow: a comparison that still makes sense is converted (a choice that becomes a
 * text box compares its answers' words), and the rest stay for the owner to change; `uses` says
 * which those are, and `converted` how many were changed to fit. `unlinked`: it was filled in from a
 * link, which the new kind can't be, and `unlocked`: visitors couldn't change it, and now can.
 */
export function changeType(doc: Doc, ref: string, type: FieldType, frozen: Frozen = NOTHING_FROZEN): { doc: Doc; ref: string; uses: Uses; converted: number; unlinked: boolean; unlocked: boolean } {
  let next = ref, uses = NO_USES, converted = 0, unlinked = false, unlocked = false;
  const out = edit(doc, (def) => {
    const p = mustFind(def, ref);
    if (p.block.kind !== "field") throw new EditError(`"${ref}" isn't a question.`);
    const old = p.block;
    if (old.type === type) return;
    let key = old.key;
    if (frozen.keys.has(old.key) && !compatible(old.type, type)) key = unique(keyFrom(old.label), new Set([...names(def), ...frozen.keys]));
    const carried = Object.fromEntries(BASE.map((k) => [k, (old as Partial<Record<typeof k, unknown>>)[k]]).filter(([, v]) => v !== undefined));
    const fresh = { kind: "field", key, ...carried, ...starter(type) } as Field;
    if (TEXTY.has(type) && TEXTY.has(old.type) && "placeholder" in old && old.placeholder) (fresh as { placeholder?: string }).placeholder = old.placeholder;
    if (type === "checkbox" || type === "consent" || type === "hidden") delete (fresh as { labelHidden?: boolean }).labelHidden;   // the words beside the box are what's agreed to
    // Nobody sees a Hidden question, so nobody could answer it: a Required when could stop the form being sent.
    if (type === "hidden") for (const k of ["required", "requiredWhen"] as const) delete (fresh as Partial<Field>)[k];
    if (NO_PREFILL.has(type) && fresh.prefill) { delete fresh.prefill; unlinked = true; }
    // "Visitors can't change it" keeps an answer a link fills in; with no link left, it would lock an empty box.
    if (!fresh.prefill && fresh.readOnly) { delete fresh.readOnly; unlocked = type !== "hidden"; }
    p.list[p.index] = fresh;
    chargeWhatsShown(def, fresh);
    if (old.type === "email") forgetBillingEmail(def, new Set([old.key]));
    eachCondition(def, (site) => {
      const c = retypeIn(site.when, old, { ...fresh, key: old.key } as Field);
      if (JSON.stringify(c) !== JSON.stringify(site.when)) { site.set(c); converted++; }
    });
    if (key !== old.key) { renameKey(def, old.key, key); next = key; }
    uses = brokenBy(def, new Set([key]));
  });
  return { doc: out, ref: next, uses, converted, unlinked, unlocked };
}

// ── Pictures ─────────────────────────────────────────────────────────────────
/** A picture as it was added: where it is and its size, which holds its room on the page. */
export interface Picture { url: string; width: number; height: number }

/**
 * Puts a picture on something. Replacing one that's used nowhere else keeps its name and its
 * description; one used elsewhere is left alone there.
 */
function putPicture(def: FormDefinition, on: { asset?: string }, picture: Picture) {
  const had = on.asset ? def.assets?.[on.asset] : undefined;
  if (had && pictureUses(def).get(had.id) === 1) { Object.assign(had, picture); return; }
  const assets = (def.assets ??= {});
  const id = unique("picture", new Set(Object.keys(assets)), "-");
  assets[id] = { id, ...picture, alt: "" };
  on.asset = id;
}

/** Gives an answer a picture, or takes it off. The answer is named by its value: its place may have changed while the picture was sent. */
export function setOptionPicture(doc: Doc, ref: string, value: string, picture: Picture | undefined): Doc {
  return edit(doc, (def) => {
    const o = choice(def, ref).options.find((x) => x.value === value);
    if (!o) throw new EditError("That answer isn't there any more, so its picture wasn't added.");
    if (picture) putPicture(def, o, picture); else delete o.asset;
  });
}

export function setBlockPicture(doc: Doc, ref: string, picture: Picture | undefined): Doc {
  return edit(doc, (def) => {
    const p = mustFind(def, ref);
    if (p.block.kind !== "content") throw new EditError(`"${ref}" isn't a picture.`);
    if (picture) putPicture(def, p.block, picture); else delete p.block.asset;
  });
}

/** What's in a picture, for people who can't see it. */
export function describePicture(doc: Doc, id: string, alt: string): Doc {
  return edit(doc, (def) => { const a = def.assets?.[id]; if (a) a.alt = alt; });
}

/** Changes a content block, or a group's own words and width. */
export function updateContent(doc: Doc, ref: string, patch: Partial<Omit<Content, "kind" | "id">> | Partial<Pick<Group, "title" | "description" | "width">>): Doc {
  return edit(doc, (def) => {
    const p = mustFind(def, ref);
    if (p.block.kind === "field") throw new EditError(`"${ref}" is a question.`);
    setProps(p.block as Record<string, unknown>, patch as Record<string, unknown>);
  });
}

/**
 * Moves a block up (-1) or down (+1). Past the top or bottom of its step it goes to the end of the
 * step before or the start of the step after, so the arrows walk it through the whole form.
 */
export function moveBlock(doc: Doc, ref: string, delta: -1 | 1): Doc {
  return edit(doc, (def) => {
    const p = mustFind(def, ref);
    const to = p.index + delta;
    if (to >= 0 && to < p.list.length) { const [b] = p.list.splice(p.index, 1); p.list.splice(to, 0, b!); return; }
    if (p.group) return;   // inside a group: stays in the group
    const target = def.steps[p.stepIndex + delta];
    if (!target || p.list.length === 1) return;   // never leave a step empty
    const [b] = p.list.splice(p.index, 1);
    if (delta < 0) target.blocks.push(b!); else target.blocks.unshift(b!);
  });
}

/** Moves a block to a step (and position); never empties the step it leaves. A group goes with its last question, as when that's deleted. */
export function moveBlockTo(doc: Doc, ref: string, at: At): Doc {
  return edit(doc, (def) => {
    const p = mustFind(def, ref);
    const dest = listAt(def, at);
    const emptiesGroup = !!p.group && p.list.length === 1 && dest !== p.list;
    if (dest !== p.list && p.list.length === 1 && (!p.group || (p.step.blocks.length === 1 && dest !== p.step.blocks))) throw new EditError("That would leave its step empty. Add something else to the step first, or delete the step.");
    if (p.block.kind === "group" && at.group) throw new EditError("A group can't go inside another group.");
    const [b] = p.list.splice(p.index, 1);
    insert(dest, b!, at.index);
    if (emptiesGroup) p.step.blocks.splice(p.step.blocks.indexOf(p.group!), 1);
  });
}

/**
 * A copy, right after it, with names of its own and without its own rule. A group's copy is whole:
 * what's in it keeps its rules, texts and formulas, and those about something else in the group are
 * about the copy of it.
 */
export function duplicateBlock(doc: Doc, ref: string, frozen: Frozen = NOTHING_FROZEN): { doc: Doc; ref: string } {
  let next = ref;
  const out = edit(doc, (def) => {
    const p = mustFind(def, ref);
    const taken = new Set([...names(def), ...frozen.keys]);
    const copy = structuredClone(p.block);
    const keys: [from: string, to: string][] = [];
    const rename = (b: Block) => {
      if (b.kind === "field") { const from = b.key; b.key = unique(keyFrom(b.label), taken); taken.add(b.key); keys.push([from, b.key]); }
      else { b.id = unique(b.id.replace(/-\d+$/, ""), taken, "-"); taken.add(b.id); if (b.kind === "group") b.blocks.forEach((c) => rename(c as Block)); }
    };
    rename(copy);
    next = refOf(copy);
    delete copy.visibleWhen;
    if (copy.kind === "field") delete copy.requiredWhen;
    // Only the copy is read here: a name in it is new to the form, so none is renamed twice.
    const own = { ...def, steps: [{ id: "copy", blocks: [copy] }], endings: [], presentation: { labels: {} }, charges: undefined, variables: undefined, tax: undefined, minimum: undefined } as unknown as FormDefinition;
    if (copy.kind === "group") for (const [from, to] of keys) renameKey(own, from, to);
    p.list.splice(p.index + 1, 0, copy);
  });
  return { doc: out, ref: next };
}

/** Names inside a block: its own, and its children's in a group. */
const namesIn = (b: Block): string[] => [refOf(b), ...(b.kind === "group" ? b.blocks.map((c) => refOf(c as Block)) : [])];

/**
 * What deleting something leaves to change: the rules, thank-yous, charges, price lines,
 * calculations and checks that read what's gone. They stay as they were (dropping them would
 * change who sees what, or what they pay), marked until the owner changes them.
 */
export interface Removed { doc: Doc; uses: Uses; stepRemoved?: string }

/** What compares this question's answers, or this one answer: what removing it, or making the question another kind, may leave to change. */
export const answersUsed = (doc: Doc, key: string, value?: string): Uses => comparing(doc.def, key, value);

/**
 * Deletes a block, with its own Show when and Required when. A step left empty goes too, unless
 * it's the form's only step: a form always keeps at least one question. Whatever else read it
 * stays, and `uses` says what.
 */
export function deleteBlock(doc: Doc, ref: string): Removed {
  let stepRemoved: string | undefined, uses = NO_USES;
  const out = edit(doc, (def) => {
    const p = mustFind(def, ref);
    const gone = new Set(namesIn(p.block));
    if (p.group && p.list.length === 1) { gone.add(p.group.id); }
    const stepEmpties = (p.group ? p.step.blocks.length === 1 && p.list.length === 1 : p.list.length === 1);
    if (stepEmpties && def.steps.length === 1) throw new EditError("A form needs at least one question.");
    if (p.group && p.list.length === 1) p.step.blocks.splice(p.step.blocks.indexOf(p.group), 1);
    else p.list.splice(p.index, 1);
    if (p.step.blocks.length === 0) { def.steps.splice(p.stepIndex, 1); gone.add(p.step.id); stepRemoved = p.step.id; }
    forgetBillingEmail(def, gone);
    forgetPointers(def, gone);
    uses = brokenBy(def, gone);
  });
  return { doc: out, uses, ...(stepRemoved ? { stepRemoved } : {}) };
}

// ── Choices ──────────────────────────────────────────────────────────────────
function choice(def: FormDefinition, ref: string) {
  const p = mustFind(def, ref);
  if (p.block.kind !== "field" || p.block.type !== "choice") throw new EditError(`"${ref}" isn't a choice.`);
  return p.block;
}

/** Swaps an option value everywhere it's compared: rules, thank-yous, prices, calculations, checks and formulas. */
function renameValue(def: FormDefinition, key: string, from: string, to: string) {
  eachFormula(def, (f) => f.set(renameOptionInExpr(f.expr, key, from, to)));
  eachCondition(def, (site) => site.set(renameAnswer(site.when, key, from, to)));
}

export function addOption(doc: Doc, ref: string, label?: string): Doc {
  return edit(doc, (def) => {
    const f = choice(def, ref);
    const text = label ?? `Option ${f.options.length + 1}`;
    f.options.push({ value: unique(optionValueFrom(text), new Set(f.options.map((o) => o.value)), "-", OPTION_VALUE_MAX), label: text });
  });
}

/** Changes an option. Its value follows the label until it's published; rules on it follow too. */
export function updateOption(doc: Doc, ref: string, index: number, patch: Partial<Option>, frozen: Frozen = NOTHING_FROZEN): Doc {
  return edit(doc, (def) => {
    const f = choice(def, ref);
    const o = f.options[index];
    if (!o) throw new EditError("There's no such option.");
    const before = o.value;
    const { value: _never, ...rest } = patch;
    if (typeof rest.label === "string" && rest.label.trim() && !frozen.options.has(optionName(f.key, o.value)) && valueFollows(o.value, o.label)) {
      const taken = new Set(f.options.map((x) => x.value)); taken.delete(o.value);
      o.value = unique(optionValueFrom(rest.label), taken, "-", OPTION_VALUE_MAX);
    }
    setProps(o as Record<string, unknown>, rest as Record<string, unknown>);
    if (o.value !== before) {
      if (Array.isArray(f.default)) f.default = f.default.map((v) => (v === before ? o.value : v));
      else if (f.default === before) f.default = o.value;
      renameValue(def, f.key, before, o.value);
    }
  });
}

/** Moves an answer from one place to another (dragged in the inspector); `to` is where it ends up. */
export function moveOptionTo(doc: Doc, ref: string, from: number, to: number): Doc {
  return edit(doc, (def) => {
    const f = choice(def, ref);
    if (from < 0 || from >= f.options.length) return;
    const at = Math.max(0, Math.min(to, f.options.length - 1));
    if (at === from) return;
    const [o] = f.options.splice(from, 1);
    f.options.splice(at, 0, o!);
  });
}

export function moveOption(doc: Doc, ref: string, index: number, delta: -1 | 1): Doc {
  return edit(doc, (def) => {
    const f = choice(def, ref);
    const to = index + delta;
    if (to < 0 || to >= f.options.length) return;
    const [o] = f.options.splice(index, 1);
    f.options.splice(to, 0, o!);
  });
}

/**
 * Removes an answer. Comparisons with it that mean the same without it are rewritten to say so
 * ("is not Press" becomes "is answered": nobody can pick Press now), and a Show when that's now
 * always true goes. One that can't come true any more ("is Press") stays as it was, for the owner
 * to point at another answer; `uses` says which, and `changed` how many were rewritten.
 */
export function removeOption(doc: Doc, ref: string, index: number): { doc: Doc; uses: Uses; changed: number } {
  let uses = NO_USES, changed = 0;
  const out = edit(doc, (def) => {
    const f = choice(def, ref);
    if (f.options.length === 1) throw new EditError("A choice needs at least one answer.");
    const [o] = f.options.splice(index, 1);
    if (!o) throw new EditError("There's no such answer.");
    if (Array.isArray(f.default)) f.default = f.default.filter((v) => v !== o.value);
    if (f.default === o.value || (Array.isArray(f.default) && !f.default.length)) delete f.default;
    eachCondition(def, (site) => {
      const r = withoutAnswer(site.when, f.key, o.value);
      if (r.always) { if (site.optional) { site.set(undefined); changed++; } return; }   // always true now: where none means always, it goes
      if (r.never) return;   // can't come true any more: stays as it was, to be changed
      if (JSON.stringify(r.c) !== JSON.stringify(site.when)) { site.set(r.c); changed++; }
    });
    uses = comparing(def, f.key, o.value);   // what still compares it: each of those can't come true any more
  });
  return { doc: out, uses, changed };
}

// ── Steps ────────────────────────────────────────────────────────────────────
/** A new step after `after` (default: the last), with one question to start, so it's never empty. */
export function addStep(doc: Doc, after?: string, frozen: Frozen = NOTHING_FROZEN): { doc: Doc; step: string; ref: string } {
  let step = "", ref = "";
  const out = edit(doc, (def) => {
    const taken = new Set([...names(def), ...frozen.keys]);
    step = unique("step", taken, "-");
    taken.add(step);
    ref = unique(keyFrom(kindOf("text").label), taken);
    const at = after ? def.steps.findIndex((s) => s.id === after) + 1 : def.steps.length;
    def.steps.splice(at <= 0 ? def.steps.length : at, 0, { id: step, title: "New step", blocks: [{ kind: "field", key: ref, label: kindOf("text").label, type: "text", required: true }] });
  });
  return { doc: out, step, ref };
}

export function updateStep(doc: Doc, id: string, patch: Partial<Pick<Step, "title" | "description" | "nextLabel">>): Doc {
  return edit(doc, (def) => setProps(stepById(def, id).step, patch));
}

/** Moves a step so it ends up at index `to` (dragged in the outline). */
export function moveStepTo(doc: Doc, id: string, to: number): Doc {
  return edit(doc, (def) => {
    const { index } = stepById(def, id);
    const at = Math.max(0, Math.min(to, def.steps.length - 1));
    if (at === index) return;
    const [s] = def.steps.splice(index, 1);
    def.steps.splice(at, 0, s!);
  });
}

export function moveStep(doc: Doc, id: string, delta: -1 | 1): Doc {
  return edit(doc, (def) => {
    const { index } = stepById(def, id);
    const to = index + delta;
    if (to < 0 || to >= def.steps.length) return;
    const [s] = def.steps.splice(index, 1);
    def.steps.splice(to, 0, s!);
  });
}

export function deleteStep(doc: Doc, id: string): Removed {
  let uses = NO_USES;
  const out = edit(doc, (def) => {
    const { step, index } = stepById(def, id);
    if (def.steps.length === 1) throw new EditError("A form needs at least one step.");
    def.steps.splice(index, 1);
    const gone = new Set([id, ...step.blocks.flatMap(namesIn)]);
    forgetBillingEmail(def, gone);
    forgetPointers(def, gone);
    uses = brokenBy(def, gone);
  });
  return { doc: out, uses };
}

/** A new check on a step, once it's whole: what has to be so, and what to say when it isn't. Its id is also its error's name, so it can't be a question's. */
export function addCheck(doc: Doc, step: string, check: Omit<Check, "id">, frozen: Frozen = NOTHING_FROZEN): { doc: Doc; id: string } {
  let id = "";
  const out = edit(doc, (def) => {
    const s = stepById(def, step).step;
    id = unique("check", new Set([...names(def), ...frozen.keys]), "-");
    (s.checks ??= []).push({ id, ...check });
  });
  return { doc: out, id };
}

/** Changes a step's check: its message, when it passes, when it applies, or the questions it marks. */
export function updateCheck(doc: Doc, step: string, id: string, patch: Partial<Omit<Check, "id">>): Doc {
  return edit(doc, (def) => {
    const c = stepById(def, step).step.checks?.find((x) => x.id === id);
    if (!c) throw new EditError(`There's no check "${id}" on that step.`);
    setProps(c, patch);
  });
}

export function deleteCheck(doc: Doc, step: string, id: string): Doc {
  return edit(doc, (def) => {
    const s = stepById(def, step).step;
    const left = (s.checks ?? []).filter((c) => c.id !== id);
    if (left.length) s.checks = left; else delete s.checks;
  });
}

// ── Endings, presentation, logic ─────────────────────────────────────────────
export function updateEnding(doc: Doc, id: string, patch: Partial<Omit<Ending, "id">>): Doc {
  return edit(doc, (def) => {
    const e = def.endings.find((x) => x.id === id);
    if (!e) throw new EditError(`There's no ending "${id}".`);
    setProps(e, patch);
  });
}

export function addEnding(doc: Doc, when: Condition): { doc: Doc; id: string } {
  let id = "";
  const out = edit(doc, (def) => {
    id = unique("thanks", names(def), "-");
    // Endings are checked in order and the last one has no condition, so a new one goes first.
    def.endings.unshift({ id, when, title: "Thanks!" });
  });
  return { doc: out, id };
}

/** Moves a thank-you to another place. The first one that fits is shown, so the last, for everyone else, stays last. */
export function moveEndingTo(doc: Doc, id: string, to: number): Doc {
  return edit(doc, (def) => {
    const from = def.endings.findIndex((e) => e.id === id), last = def.endings.length - 1;
    if (from < 0) throw new EditError(`There's no ending "${id}".`);
    const at = Math.max(0, Math.min(to, last - 1));
    if (from === last || at === from) return;
    const [e] = def.endings.splice(from, 1);
    def.endings.splice(at, 0, e!);
  });
}

/** Moves a thank-you one up (-1) or down (+1). */
export const moveEnding = (doc: Doc, id: string, delta: -1 | 1): Doc => moveEndingTo(doc, id, doc.def.endings.findIndex((e) => e.id === id) + delta);

export function deleteEnding(doc: Doc, id: string): Doc {
  return edit(doc, (def) => {
    if (def.endings.length === 1) throw new EditError("A form needs a thank-you.");
    def.endings = def.endings.filter((e) => e.id !== id);
    if (def.endings.every((e) => e.when)) delete def.endings[def.endings.length - 1]!.when;
  });
}

type Presentation = FormDefinition["presentation"];
export interface PresentationPatch extends Partial<Omit<Presentation, "progress" | "labels">> { progress?: Partial<Presentation["progress"]>; labels?: Partial<Presentation["labels"]> }

export function updatePresentation(doc: Doc, patch: PresentationPatch): Doc {
  return edit(doc, (def) => {
    const { progress, labels, ...rest } = patch;
    setProps(def.presentation, rest as Partial<Presentation>);
    if (progress) setProps(def.presentation.progress, progress);
    if (labels) setProps(def.presentation.labels, labels as Partial<Presentation["labels"]>);
  });
}

/** One of the form's own messages, in the owner's words; undefined goes back to ours. */
export function setMessage(doc: Doc, key: MessageKey, words: string | undefined): Doc {
  return edit(doc, (def) => {
    const { [key]: _, ...rest } = def.messages ?? {};
    const next = words === undefined ? rest : { ...def.messages, [key]: words };
    if (Object.keys(next).length) def.messages = next; else delete def.messages;
  });
}

/** What a Show when is on: a question or block by its name, or a step. A step and a question may share a name. */
export type On = string | { step: string };

function shownThing(def: FormDefinition, on: On): Step | Block | undefined {
  return typeof on === "string" ? locate(def, on)?.block : def.steps.find((s) => s.id === on.step);
}

/** When a question, block or step shows (its `visibleWhen`); undefined: always. */
export const showWhen = (doc: Doc, on: On): Condition | undefined => shownThing(doc.def, on)?.visibleWhen;
/** When a question is required on a condition (its `requiredWhen`). */
export const requireWhen = (doc: Doc, ref: string): Condition | undefined => {
  const b = locate(doc.def, ref)?.block;
  return b?.kind === "field" ? b.requiredWhen : undefined;
};

/** Sets (or clears, with undefined) when a question, block or step shows. */
export function setShowWhen(doc: Doc, on: On, when: Condition | undefined): Doc {
  return edit(doc, (def) => {
    const t = shownThing(def, on);
    if (!t) throw new EditError(`There's no "${typeof on === "string" ? on : on.step}" in this form.`);
    if (when) t.visibleWhen = when; else delete t.visibleWhen;
  });
}

/** Sets (or clears, with undefined) when a question is required. */
export function setRequireWhen(doc: Doc, ref: string, when: Condition | undefined): Doc {
  return edit(doc, (def) => {
    const p = mustFind(def, ref);
    if (p.block.kind !== "field") throw new EditError(`"${ref}" isn't a question.`);
    if (when) p.block.requiredWhen = when; else delete p.block.requiredWhen;
  });
}

/** The questions a condition on this may read: those before it in the form (a later answer isn't known yet); null is the end of the form. */
export function questionsBefore(def: FormDefinition, on: On | null): Field[] {
  const out: Field[] = [];
  const ref = typeof on === "string" ? on : null;
  for (const s of def.steps) {
    if (on && typeof on === "object" && s.id === on.step) return out;
    for (const b of s.blocks) {
      if (refOf(b) === ref) return out;
      if (b.kind === "field" && b.type !== "payment") out.push(b);
      if (b.kind === "group") for (const c of b.blocks) { if (refOf(c as Block) === ref) return out; if (c.kind === "field" && c.type !== "payment") out.push(c); }
    }
  }
  return out;
}

/**
 * The questions a Required when may read: those before it, and any other on its own step, as a step
 * is checked when it's left (the publish checker allows the same, §6.2).
 */
export function questionsForRequired(def: FormDefinition, key: string): Field[] {
  const p = locate(def, key);
  const here = p ? p.step.blocks.flatMap((b) => (b.kind === "group" ? b.blocks : [b])).filter((b): b is Field => b.kind === "field" && b.type !== "payment" && b.key !== key) : [];
  const before = questionsBefore(def, key);
  return [...before, ...here.filter((f) => !before.includes(f))];
}

/** What a condition may compare, in the order it's offered. */
export interface Comparable { questions: Field[]; calculations: Variable[]; prices: PriceFigure[] }

/** What a condition is on: a question, block or step's Show when, a question's Required when, a step's check, a charge or discount, a calculation, or anything read once the form is filled in (a thank-you, an alert). */
export type ConditionAt = { shows: On } | { requires: string } | { check: string } | { calculation: string } | "charge" | "end";

/**
 * Why a form with this type in it couldn't go on the page, for the menus that offer it: a form takes
 * one payment or books one time (core's checker). `except`: the question being changed into it.
 */
export function wontPublish(def: FormDefinition, type: FieldType, except?: string): string | undefined {
  if (type !== "payment" && type !== "booking") return undefined;
  const others = [...fields(def)].filter((f) => f.key !== except).map((f) => f.type as FieldType);
  if (others.includes(type)) return type === "payment" ? "This form takes a payment already, and it can take one" : "This form books a time already, and it can book one";
  if (type === "payment" && others.includes("booking")) return "Can’t go on the page with a booking yet";
  if (type === "booking" && others.includes("payment")) return "Can’t go on the page with a payment yet";
  return undefined;
}

/**
 * What a condition here may compare: questions, the calculations that only wait for those, and the
 * price where it's known and the condition wouldn't change it (core's `pricesFor`, the checker's rule).
 */
export function comparable(def: FormDefinition, at: ConditionAt): Comparable {
  const all = def.variables ?? [];
  if (at === "charge" || (typeof at === "object" && "calculation" in at)) {
    const onPrice = dependsOnPrice(def);
    const own = typeof at === "object" ? at.calculation : undefined;
    const others = all.filter((v) => v.name !== own && !(own && readsCalculation(def, v.name, own)));
    // A calculation that nothing in the price reads can itself read the price: it isn't deciding what it compares.
    if (own && hasPrice(def) && !makesPrice(def, own)) return { questions: questionsBefore(def, null), calculations: others, prices: pricesFor(def, "after") };
    return { questions: questionsForCharge(def), calculations: others.filter((v) => !onPrice.field(v.name)), prices: [] };
  }
  if (at === "end") return { questions: questionsBefore(def, null), calculations: all, prices: pricesFor(def, "after") };
  if ("check" in at) {
    const next = def.steps[def.steps.findIndex((s) => s.id === at.check) + 1];
    const questions = questionsBefore(def, next ? { step: next.id } : null);
    return { questions, calculations: knownFrom(def, questions), prices: pricesFor(def, "after") };
  }
  const questions = "requires" in at ? questionsForRequired(def, at.requires) : questionsBefore(def, at.shows);
  const prices = pricesFor(def, "requires" in at ? { block: at.requires, required: true } : typeof at.shows === "string" ? { block: at.shows } : at.shows);
  // Where comparing the price would change it, so would a calculation that hangs on it.
  const onPrice = prices.length ? null : dependsOnPrice(def);
  return { questions, calculations: knownFrom(def, questions).filter((v) => !onPrice?.field(v.name)), prices };
}

/** The calculations that only wait for these questions. */
function knownFrom(def: FormDefinition, questions: Field[]): Variable[] {
  const known = new Set(questions.map((f) => f.key));
  return (def.variables ?? []).filter((v) => [...waitsFor(def, v.name)].every((k) => known.has(k)));
}

/** The questions a charge or discount may read: any in the form, except one that itself hangs on the price. */
export function questionsForCharge(def: FormDefinition): Field[] {
  const onPrice = dependsOnPrice(def);
  return questionsBefore(def, null).filter((f) => !onPrice.field(f.key));
}

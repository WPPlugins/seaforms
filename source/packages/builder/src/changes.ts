/**
 * How many things differ between what's on the page and the draft: each step's own settings, each
 * question or block, each thank-you, and the form's settings count once. The builder says
 * "3 changes not on the page" from this. Something added or taken out is one change: the step it's in
 * hasn't been put in a new order by it, and its picture is part of it.
 */
import { canonicalJson, type Block, type FormDefinition } from "@seaforms/core";
import { refOf } from "./model.ts";

const refsIn = (def: FormDefinition): Set<string> => new Set(def.steps.flatMap((st) => st.blocks.flatMap((b) => [refOf(b), ...(b.kind === "group" ? b.blocks.map((c) => refOf(c as Block)) : [])])));

/** The pictures this shows: its own, and its answers'. */
const pictures = (b: object, def: FormDefinition) => {
  const { asset, options } = b as { asset?: string; options?: { asset?: string }[] };
  return [asset, ...(options ?? []).map((o) => o.asset)].map((a) => (a ? def.assets?.[a] : undefined)).filter(Boolean);
};

/** `both`: what's on the page and in the draft, so an order is only about those. */
function units(def: FormDefinition, both: (ref: string) => boolean): Map<string, string> {
  const out = new Map<string, string>();
  // Canonical (sorted keys): the server hands back a published revision with its properties in the schema's order.
  const put = (k: string, v: unknown) => out.set(k, canonicalJson(v));
  def.steps.forEach((s, i) => {
    const { blocks, ...own } = s;
    // A step's order and its blocks' order count once each, however far something moved.
    put(`step:${s.id}`, { ...own, at: i, order: blocks.map(refOf).filter(both) });
    for (const b of blocks) {
      if (b.kind === "group") {
        const { blocks: inner, ...g } = b;
        put(`block:${b.id}`, { ...g, order: inner.map((c) => refOf(c as Block)).filter(both) });
        for (const c of inner) put(`block:${refOf(c as Block)}`, [c, pictures(c, def)]);
      } else put(`block:${refOf(b)}`, [b, pictures(b, def)]);
    }
  });
  def.endings.forEach((e, i) => put(`ending:${e.id}`, { ...e, at: i }));
  const { steps: _s, endings: _e, revision: _r, hash: _h, features: _f, $schema: _x, id: _id, assets: _p, ...settings } = def;
  put("settings", settings);
  return out;
}

export function changesBetween(onPage: FormDefinition | null | undefined, draft: FormDefinition): number {
  if (!onPage) return 0;
  const was = refsIn(onPage), is = refsIn(draft), both = (ref: string) => was.has(ref) && is.has(ref);
  const a = units(onPage, both), b = units(draft, both);
  let n = 0;
  for (const [k, v] of b) if (a.get(k) !== v) n++;
  for (const k of a.keys()) if (!b.has(k)) n++;
  return n;
}

/**
 * What a form works out from someone's answers, as the people it's for read it: the price line by
 * line with its tax, total, deposit and balance (§5.4), and the calculations (§6.6). Defined once, so
 * the alert, the thank-you, chat, the panel, the CSV and the sheet name and format them the same way.
 */
import { ID_HEADER, questionHeaders, SUBMITTED_HEADER } from "./destinations.ts";
import type { Answers, Evaluation, PriceBreakdown } from "./engine.ts";
import { currencyDecimals } from "./keys.ts";
import { depositOf, isPricedField } from "./money.ts";
import { NEUTRAL_LOCALE } from "./region.ts";
import type { FormDefinition } from "./schema.ts";
import { fillTokens, formatMoney, tokenValues } from "./tokens.ts";
import { allFields } from "./walk.ts";

/** What's kept of an evaluated submission: its answers, and what was worked out from them. */
export interface WorkedOut { answers: Answers | Record<string, unknown>; variables?: Record<string, string>; pricing?: PriceBreakdown }

/** One figure: its name, how it reads ("$110.00"), and the number itself, in whole units (110). */
export interface Figure { id: string; label: string; text: string; value: number }

/** Whether the form adds up a total before any payment: an answer, a charge or a calculation has a price (§5.2). */
export const addsUp = (def: FormDefinition): boolean =>
  allFields(def).some(isPricedField) || !!def.charges?.length || !!def.variables?.some((v) => v.addToPrice);

const words = (def: FormDefinition, w: WorkedOut) =>
  tokenValues(def, { effective: w.answers, variables: w.variables ?? {}, ...(w.pricing ? { pricing: w.pricing } : {}) } as unknown as Evaluation);

/** The price as the form's summary shows it. Nothing when nothing priced was picked, or only a set amount was charged. `locale`: how to write money when the form itself isn't known. */
export function priceFigures(def: FormDefinition | null, w: WorkedOut, locale = NEUTRAL_LOCALE): Figure[] {
  const p = w.pricing;
  if (!p?.lines.length) return [];
  const tokens = def ? words(def, w) : {};
  const figure = (id: string, label: string, minor: number): Figure =>
    ({ id, label: fillTokens(label, tokens), text: formatMoney(minor, p.currency, def?.locale ?? locale), value: minor / 10 ** currencyDecimals(p.currency) });
  return [
    ...p.lines.map((l) => figure(`line:${l.id}`, l.label, l.amount)),
    ...(p.tax !== undefined ? [figure("tax", def?.tax?.label ?? "Tax", p.tax)] : []),
    figure("total", "Total", p.total),
    ...(p.deposit !== undefined ? [figure("deposit", (def && depositOf(def)?.label) || "Deposit", p.deposit), figure("balance", "Balance", p.balance ?? 0)] : []),
  ];
}

/** The form's calculations, for its owner only: one can be a lead score the visitor never sees. `unpriced`: without those that are lines in the price. */
export function calculationFigures(def: FormDefinition | null, w: WorkedOut, o: { unpriced?: boolean } = {}): Figure[] {
  if (!def?.variables?.length) return [];
  const tokens = words(def, w);
  return def.variables.flatMap((v) => {
    const raw = w.variables?.[v.name];
    if (raw === undefined || (o.unpriced && v.addToPrice)) return [];
    return [{ id: `calc:${v.name}`, label: fillTokens(v.label ?? v.name, tokens), text: tokens[v.name] ?? raw, value: Number(raw) }];
  });
}

/**
 * A table's columns for these, after its questions: each calculation, then the tax, total and
 * balance. A question keeps its heading, so a figure sharing one takes `Label (name)`. With a
 * submission, what it holds (null when there's none).
 */
export function figureColumns(def: FormDefinition, w?: WorkedOut): { id: string; header: string; figure: Figure | null }[] {
  const figures = w ? [...calculationFigures(def, w), ...priceFigures(def, w)] : [];
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const taken = new Set([SUBMITTED_HEADER, ID_HEADER, ...questionHeaders(def).map((q) => q.header)].map(norm));
  const columns = [
    ...(def.variables ?? []).map((v) => ({ id: `calc:${v.name}`, label: fillTokens(v.label ?? v.name, {}).trim() || v.name, name: v.name })),
    ...(addsUp(def) ? [
      ...(def.tax ? [{ id: "tax", label: fillTokens(def.tax.label, {}).trim() || "Tax", name: "tax" }] : []),
      { id: "total", label: "Total", name: "price" },
      ...(depositOf(def) ? [{ id: "balance", label: "Balance", name: "price" }] : []),
    ] : []),
  ];
  return columns.map((c) => {
    const header = taken.has(norm(c.label)) ? `${c.label} (${c.name})` : c.label;
    taken.add(norm(header));
    return { id: c.id, header, figure: figures.find((f) => f.id === c.id) ?? null };
  });
}

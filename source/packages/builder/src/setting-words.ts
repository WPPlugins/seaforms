/**
 * A setting that isn't right yet, in the words beside its box. The schema's own messages are for
 * people writing the JSON ("expected string to have >=1 characters"); the builder says which box,
 * as it's named on screen, and what goes in it.
 */
import { Content as ContentSchema, Field as FieldSchema, type Block, type Field } from "@seaforms/core";

const BOXES: Record<string, string> = {
  label: "Question", title: "Title", description: "Intro", nextLabel: "Button", help: "Help", placeholder: "Placeholder", dataLabel: "Column title",
  body: "Text", message: "Says", minLength: "Shortest", maxLength: "Longest", rows: "Box height", defaultCountry: "Country", prefix: "Shown before", suffix: "Shown after",
  unitLabel: "Unit", unitPrice: "Price each", price: "Price", step: "In steps of", min: "Lowest", max: "Highest", maxSelected: "Up to", minSelected: "At least", default: "Starts as", intro: "Line above it", autocomplete: "Browser fills in", stepMinutes: "Every",
  maxSizeMB: "Largest file", maxFiles: "How many", minLabel: "Low end", maxLabel: "High end", durationMinutes: "Length", daysAhead: "Book ahead",
  "other.label": "Its words", "other.placeholder": "Placeholder", "source.query": "Parameter", "source.const": "Value", "prefill.param": "Fill from link", "amount.fixed": "Price", "amount.percent": "How much", "amount.expr": "Formula", expr: "Formula",
  "amount.deposit.percent": "Deposit", "amount.deposit.fixed": "Deposit", "tax.percent": "Tax", "tax.label": "Tax", "minimum.amount": "Minimum charge", "minimum.label": "Its line says",
  "presentation.labels.next": "Next", "presentation.labels.back": "Back", "presentation.labels.submit": "Send", "presentation.labels.submitting": "While sending", "presentation.labels.saveLater": "Save and finish later",
};

/** The box a path is, by the name on it. */
function boxOf(path: string, block: Block | undefined): string | undefined {
  const option = /options\[(\d+)\]\.label$/.exec(path);
  if (option) return `Answer ${Number(option[1]) + 1}`;
  const part = /options\[\d+\]\.(description|swatch|price)$/.exec(path)?.[1];
  if (part) return { description: "Description", swatch: "Colour", price: "Price" }[part];
  const prop = path.replace(/^(?:(?:steps|blocks|endings|charges|checks|variables)\[\d+\]\.)+/, "");
  if (/^charges\[\d+\]\.label$/.test(path)) return "Extra line";
  if (/^variables\[\d+\]\.label$/.test(path)) return "Name";
  if (block?.kind === "field") {
    if (prop === "placeholder" && block.type === "choice") return "First line";
    if (prop === "label" && (block.type === "consent" || block.type === "checkbox")) return "Label";
    if (prop === "description" && block.type === "payment") return "On the receipt";
    if (prop === "min" || prop === "max") {
      if (block.type === "rating" && prop === "min") return "From";
      if (block.type === "quantity") return prop === "min" ? "Fewest" : "Most";
      if (block.type === "date" || block.type === "time") return prop === "min" ? "Earliest" : "Latest";
    }
  }
  return BOXES[prop];
}

export function settingWords(issue: { path: string; message: string }, block: Block | undefined): string {
  const { path, message } = issue;
  const name = boxOf(path, block);
  if (!name) {
    // A box left empty that has to have a number: the schema only says the question as a whole is wrong.
    const missing = block?.kind !== "field" ? undefined : block.type === "quantity" && block.max === undefined ? "Most" : block.type === "file" && block.maxSizeMB === undefined ? "Largest file" : undefined;
    if (missing) return `“${missing}” needs a number.`;
    return block ? "A setting here isn’t right. If it’s a number, use a whole one." : "Something in the form’s settings isn’t filled in right.";
  }
  const box = `“${name}”`;
  if (path.endsWith(".defaultCountry")) return `${box} is two capital letters, like AU.`;
  if (block?.kind === "field" && /\.(min|max)$/.test(path)) {
    if (block.type === "date") return `${box} is a date like 2026-12-01, today, or +3d, +2w or +1m from today.`;
    if (block.type === "time") return `${box} is a time like 09:00.`;
  }
  if (/received undefined/.test(message)) return `${box} needs a number.`;
  const size = /expected (string|number) to (?:have |be )?(>=|<=|>|<)(\d+)/.exec(message);
  if (size?.[1] === "string") return size[2] === ">=" ? `${box} can’t be empty.` : `${box} is too long: ${size[3]} characters at most.`;
  if (size) return { ">": `${box} has to be more than ${size[3]}.`, ">=": `${box} has to be at least ${size[3]}.`, "<=": `${box} can be ${size[3]} at most.`, "<": `${box} has to be less than ${size[3]}.` }[size[2]!]!;
  return `${box} isn’t right yet.`;
}

type Found = { path: PropertyKey[]; message: string; errors?: Found[][] };
/** The one about the setting itself, when the format allows a few shapes: the furthest in. */
const furthest = (i: Found): Found => (i.errors ?? []).flat().map((e) => furthest({ ...e, path: [...i.path, ...e.path] })).reduce((best, e) => (e.path.length > best.path.length ? e : best), i);

/**
 * Why a setting can't be this, in the same words, or undefined when it can. A control asks before it
 * writes one: a draft the format won't take can't be saved, so the form keeps what it had.
 */
export function refused<T extends Block>(block: T, patch: Record<string, unknown>): string | undefined {
  const next = { ...block, ...patch };
  const tried = (block.kind === "field" ? FieldSchema : ContentSchema).safeParse(Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)));
  const about = tried.error?.issues.find((i) => i.path[0] !== undefined && String(i.path[0]) in patch);
  if (!about) return undefined;
  const { path, message } = furthest(about as Found);
  return settingWords({ path: `steps[0].blocks[0].${path.map((p, i) => (typeof p === "number" ? `[${p}]` : `${i ? "." : ""}${String(p)}`)).join("")}`, message }, next as Field);
}

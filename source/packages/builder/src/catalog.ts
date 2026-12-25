/**
 * What can be added to a form, in the words owners use, and how each starts out. New questions
 * start useful (a choice comes with two answers, an upload accepts images and PDFs) so the preview
 * shows something real straight away.
 */
import type { Content, Field, FieldType } from "@seaforms/core";

export interface Kind {
  type: FieldType;
  name: string;
  /** A short mark for lists and menus, drawn as text. */
  glyph: string;
  group: "Text" | "Choices" | "Numbers and dates" | "Files and more" | "Money and time";
  /** The first label a new one gets. */
  label: string;
}

export const KINDS: Kind[] = [
  { type: "text", name: "Short answer", glyph: "Aa", group: "Text", label: "New question" },
  { type: "textarea", name: "Long answer", glyph: "¶", group: "Text", label: "Tell us more" },
  { type: "email", name: "Email", glyph: "@", group: "Text", label: "Email" },
  { type: "phone", name: "Phone", glyph: "☏", group: "Text", label: "Phone" },
  { type: "url", name: "Website", glyph: "↗", group: "Text", label: "Website" },
  { type: "choice", name: "Choice", glyph: "◉", group: "Choices", label: "Pick one" },
  { type: "checkbox", name: "Checkbox", glyph: "☑", group: "Choices", label: "Send me updates" },
  { type: "consent", name: "Consent", glyph: "✓", group: "Choices", label: "Terms" },
  { type: "rating", name: "Rating", glyph: "★", group: "Choices", label: "How did we do?" },
  { type: "number", name: "Number", glyph: "12", group: "Numbers and dates", label: "How many?" },
  { type: "quantity", name: "Quantity", glyph: "±", group: "Numbers and dates", label: "Quantity" },
  { type: "date", name: "Date", glyph: "31", group: "Numbers and dates", label: "Which date?" },
  { type: "time", name: "Time", glyph: "◷", group: "Numbers and dates", label: "What time?" },
  { type: "file", name: "Upload", glyph: "↑", group: "Files and more", label: "Attach a file" },
  { type: "hidden", name: "Hidden value", glyph: "⌁", group: "Files and more", label: "Source" },
  { type: "booking", name: "Booking", glyph: "▦", group: "Money and time", label: "Pick a time" },
  { type: "payment", name: "Payment", glyph: "$", group: "Money and time", label: "Payment" },
];

export const kindOf = (type: FieldType): Kind => KINDS.find((k) => k.type === type) ?? KINDS[0]!;

export interface ContentKind { type: Content["type"]; name: string; glyph: string; /** Offered in the Add menu (default yes). */ addable?: boolean }
export const CONTENT_KINDS: ContentKind[] = [
  { type: "text", name: "Text", glyph: "T" },
  { type: "divider", name: "Divider", glyph: "—" },
  { type: "summary", name: "Price summary", glyph: "Σ" },
  { type: "review", name: "Review answers", glyph: "☰" },
  { type: "image", name: "Picture", glyph: "▣" },
  // Add offers a code box once something in the form has a price: there's nothing to take money off before.
  { type: "coupon", name: "Discount code", glyph: "%", addable: false },
];

/** The type-specific starting properties of a new question (everything but key, label and kind). */
export function starter(type: FieldType): Partial<Field> & { type: FieldType } {
  switch (type) {
    case "text": return { type, placeholder: "" };
    case "textarea": return { type, placeholder: "" };
    case "email": return { type, autocomplete: "email", placeholder: "you@example.com" };
    case "phone": return { type, autocomplete: "tel" };
    case "url": return { type, autocomplete: "url", placeholder: "https://" };
    case "number": return { type, min: 0 };
    case "choice": return { type, display: "radio", options: [{ value: "first-option", label: "First option" }, { value: "second-option", label: "Second option" }] } as Partial<Field> & { type: FieldType };
    case "checkbox": return { type };
    case "consent": return { type, body: "I agree to be contacted about my enquiry." } as Partial<Field> & { type: FieldType };
    case "quantity": return { type, min: 0, max: 10 } as Partial<Field> & { type: FieldType };
    case "date": return { type };
    case "time": return { type, stepMinutes: 30 } as Partial<Field> & { type: FieldType };
    case "file": return { type, accept: ["image/*", "application/pdf"], maxSizeMB: 10, maxFiles: 3 } as Partial<Field> & { type: FieldType };
    case "rating": return { type, max: 5, display: "stars" } as Partial<Field> & { type: FieldType };
    case "hidden": return { type, source: { query: "utm_source" } } as Partial<Field> & { type: FieldType };
    case "payment": return { type, amount: { fixed: 50 } } as Partial<Field> & { type: FieldType };
    case "booking": return { type, durationMinutes: 30, daysAhead: 14 } as Partial<Field> & { type: FieldType };
  }
}


/** What a file question can take, in owners' words. Documents takes PDFs too, which have a box of their own: see `ownKinds`. */
export const ACCEPT_PRESETS: { label: string; accept: string[] }[] = [
  { label: "Images", accept: ["image/*"] },
  { label: "PDFs", accept: ["application/pdf"] },
  { label: "Documents", accept: ["application/pdf", ".doc", ".docx", ".txt", ".rtf", ".odt"] },
  { label: "Spreadsheets", accept: [".csv", ".xls", ".xlsx", ".ods"] },
  { label: "Audio", accept: ["audio/*"] },
  { label: "Video", accept: ["video/*"] },
];

/** The kinds of file that are this box's own, leaving out any a smaller box is for (PDFs, for Documents), so unticking one never unticks another. */
export const ownKinds = (p: (typeof ACCEPT_PRESETS)[number]): string[] =>
  p.accept.filter((a) => !ACCEPT_PRESETS.some((o) => o.accept.length < p.accept.length && o.accept.includes(a)));

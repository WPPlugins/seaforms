/**
 * An icon for each kind of question and content, drawn in one stroke on a 16px grid (the outline,
 * the Add menu), in place of letters and symbols standing in for icons.
 */
import type { Content, FieldType } from "@seaforms/core";

const CIRCLE = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const CAL = "M3 4h10v9.5H3zM3 7h10M5.5 2.5v3M10.5 2.5v3";

const FIELD: Record<FieldType, string> = {
  text: "M3.5 4.5v-1h9v1M8 3.5v9M6.25 12.5h3.5",
  textarea: "M3 4h10M3 7h10M3 10h10M3 13h6",
  email: "M2.5 4h11v8h-11zM2.5 4.5 8 9l5.5-4.5",
  phone: "M5 2.5h6v11H5zM7.25 11.25h1.5",
  url: "M6.75 9.25l2.5-2.5M7.25 4.75l.9-.9a2.6 2.6 0 0 1 3.7 3.7l-.9.9M8.75 11.25l-.9.9a2.6 2.6 0 0 1-3.7-3.7l.9-.9",
  choice: `${CIRCLE(8, 8, 5.5)}${CIRCLE(8, 8, 1.75)}`,
  checkbox: "M3 3h10v10H3zM5.5 8l1.75 1.75L10.5 6.5",
  consent: "M8 2.25l5 2v3.9c0 3-2.3 4.9-5 5.85-2.7-.95-5-2.85-5-5.85v-3.9zM5.75 8l1.6 1.6 2.9-3",
  rating: "M8 2.5l1.7 3.45 3.8.55-2.75 2.7.65 3.8L8 11.2l-3.4 1.8.65-3.8L2.5 6.5l3.8-.55z",
  number: "M6.25 2.5 5 13.5M11 2.5 9.75 13.5M3 6h10.5M2.5 10h10.5",
  quantity: "M2.5 5.5h5M5 3v5M8.5 10.5h5",
  date: CAL,
  time: `${CIRCLE(8, 8, 5.5)}M8 5v3.25l2.25 1.5`,
  file: "M8 10.5V3M5.25 5.75 8 3l2.75 2.75M3 10v3h10v-3",
  hidden: "M2 8s2.25-4 6-4 6 4 6 4-2.25 4-6 4-6-4-6-4zM3 3l10 10",
  booking: `${CAL}M6 10.25l1.5 1.5 2.75-2.75`,
  payment: "M2 4h12v8H2zM2 7h12M4.5 10h2.5",
};
const CONTENT: Record<Content["type"], string> = {
  text: "M3 4h10M3 7h7M3 10h10M3 13h5",
  divider: "M2.5 8h11M5 5h6M5 11h6",
  summary: "M4 2.5h8v11l-2-1-2 1-2-1-2 1zM6 6h4M6 9h4",
  review: "M2.5 4.5l1 1 2-2M2.5 10.5l1 1 2-2M7.5 4.5h6M7.5 10.5h6",
  coupon: "M2.5 8.5V3h5.5l5.5 5.5-5 5zM5.5 5.5h.01",
  image: "M2.5 3.5h11v9h-11zM2.5 10.5l3-3 3 3 2-2 3 3M10.5 6h.01",
} as Record<Content["type"], string>;
const OTHER = { group: "M2.5 5.5 8 3l5.5 2.5L8 8zM2.5 9 8 11.5 13.5 9", ending: `${CIRCLE(8, 8, 5.5)}M5.75 8.25l1.5 1.5 3-3.25` };

export function KindIcon({ field, content, other }: { field?: FieldType; content?: Content["type"]; other?: keyof typeof OTHER }) {
  const d = (field && FIELD[field]) || (content && CONTENT[content]) || (other && OTHER[other]) || CONTENT.text;
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

/**
 * The wordmark as data: "seaforms" with a porthole for its o, drawn from Mona Sans ExtraBold
 * (scripts/wordmark.py), so every surface shows the exact logo whatever fonts it loads. The letters
 * and the ring take the text colour; the sea is always the brand's sky blue (the buttons' blue).
 */
import { WORDMARK_LETTERS, WORDMARK_O, WORDMARK_VIEWBOX } from "./wordmark-paths.ts";

export { WORDMARK_LETTERS, WORDMARK_O, WORDMARK_VIEWBOX };
/** The sea in the porthole. Never recoloured. */
export const SEA = "#38bdf8";
/** The mark's tile behind the porthole. */
export const COBALT = "#1f4fd8";
/** The porthole's ring on the mark (on the wordmark the ring takes the letters' colour). */
export const CHALK = "#fafafa";
/** The porthole's own drawing, in a 24-unit box: the sea, then the ring. */
export const PORTHOLE_SEA = "M3.85 13 Q7.93 10 12 13 T20.15 13 A8.2 8.2 0 0 1 3.85 13 Z";
const [, , W, H] = WORDMARK_VIEWBOX.split(" ").map(Number) as [number, number, number, number];
/** Width for a given height. */
export const wordmarkWidth = (height: number) => Math.round((height * W) / H);

/**
 * The mark: the porthole on its cobalt tile, as an SVG string. Rounded (the default) is the favicon,
 * a tile with a one-unit margin in a 26-unit box; `square` fills the whole box with no rounding, for
 * places that crop their own corners (Stripe, app stores, Zapier). The porthole is the same size in both.
 */
export function markSvg(size: number, { square = false }: { square?: boolean } = {}): string {
  const tile = `<rect x="1" y="1" width="24" height="24"${square ? "" : ` rx="5"`} fill="${COBALT}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Seaforms" viewBox="${square ? "1 1 24 24" : "0 0 26 26"}" width="${size}" height="${size}">${tile}<g transform="translate(13 13) scale(.65) translate(-12 -12)"><path d="${PORTHOLE_SEA}" fill="${SEA}"/><circle cx="12" cy="12" r="9.9" fill="none" stroke="${CHALK}" stroke-width="4.3"/></g></svg>`;
}

/** The wordmark as an SVG string, for pages without React. `color` is the letters' and ring's colour. */
export function wordmarkSvg(height: number, color = "currentColor"): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Seaforms" viewBox="${WORDMARK_VIEWBOX}" height="${height}" width="${wordmarkWidth(height)}" overflow="visible"><path d="${WORDMARK_LETTERS.join("")}" fill="${color}"/><g transform="${WORDMARK_O}"><path d="${PORTHOLE_SEA}" fill="${SEA}"/><circle cx="12" cy="12" r="9.9" fill="none" stroke="${color}" stroke-width="4.3"/></g></svg>`;
}

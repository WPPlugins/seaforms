/**
 * Our logo in the panels: "seaforms" with a porthole for its o, drawn as paths (@seaforms/brand) so it
 * is the exact logo whatever fonts the host loads. The letters and the ring take the text colour; the
 * sea is always the brand's sky blue.
 */
import { PORTHOLE_SEA, SEA, WORDMARK_LETTERS, WORDMARK_O, WORDMARK_VIEWBOX, wordmarkWidth } from "@seaforms/brand";

export function Wordmark({ height = 20, title }: { height?: number; title?: string }) {
  return (
    <svg className="sfb-wordmark" role="img" aria-label="Seaforms" viewBox={WORDMARK_VIEWBOX} height={height} width={wordmarkWidth(height)} overflow="visible">
      {title && <title>{title}</title>}
      <path d={WORDMARK_LETTERS.join("")} fill="currentColor" />
      <g transform={WORDMARK_O}>
        <path d={PORTHOLE_SEA} fill={SEA} />
        <circle cx="12" cy="12" r="9.9" fill="none" stroke="currentColor" strokeWidth="4.3" />
      </g>
    </svg>
  );
}

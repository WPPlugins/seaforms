/**
 * A site's look as rules for our form, on its own so the builder (in WordPress, on WordPress's React)
 * can use it without the server renderer that page.tsx brings.
 */

/** A site's look, matched by a panel: our form's colours, corners and fields (theme.css's variables). */
export interface SiteLook { accent?: string; onAccent?: string; radius?: string; fieldFill?: string; fieldBorder?: string; placeholder?: string }

/** A value safe inside a declaration: no way out of it (`;`, braces, quotes, angle brackets, backslashes). */
const safe = (v: string | undefined) => (v && /^[\w\s#%.,()+\-/]+$/.test(v) ? v.trim() : undefined);

/** The look as rules for the page (and the builder's preview); nothing when there's nothing to say. */
export function lookCss(look: SiteLook): string {
  const decl = ([
    ["--sf-accent", look.accent], ["--sf-on-accent", look.onAccent], ["--sf-radius", look.radius],
    ["--sf-field", look.fieldFill], ["--sf-field-line", look.fieldBorder], ["--sf-placeholder", look.placeholder],
  ] as const).flatMap(([name, v]) => { const ok = safe(v); return ok ? [`${name}:${ok}`] : []; });
  return decl.length ? `:where([data-sf=form],[data-sf=closed]){${decl.join(";")}}` : "";
}

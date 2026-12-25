/**
 * A form as it goes onto a builder's page (WordPress; the Webflow app builds the same shape with the
 * DOM): our styles, the site's look, and the form root carrying its definition, holding exactly the
 * markup our React form draws, so the wake-up script takes it over without redrawing.
 *
 *   <div data-sf-{host} data-sf-scope="…">
 *     <style data-sf-theme>…</style><style data-sf-look>…</style>
 *     <div data-sf-root data-sf-api="…" data-sf-def="{…}" data-sf-drawn="…">…the form…</div>
 *   </div>
 *
 * Works in the browser and in Node: the stylesheet's text (theme.css) is passed in.
 */
import { renderToString } from "react-dom/server";
import type { FormDefinition } from "@seaforms/core";
// The form without Stripe's loader: this markup is drawn, never run, and the Webflow Designer may
// not add scripts. The page wakes it with `Form` (wake.tsx), which draws exactly the same.
import { FormBody } from "./form-body.tsx";

const attr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Style text can't close its own element. */
const css = (v: string) => v.replace(/<\/style/gi, "<\\/style");

export { lookCss, type SiteLook } from "./look.ts";

/**
 * That look for one form on a page, never another: the rule, and the mark its wrapper (a `div`) carries as
 * `data-sf-scope`. The same look always has the same mark. `div` makes it count for more than the theme,
 * which another form can bring again further down, and less than anything the site's owner writes for it.
 */
export function placedLook(look: string): { css: string; scope?: string } {
  if (!look) return { css: "" };
  const scope = stamp("", look);
  return { css: `div:where([data-sf-scope="${scope}"]) ${look}`, scope };
}

/** Our stylesheet without comments or extra spaces, as it goes into a page's HTML. */
export const squeeze = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{};])\s*/g, "$1").trim();

/** The form as our renderer draws it now; `instance` for another copy of it on the same page. */
export const drawForm = (def: FormDefinition, api: string, instance?: string) => renderToString(<FormBody schema={def} apiBase={api} {...(instance ? { instance } : {})} />);

/**
 * A short fingerprint of what we drew (our styles and the form's markup), kept on the page. When the
 * renderer changes, a form drawn before no longer matches, and the builder offers to redraw it.
 */
export function stamp(theme: string, inner: string): string {
  let h = 0x811c9dc5;
  const text = theme + inner;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

export function pageMarkup({ def, api, theme: raw, look, host, instance }: { def: FormDefinition; api: string; theme: string; look?: string; host: "wordpress"; instance?: string }): string {
  const theme = squeeze(raw);
  const inner = drawForm(def, api, instance);
  const own = placedLook(look ?? "");
  return `<div data-sf-${host}=""${own.scope ? ` data-sf-scope="${own.scope}"` : ""}><style data-sf-theme="">${css(theme)}</style>${own.css ? `<style data-sf-look="">${css(own.css)}</style>` : ""}`
    + `<div data-sf-root="" data-sf-api="${attr(api)}" data-sf-def="${attr(JSON.stringify(def))}" data-sf-drawn="${stamp(theme, inner)}">${inner}</div></div>`;
}

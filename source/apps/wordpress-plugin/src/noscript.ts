/**
 * A form's rules for visitors without JavaScript, on WordPress. Our renderer draws them in a
 * `<noscript>`, which wp_kses() refuses since WordPress 7.2, so the plugin prints them as
 * `<style data-sf-noscript>@media (scripting:none){…}</style>` instead (seaforms_without_noscript() in
 * includes/kses.php; `withoutNoscript` is the same, for the tests). With JavaScript on, that rule never
 * applies; the page script puts the `<noscript>` back exactly as a browser reads our renderer's one (its
 * text unparsed), so React takes the form over without a difference.
 */
const OPEN = "@media (scripting:none){";

/** What seaforms_without_noscript() makes of our renderer's HTML. */
export const withoutNoscript = (html: string) =>
  html.replace(/<noscript><style>([^<]*)<\/style><\/noscript>/g, (_, css: string) => `<style data-sf-noscript="">${OPEN}${css}}</style>`);

/** Puts each form's `<noscript>` back, before the forms are woken. */
export function restoreNoscript(doc: Document) {
  for (const style of doc.querySelectorAll<HTMLStyleElement>("[data-sf-root] style[data-sf-noscript]")) {
    const css = style.textContent ?? "";
    if (!css.startsWith(OPEN) || !css.endsWith("}")) continue;
    const back = doc.createElement("noscript");
    back.textContent = `<style>${css.slice(OPEN.length, -1)}</style>`;
    style.replaceWith(back);
  }
}

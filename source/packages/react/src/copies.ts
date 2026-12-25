/**
 * The same form more than once on a page (a WordPress shortcode used twice, a copied Webflow element,
 * two Framer components): which copy each is, counted as they wake, whatever drew them. Kept on the
 * page rather than in this module, so two bundles with Seaforms in them count together.
 */
const KEY = Symbol.for("seaforms.copies");

/** The lowest number not taken by a copy of this form still on the page, until `release`. */
export function takeCopy(formId: string): { n: number; release: () => void } {
  const all = ((window as never as Record<symbol, Map<string, Set<number>>>)[KEY] ??= new Map());
  const taken = all.get(formId) ?? new Set<number>();
  all.set(formId, taken);
  let n = 1;
  while (taken.has(n)) n++;
  taken.add(n);
  return { n, release: () => taken.delete(n) };
}

/** The suffix its ids carry on the page ("" for none). */
export const copySuffix = (form: HTMLElement, formId: string): string => form.id.slice(`sf-${formId}-`.length);

/** Its own suffix if nothing else on the page (or in its shadow root) has its id, else the first free number from `n`. */
export function freeSuffix(form: HTMLElement, formId: string, n: number): string {
  const root = form.getRootNode() as Document | ShadowRoot;
  const another = (id: string) => [...root.querySelectorAll(`[id="${CSS.escape(id)}"]`)].some((x) => x !== form);
  if (!another(form.id)) return copySuffix(form, formId);
  while (another(`sf-${formId}-${n}`)) n++;
  return String(n);
}

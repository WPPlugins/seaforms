/**
 * Wakes every Seaforms form already on a page (Webflow, WordPress): each is plain HTML that's exactly
 * what our React form draws, so React takes it over where it stands (hydration): nothing is drawn
 * again, nothing moves. The form file it needs rides on the form's root (`data-sf-def`), baked in
 * when the form was put on the page, so nothing is fetched to start.
 *
 * Anything React finds different from what it would draw is reported on the console as
 * `[seaforms] mismatch`; the promise tests fail on it.
 */
import { createRoot, hydrateRoot } from "react-dom/client";
import { allFields, type FormDefinition } from "@seaforms/core";
import { FormBody, initialView, prepareDefinition } from "./form-body.tsx";
import type { HumanCheck } from "./human-check.ts";
import { loadStripeJs } from "./stripe-js.ts";
import { MARKUP } from "./markup.tsx";

function opensOnNothing(form: HTMLElement, schema: unknown): boolean {
  if (form.dataset.sfMarkup === MARKUP || form.dataset.mode === "single") return false;
  const v = initialView(prepareDefinition(schema));
  return v.def.steps[v.active]?.id !== form.querySelector<HTMLElement>("[data-step-active]")?.dataset.step || (!!v.screen && !form.querySelector("[data-screen-active]"));
}

/**
 * What a page changed in our HTML, put back as we drew it: Webflow drops an empty attribute, which makes a
 * dropdown's first line an answer, and can't hold the space between an answer and its price; WordPress says which
 * page the form is on for visitors without JavaScript.
 */
function asDrawn(root: HTMLElement, def: FormDefinition) {
  // Text drawn in pieces, as it was until 12 December 2026, has a comment between them: one piece now.
  const marks = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT), split: Comment[] = [];
  while (marks.nextNode()) if ((marks.currentNode as Comment).data === " ") split.push(marks.currentNode as Comment);
  for (const c of split) { const at = c.parentNode; c.remove(); at?.normalize(); }
  // Until then a payment with nothing to pay yet was marked optional, which paying never is.
  for (const mark of root.querySelectorAll("[data-sf=field][data-type=payment] [data-sf=optional]")) mark.remove();
  const priced = new Map(allFields(def).flatMap((f) => (f.type === "choice" ? [[f.key, new Set(f.options.filter((o) => o.price !== undefined).map((o) => o.value))] as const] : [])));
  for (const label of root.querySelectorAll<HTMLElement>("[data-sf=choice]")) {
    const key = label.closest<HTMLElement>("[data-sf=field]")?.dataset.key;
    if (!key || !priced.get(key)?.has(label.dataset.value ?? "") || [...label.childNodes].some((n) => n.nodeType === Node.TEXT_NODE)) continue;
    label.insertBefore(document.createTextNode(" "), label.querySelector(":scope > [data-sf=choice-price]"));
  }
  for (const s of root.querySelectorAll<HTMLSelectElement>("select[data-sf=select]:not([multiple])")) {
    const first = s.options[0];
    if (first && !first.hasAttribute("value")) first.setAttribute("value", "");
  }
  root.querySelector("[data-sf-page]")?.setAttribute("value", "");
  // The human check's empty slot was named for Turnstile until 18 December 2026.
  root.querySelector("form[data-sf=form] > [data-sf=turnstile]")?.setAttribute("data-sf", "human-check");
}

/** A second copy of the form, drawn with its own ids: its suffix, read off the page. */
function copyOf(form: HTMLElement | null): { instance?: string } {
  const base = `sf-${form?.dataset.form}-`;
  return form?.id.startsWith(base) ? { instance: form.id.slice(base.length) } : {};
}

function wake(root: HTMLElement, humanCheck: HumanCheck) {
  if (root.dataset.sfAwake) return;
  root.dataset.sfAwake = "1";
  let schema: unknown;
  try { schema = JSON.parse(root.dataset.sfDef ?? ""); } catch { console.error("[seaforms] this form's file is damaged; it works as a plain form"); return; }
  const drawn = root.querySelector<HTMLElement>("form[data-sf=form]");
  asDrawn(root, prepareDefinition(schema));
  // Forms put on a page before 12 December 2026 can open on a step with nothing to show, so with no question
  // in sight. There's nothing there to take over: this one is drawn afresh, as a form put on the page today.
  const afresh = !!drawn && opensOnNothing(drawn, schema);
  const form = <FormBody schema={schema} apiBase={root.dataset.sfApi} oldMarkup={!!drawn && !afresh && drawn.dataset.sfMarkup !== MARKUP} {...copyOf(drawn)} loadStripe={loadStripeJs} humanCheck={humanCheck} />;
  if (afresh) { createRoot(root).render(form); return; }
  hydrateRoot(root, form, {
    onRecoverableError: (error) => console.error("[seaforms] mismatch", error instanceof Error ? error.message : error),
  });
}

/**
 * Wakes the forms on the page, once it has loaded, with the human check the host does (human-check.ts):
 * `turnstile` (turnstile.tsx) where a frame is allowed, `proofOfWork` (proof-of-work.ts) on Webflow.
 * Given here, so each script carries only its own.
 */
export function wakeForms({ humanCheck }: { humanCheck: HumanCheck }) {
  const run = () => document.querySelectorAll<HTMLElement>("[data-sf-root]").forEach((root) => wake(root, humanCheck));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
  else run();
}

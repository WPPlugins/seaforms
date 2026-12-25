/**
 * The builder in WordPress: our one builder app (@seaforms/builder, WordPress skin), shipped in this
 * plugin as an ES module (build/builder/builder.js, by vite.config.ts) and loaded from the plugin's own
 * folder when someone opens it (src/site.ts). It reaches Seaforms only through the plugin's relay
 * (relay.ts): the sign-in stays in WordPress, never in the page.
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { FormDefinition } from "@seaforms/core";
import { Builder, SeaformsApi, heldSignIn, type Template } from "@seaforms/builder";
import css from "./builder.css?inline";
import { wordpressHost, type WordPressSide } from "./host.ts";
import { relayFetch } from "./relay.ts";

export type { WordPressSide };

const files = import.meta.glob<FormDefinition>("../../../../packages/core/fixtures/templates/*.seaforms.json", { eager: true, import: "default" });
const templates: Template[] = Object.entries(files)
  .map(([path, def]) => ({ slug: path.split("/").pop()!.replace(".seaforms.json", ""), def }))
  .sort((a, b) => a.slug.localeCompare(b.slug));

/** One sign-in per page load, whichever place opens the builder (the editor opens and closes it). */
let api: SeaformsApi | null = null;

/** Draws the builder in `el`. Returns a way to take it down. */
export function mountBuilder(el: HTMLElement, side: WordPressSide): () => void {
  if (!document.getElementById("seaforms-builder-css")) {
    const style = document.createElement("style");
    style.id = "seaforms-builder-css";
    style.textContent = css;
    document.head.append(style);
  }
  api ??= new SeaformsApi({ base: "", clientId: "seaforms-wordpress", store: heldSignIn(side.signedIn), fetch: relayFetch, relayed: true });
  // Its own box: the builder's styles are raised by its id, over wp-admin's (vite.config.ts, builder.css).
  const box = document.createElement("div");
  box.id = "seaforms-builder";
  box.style.setProperty("--sfb-wp-accent", side.accent);
  // What's typed in the builder stays in it (its own shortcuts listen on its root, inside the box):
  // the page editor and other plugins listen on the page for theirs, like the editor's own undo.
  for (const type of KEYS) box.addEventListener(type, keep);
  el.replaceChildren(box);
  const root = createRoot(box);
  root.render(<StrictMode><Builder host={wordpressHost(side)} api={api} skin="wordpress" templates={templates} /></StrictMode>);
  return () => {
    root.unmount();
    box.remove();
  };
}

const KEYS = ["keydown", "keyup", "keypress"] as const;
const keep = (e: Event) => e.stopPropagation();

/**
 * The plugin's side of the builder, in wp-admin and the page editor: what WordPress knows (the site,
 * the forms stored on it, the theme's look), putting a form on the site, and opening the builder
 * itself, which ships in this plugin (build/builder/, src/builder/) and loads when it's opened.
 *
 * The builder hands over only a form's definition. Here it's checked against our schema and drawn into
 * page HTML with this plugin's own renderer (build/draw.js), so even a builder that went wrong could
 * change what a form asks, never put other HTML on the site.
 */
import type { FormDefinition } from "@seaforms/core";
import type { Draw } from "./draw.ts";
import { measure } from "./measure.ts";
import type { WordPressSide } from "./builder/host.ts";

export interface Config {
  /** The builder's module, in this plugin's own folder. */
  builder: string;
  /** Our server, for the forms' own calls (drawn into each form). */
  api: string;
  home: string;
  site: { id: string; name: string; domains: string[] };
  /** Whether this person may put forms on the site, and so sign in to Seaforms here (edit_posts and unfiltered_html). */
  canSave: boolean;
  /** Whether this person has a Seaforms sign-in kept here (the relay holds it, never the page). */
  signedIn: boolean;
}

/** How the site looks where forms go, measured on a page of the site (all optional). */
export interface MeasuredLook {
  accent?: string; onAccent?: string; radius?: string; fieldFill?: string; fieldBorder?: string; placeholder?: string;
  font?: string; background?: string; color?: string;
}

export interface PlacedOnPage {
  def: FormDefinition;
  selected: boolean;
  /** The stored copy was drawn by an older version of the plugin: Update page redraws it. */
  stale: boolean;
}

declare global { interface Window { seaformsConfig?: Config; seaformsDraw?: Draw } }

export const config = (): Config => {
  if (!window.seaformsConfig) throw new Error("Seaforms isn't set up on this page.");
  return window.seaformsConfig;
};
const draw = (): Draw => {
  if (!window.seaformsDraw) throw new Error("Seaforms couldn't load on this page. Reload it and try again.");
  return window.seaformsDraw;
};

/** What the admin page or the page editor answers for the builder; the rest comes from the config. */
export type Side = Pick<WordPressSide, "mode" | "placed" | "look" | "place" | "notify" | "watch">;

type BuilderModule = typeof import("./builder/index.tsx");
let builder: Promise<BuilderModule> | null = null;

/**
 * Opens the builder in `el`, loading it from this plugin's folder the first time. Resolves with a way
 * to close it.
 */
export async function openBuilder(el: HTMLElement, side: Side): Promise<() => void> {
  const c = config();
  // Only people who may put forms on the site sign in to Seaforms here (includes/signin.php).
  if (!c.canSave) return say(el, "Your WordPress account can't make Seaforms forms on this site: that needs an account that can add custom HTML, as administrators can. Ask one of them.");
  try {
    builder ??= import(/* @vite-ignore */ c.builder) as Promise<BuilderModule>;
    const { mountBuilder } = await builder;
    const accent = getComputedStyle(document.body).getPropertyValue("--wp-admin-theme-color").trim() || "#3858e9";
    return mountBuilder(el, { ...side, site: c.site, signedIn: c.signedIn, accent });
  } catch {
    builder = null;
    return say(el, "Seaforms couldn't load. Reload this page and try again.");
  }
}

/** A sentence in place of the builder. */
function say(el: HTMLElement, text: string): () => void {
  const p = document.createElement("p");
  p.className = "seaforms-problem";
  p.textContent = text;
  el.replaceChildren(p);
  return () => p.remove();
}

/** The plugin's REST routes, through WordPress's own client (its sign-in, and a nonce it keeps fresh). */
async function rest<T>(path: string, init?: { method: string; data: unknown }): Promise<T> {
  try {
    return await wp.apiFetch<T>({ path: `/seaforms/v1/${path}`, ...(init ?? {}) });
  } catch (e) {
    const err = e as { message?: string; data?: { status?: number } };
    throw new Error(err.data?.status === 403 ? "Only a site administrator can put forms on this site." : err.message ?? "WordPress didn't save it.");
  }
}

export interface Stored { id: string; revision: number; updated: number; def: FormDefinition | null; drawn: string | null }

/** The forms stored on this site. */
export async function storedForms(): Promise<Stored[]> {
  const list = await rest<{ id: string; revision: number; updated: number; def: string | null; drawn: string | null }[]>("forms");
  return list.map((f) => {
    let def: FormDefinition | null = null;
    try { def = f.def ? (JSON.parse(f.def) as FormDefinition) : null; } catch { /* left out */ }
    return { ...f, def };
  });
}

let look: Promise<MeasuredLook> | null = null;
/** The theme's look, measured once per page. */
export const siteLook = () => (look ??= measure(config().home));

/**
 * Puts the definition the builder handed over on the site: checked, drawn here in the theme's look,
 * stored. Resolves with whether it was new to the site.
 */
export async function storeForm(sent: unknown): Promise<{ def: FormDefinition; created: boolean }> {
  const d = draw();
  const def = d.check(sent);
  const html = d.page(def, await siteLook(), config().api);
  const res = await rest<{ created: boolean }>(`forms/${encodeURIComponent(def.id)}`, { method: "PUT", data: { html, def: JSON.stringify(def), revision: def.revision ?? 0 } });
  return { def, created: res.created };
}

/** The stored forms as the builder sees them on the page, out of date when this plugin would draw them differently now. */
export function placedFrom(list: Stored[], selected: (id: string) => boolean): PlacedOnPage[] {
  const d = draw();
  const api = config().api;
  return list.flatMap((f) => {
    if (!f.def) return [];
    // One form this version can't draw (stored by an older one) is out of date, never a broken list.
    let stale = true;
    try { stale = f.drawn !== null && f.drawn !== d.stamp(f.def, api); } catch { /* stale */ }
    return [{ def: f.def, selected: selected(f.id), stale }];
  });
}

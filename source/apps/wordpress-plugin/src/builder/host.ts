/**
 * WordPress, for the builder (@seaforms/builder's BuilderHost): the admin page or the page editor
 * answers what's on the site and puts each form on it (src/site.ts); the site's id and addresses are
 * WordPress's own settings. It's only ever drawn for someone who may put forms on the site
 * (src/site.ts). The site is found by its id (`siteById`), and an address new to it is
 * asked about, never just added.
 */
import type { BuilderHost, Look, PlacedForm } from "@seaforms/builder";
import type { FormDefinition } from "@seaforms/core";
import { lookCss } from "@seaforms/react/look";
import type { MeasuredLook, PlacedOnPage } from "../site.ts";

export interface WordPressSide {
  /** The page editor (a form goes on the page being edited) or the Seaforms admin page (the whole site). */
  mode: "editor" | "admin";
  site: { id: string; name: string; domains: string[] };
  /** Whether this person has a Seaforms sign-in kept on this site, as WordPress said when the page loaded. */
  signedIn: boolean;
  /** The admin's theme colour (its colour scheme), for the builder's buttons. */
  accent: string;
  placed(): Promise<PlacedOnPage[]>;
  look(): Promise<MeasuredLook>;
  /** Checks, draws and stores the form; resolves with what to tell them. */
  place(def: FormDefinition): Promise<string>;
  notify(kind: "success" | "error" | "info", message: string): void;
  /** Calls `changed` when the page's forms or the selection change; returns a way to stop. */
  watch?(changed: () => void): () => void;
}

export function wordpressHost(side: WordPressSide): BuilderHost {
  return {
    platform: "wordpress",
    siteById: true,
    ...(side.mode === "admin" ? { where: "site" as const } : { placeHint: "It goes after the block you select, or in the Seaforms block you opened." }),

    site: async () => side.site,

    async placed(): Promise<PlacedForm[]> {
      return (await side.placed()).map((p) => ({ def: p.def, selected: p.selected, stale: p.stale }));
    },

    ...(side.watch ? { watch: side.watch } : {}),

    async look(): Promise<Look> {
      const m = await side.look();
      return { css: lookCss(m), ...(m.font ? { font: m.font } : {}), ...(m.background ? { background: m.background } : {}), ...(m.color ? { color: m.color } : {}) };
    },

    place: (def) => side.place(def),

    open(url) { window.open(url, "_blank", "noopener"); },
    notify: (kind, message) => side.notify(kind, message),
  };
}

/**
 * What a site builder gives the builder app. Each panel (the Webflow Designer, Framer) implements
 * this once; everything else is shared.
 */
import type { FormDefinition } from "@seaforms/core";
import type { SeaformsApi, SheetPickerConfig } from "../api.ts";
import type { Where } from "./words.ts";

export interface PlacedForm {
  /** The definition as it is on the page: the published revision our script wakes. */
  def: FormDefinition;
  /** Whether it's in (or is) what the person has selected. */
  selected: boolean;
  /** Drawn by an older version of Seaforms: Update page redraws it (same form, no new revision). */
  stale?: boolean;
}

export interface Look {
  /** Rules for the preview, the same ones that go on the page (accent, corners, fields). */
  css: string;
  /** The site's text font, background and text colour where forms go, for the preview. */
  font?: string;
  background?: string;
  color?: string;
  /** The page puts a picture behind the form, which the preview can't show (it uses `background`). */
  picture?: boolean;
}

/** What's left after a form went on the page, in a sentence, with the one thing to do about it. */
export interface SiteNotice {
  /** `ok` is said and goes; `needs` stays until it's done or closed. */
  tone: "ok" | "needs";
  text: string;
  action?: { label: string; busy?: string; run(): Promise<SiteNotice | null>; cancel?(): void };
}

export interface BuilderHost {
  platform: "webflow" | "framer" | "wordpress";
  /** The site is built with code, so its forms have file names people use. */
  code?: boolean;
  /** A form's name or file name changed, for a host that lists forms beside the editor. */
  renamed?: () => void;
  /**
   * Where forms go: the page being edited (the default), or the whole site (WordPress's admin page,
   * where a form is stored once and every page using it shows it). Sets the builder's wording.
   */
  where?: Where;
  /** Where a new form goes, in a sentence, when the host says it better than the default. */
  placeHint?: string;
  /**
   * Find this site only by the builder's own id, never by an address it shares with another site,
   * and only add the addresses `site()` gives. For a host whose id and addresses are whatever the
   * site's owner sets (WordPress: any install can claim an id it has seen), so an address proves nothing.
   */
  siteById?: boolean;
  /**
   * This site: the builder's own id for it (it never changes, unlike addresses), its name and the
   * addresses it's published at (exact origins).
   */
  site(): Promise<{ id?: string; name: string; domains: string[] }>;
  /** Our forms on the current page. */
  placed(): Promise<PlacedForm[]>;
  /**
   * Calls `changed` when what `placed` would say may have changed: another page opened, a form
   * removed from the canvas, the selection moved. Returns a function that stops watching.
   */
  watch?(changed: () => void): () => void;
  /**
   * Calls `changed` when the addresses `site` would give may have changed (Framer: the site was
   * published, maybe for the first time, or got a new domain), so the builder adds them while the
   * panel is open. Returns a function that stops watching.
   */
  watchAddresses?(changed: () => void): () => void;
  /** The site's look, matched: for this form where it sits on the page (or where it would go), when one is open. */
  look(formId?: string): Promise<Look>;
  /**
   * Before a form is published and put on the page: whether it can go on now. `onPage`: it's on the
   * page already, so it's replaced where it is; otherwise there must be somewhere to put it (a box
   * selected). The host may also refuse for a while (Webflow's Designer outside Design mode).
   * Resolves with what to do first, in a sentence, or null when it can go on.
   */
  ready?(at: { onPage: boolean }): Promise<string | null>;
  /**
   * Puts this published revision on the page: where the form already is, or into what's selected.
   * `name` is the form's name as people see it (Framer shows it in its insert menu).
   * Resolves with what happened, in a sentence; rejects with a message to show.
   */
  place(def: FormDefinition, meta?: { name: string }): Promise<string>;
  /**
   * Once a form is on the page: anything the site itself still needs for it to work (Webflow: our
   * script). The form is already placed, so whatever this answers can't lose it.
   */
  afterPlace?(ctx: { api: SeaformsApi; siteId: string }): Promise<SiteNotice | null>;
  /**
   * A form already on the page was opened: anything the site still needs, because Update page has
   * nothing to do for an unchanged form. Only ever says so; it changes nothing until they press.
   */
  siteNeeds?(ctx: { api: SeaformsApi; siteId: string }): Promise<SiteNotice | null>;
  /**
   * Once this site is settled, alongside its forms: anything to offer before they start (Webflow: an
   * install approved on Webflow's own pages, which becomes the site's connection only when they press).
   * Shown over the forms; null for nothing to offer.
   */
  siteOpened?(ctx: { api: SeaformsApi; siteId: string }): Promise<SiteNotice | null>;
  /**
   * Taking Seaforms off this site, for someone about to uninstall the app (Webflow: our script comes
   * off and the connection ends). `ask` says what it does, before they confirm; `run` says what happened,
   * and `removed` once the site's connection is over (or there was none), when the builder also signs
   * this panel out of Seaforms, ending its sign-in on our server.
   */
  removeFromSite?: { label: string; ask: string; confirm: string; run(ctx: { api: SeaformsApi; siteId: string }): Promise<SiteNotice & { removed: boolean }> };
  /** Opens a page in a new tab (the sign-in page, help, privacy and terms). */
  open(url: string): void;
  /**
   * The builder's keyboard shortcuts: undo and redo, Delete for the selected question, and the logic
   * map's zoom keys. On unless the host says not: Webflow's rules for Designer apps don't allow them,
   * so there the buttons for each do it all.
   */
  keyboardShortcuts?: boolean;
  /** Which build of the panel this is (a short git sha), for testers: the forms list's wordmark says it on hover. */
  build?: string;
  /** Says something the host's own way, if it has one. */
  notify?(kind: "success" | "error" | "info", message: string): void;
  /**
   * Google Picker, for a host where it can open: the Seaforms app. The builders' panels leave it out
   * (Picker has to name the top-most page, which there is the builder's or the customer's own), and
   * link to the app.
   */
  pickSheet?: { prepare(): void; pick(config: SheetPickerConfig, account?: string): Promise<{ id: string } | null> };
}

/** What the editor alone needs from a host: the Seaforms app gives just this. */
export type EditorHost = Pick<BuilderHost, "look" | "place" | "afterPlace" | "siteNeeds" | "open" | "notify" | "ready" | "where" | "code" | "renamed" | "pickSheet" | "keyboardShortcuts"> & Partial<Pick<BuilderHost, "platform">>;

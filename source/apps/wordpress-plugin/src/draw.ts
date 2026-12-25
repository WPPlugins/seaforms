/**
 * Draws a form's page HTML here in WordPress, never in our panel: with the renderer that ships with
 * this plugin (the form build/wake.js wakes it with; React's server renderer and its own React, as
 * WordPress ships no server renderer; React 18 and 19 draw the same HTML: scripts/wp-react.ts), from a definition the
 * panel sends, checked against our schema first. The panel can change what a form asks; it can never
 * write HTML onto the site. Loaded on the Seaforms admin page and in the page editor (build/draw.js).
 */
import { FormDefinition } from "@seaforms/core";
import { drawForm, lookCss, pageMarkup, squeeze, stamp, type SiteLook } from "@seaforms/react/page";
import theme from "@seaforms/react/theme.css";

const THEME = squeeze(theme);

const draw = {
  /** The definition, if it's a valid form; else what's wrong, in a sentence. */
  check(def: unknown): FormDefinition {
    const read = FormDefinition.safeParse(def);
    if (!read.success) throw new Error("That form isn't valid, so it wasn't put on the site.");
    return read.data;
  },
  /** The form as it goes on a page: our styles, the theme's look, the form. */
  page: (def: FormDefinition, look: SiteLook, api: string) => pageMarkup({ def, api, theme, look: lookCss(look), host: "wordpress" }),
  /** The fingerprint a form drawn now would carry (a stored one that differs was drawn by an older version). */
  stamp: (def: FormDefinition, api: string) => stamp(THEME, drawForm(def, api)),
};

export type Draw = typeof draw;
(window as unknown as { seaformsDraw: Draw }).seaformsDraw = draw;

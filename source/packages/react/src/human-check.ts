/**
 * The human check (schema §11.3, api.md §16.1), as the form's host chooses it. Two exist:
 *
 * - `turnstile` (turnstile.tsx): Cloudflare Turnstile in a tiny frame on our forms host. Every host
 *   where a frame is allowed: <Form> (React, Next.js, Astro, Framer), the WordPress plugin, hosted pages.
 * - `proofOfWork` (proof-of-work.ts): the browser solves a signed challenge in the page, with no frame
 *   and nothing loaded from anyone else. Only the Webflow live-site script, which Webflow's Marketplace
 *   allows no iframe (owner, 18 Dec 2026). The server accepts it only on a Webflow site.
 *
 * The form is given one (FormBody's `humanCheck`), so a script carries only the check it uses: the
 * Webflow script has no frame in it at all. The runtime tells the server which one it does with every
 * session (`check`), and the server holds it to what the site allows.
 */
import type { ReactNode } from "react";
import type { RenewWith, SessionInfo } from "./client.ts";

export type HumanCheckKind = "turnstile" | "proof-of-work";

export interface HumanCheckHost {
  /** The session to check, once the visitor has started and it isn't verified yet; undefined until then. */
  session: SessionInfo | undefined;
  /** Renew the session with a pass: it comes back verified when the server takes it. */
  renew(pass: RenewWith): Promise<SessionInfo>;
  /** The check is over: the session is verified, or it never will be here (Send stops waiting for it). */
  done(): void;
}

/** What the check puts in the form's check slot (an empty `div` that takes no room). */
export interface HumanCheckView {
  /** Turnstile's frame; proof of work draws nothing. */
  frame?: ReactNode;
  /** The check is asking the visitor for a click: the slot opens to show it. */
  open?: boolean;
}

export interface HumanCheck {
  readonly kind: HumanCheckKind;
  /**
   * How long Send waits for the check after it's pressed, in ms. Without one, it waits no longer than
   * the form's short fill time since they started (Turnstile usually passes at once, or never).
   */
  readonly waitAtSend?: number;
  /** A React hook, called on every render of the form: runs the check for `host.session`. */
  use(host: HumanCheckHost): HumanCheckView;
}

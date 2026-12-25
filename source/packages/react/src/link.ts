/**
 * An emailed link to saved answers (docs/save-and-finish-later.md §3): `#sf-resume-<formId>=<token>`.
 * Read and taken out of the address bar the moment this script loads, so it isn't left in the
 * history, a bookmark or a screenshot, and a script that runs later can't read it. (A script in the
 * page's head that ran first could, which is why a link is short-lived and holds only a copy.) The
 * form for that id takes the token when it wakes; nothing is sent until the visitor presses
 * "Show my saved answers".
 */
const LINK = /^#sf-resume-(frm_[a-z0-9]{10})=([A-Za-z0-9_-]{20,100})$/;
const links = new Map<string, string>();

export function readAddress(loc: Location = window.location, hist: History = window.history): void {
  const m = LINK.exec(loc.hash);
  if (!m) return;
  links.set(m[1]!, m[2]!);
  try { hist.replaceState(hist.state, "", loc.href.split("#")[0]!); } catch { /* the address keeps it; the token still opens only a copy, for an hour */ }
}

/**
 * Takes the link out of the address bar again if it came back. A framework's router can keep its
 * own copy of the address, taken before this script ran, and write it back once it wakes (Next's
 * App Router does). Called a moment after the form wakes, when routers have set themselves up: the
 * state goes without Next's own marker, so its router takes the new address as the page's.
 */
export function scrubAddress(loc: Location = window.location, hist: History = window.history): void {
  if (!/^#sf-resume-/.test(loc.hash)) return;
  const { __NA: _router, ...state } = (hist.state ?? {}) as Record<string, unknown>;
  try { hist.replaceState(state, "", loc.href.split("#")[0]!); } catch { /* as above */ }
}

/** The link's token for this form, once: the first form to wake with this id takes it. */
export function takeLink(formId: string): string | null {
  const t = links.get(formId) ?? null;
  links.delete(formId);
  return t;
}

if (typeof window !== "undefined") readAddress();

/**
 * After a form goes on a Webflow page: make sure the site has our script, so the form works once
 * they publish (#31). The form is already on the page by now, so nothing here can lose it, and
 * whatever stands in the way comes back as a notice with the one thing to do about it.
 */
import { SignedOut, type SeaformsApi, type SiteScriptProblem } from "../api.ts";
import type { SiteNotice } from "./host.ts";

const POLL_MS = 1500;
const WAIT_MS = 5 * 60_000;

export interface ScriptSteps {
  /** The Designer's ID token for this person and site. */
  idToken(): Promise<string>;
  /** Opens the connect window, in the click that asked for it, or null if the browser blocked it. */
  openWindow?: () => { go(url: string): void; close(): void } | null;
  sleep?: (ms: number) => Promise<void>;
}

const browserWindow: NonNullable<ScriptSteps["openWindow"]> = () => {
  const w = window.open("about:blank", "seaforms-connect-webflow", "popup,width=560,height=760");
  if (!w) return null;
  // Webflow's page has no reason to reach back into the Designer.
  try { w.opener = null; } catch { /* already cut off */ }
  return { go: (url) => { w.location.href = url; }, close: () => w.close() };
};

const ON_PAGE = "Your form is on the page.";

/** Sites already told in this panel, so closing the notice isn't undone by opening the next form. */
const told = new Set<string>();

export function webflowSiteSteps(api: SeaformsApi, siteId: string, deps: ScriptSteps): { afterPlace: () => Promise<SiteNotice | null>; onOpen: () => Promise<SiteNotice | null>; offer: () => Promise<SiteNotice | null>; remove: () => Promise<SiteNotice & { removed: boolean }> } {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const open = deps.openWindow ?? browserWindow;

  const tryAgain = (): NonNullable<SiteNotice["action"]> => ({ label: "Try again", busy: "Trying…", run: check });

  /** Connect, in a window of its own, then carry on from where they were. */
  const connect = (label: string): NonNullable<SiteNotice["action"]> => {
    let stopped = false;
    return {
      label, busy: "Waiting for Webflow…",
      cancel: () => { stopped = true; },
      run: async () => {
        stopped = false;
        // Opened before anything is awaited, or the browser treats it as an unasked-for pop-up.
        const win = open();
        if (!win) return { tone: "needs", text: "Your browser blocked the Webflow window. Allow pop-ups for the Designer, then press Connect Webflow.", action: connect("Connect Webflow") };
        let url: string;
        let was: string | undefined;
        let wasDeclined: string | undefined;
        try {
          // With the Designer's proof, an install already approved on Webflow's own pages is claimed
          // instead, so nobody approves Webflow twice (docs/webflow-connect.md).
          const idToken = await deps.idToken().catch(() => undefined);
          const r = await api.webflowConnect(siteId, idToken);
          if ("claimed" in r) {
            win.close();
            return check();
          }
          ({ authorizeUrl: url, connectedAt: was, declinedAt: wasDeclined } = r);
        } catch (e) {
          win.close();
          if (e instanceof SignedOut) return signedOut;
          return { tone: "needs", text: `Connecting didn't start. ${ON_PAGE}`, action: connect("Connect Webflow") };
        }
        win.go(url);
        // Asked of our server rather than the window: after Webflow's page, a browser can report it closed when it isn't.
        const until = Date.now() + WAIT_MS;
        while (!stopped && Date.now() < until) {
          await sleep(POLL_MS);
          let now: Awaited<ReturnType<SeaformsApi["webflowStatus"]>> | null = null;
          try { now = await api.webflowStatus(siteId); } catch (e) { if (e instanceof SignedOut) return signedOut; }
          // A new approval, not the connection as it was: one Webflow refused a change on still counts as connected.
          if (now?.status === "connected" && now.connectedAt !== was) return check();
          // They pressed Cancel on Webflow's page: say so now rather than waiting out the time.
          // Only a newer one: the server's latest can go back in time as old trips are swept (ISO times sort).
          if (now?.declinedAt && now.declinedAt > (wasDeclined ?? "")) {
            win.close();
            return { tone: "needs", text: `Webflow wasn't connected. ${ON_PAGE} It needs connecting to work once you publish.`, action: connect("Connect Webflow") };
          }
        }
        return { tone: "needs", text: `Webflow wasn't connected. ${ON_PAGE} It needs connecting to work once you publish.`, action: connect("Connect Webflow") };
      },
    };
  };

  const signedOut: SiteNotice = { tone: "needs", text: `${ON_PAGE} Sign in to Seaforms again, then press Update page to finish.` };

  const said = (problem: SiteScriptProblem): SiteNotice => {
    switch (problem) {
      case "reconnect": return { tone: "needs", text: `Webflow needs connecting again. ${ON_PAGE}`, action: connect("Connect Webflow") };
      case "refused": return { tone: "needs", text: `Webflow refused this change for this site. ${ON_PAGE} Reconnect with a Webflow account that can edit this site.`, action: connect("Reconnect") };
      case "wrong_site": return { tone: "needs", text: `Webflow didn't give Seaforms access to this site, so nothing was changed on it. ${ON_PAGE} Connect again and choose this site when Webflow asks.`, action: connect("Connect Webflow") };
      case "rate_limited": return { tone: "needs", text: `Webflow asked us to slow down. ${ON_PAGE} Try again in a minute.`, action: tryAgain() };
      case "down": return { tone: "needs", text: `Webflow didn't answer. ${ON_PAGE} Try again in a moment.`, action: tryAgain() };
      case "not_proven": return { tone: "needs", text: `Seaforms couldn't confirm you're in this site's Designer, so nothing was changed on it. ${ON_PAGE} Try again, or close and reopen the app.`, action: tryAgain() };
      default: return { tone: "needs", text: `Webflow didn't accept the script. ${ON_PAGE} Try again in a moment.`, action: tryAgain() };
    }
  };

  async function check(): Promise<SiteNotice | null> {
    let idToken: string;
    try { idToken = await deps.idToken(); } catch { return said("not_proven"); }
    try {
      const r = await api.webflowScript(siteId, idToken);
      switch (r.status) {
        case "current": return null;
        case "added": case "updated": return { tone: "ok", text: "Your form is on the page, with everything it needs. It goes live when you publish your site." };
        case "not_connected": return { tone: "needs", text: `One step left: connect Webflow so this form works once you publish. ${ON_PAGE}`, action: connect("Connect Webflow") };
        case "unavailable": return { tone: "needs", text: `Seaforms can't connect to Webflow just now. ${ON_PAGE} Try again later.`, action: tryAgain() };
        default: return said(r.problem);
      }
    } catch (e) {
      if (e instanceof SignedOut) return signedOut;
      return { tone: "needs", text: `Couldn't reach Seaforms to finish setting up. ${ON_PAGE} Try again in a moment.`, action: tryAgain() };
    }
  }

  /** A form already on the page was opened. Reads only: nothing changes until they press. */
  async function onOpen(): Promise<SiteNotice | null> {
    if (told.has(siteId)) return null;
    const now = await api.webflowStatus(siteId).catch(() => null);
    if (!now?.available || (now.status === "connected" && now.scriptVersion)) return null;
    told.add(siteId);
    if (now.status === "not_connected") return { tone: "needs", text: `One step left: connect Webflow so this form works once you publish. ${ON_PAGE}`, action: connect("Connect Webflow") };
    if (now.status === "reconnect") return said("reconnect");
    return { tone: "needs", text: `One step left: add Seaforms to this site so this form works once you publish. ${ON_PAGE}`, action: { label: "Add to site", busy: "Adding…", run: check } };
  }

  /**
   * When the panel opens on this site: if they installed Seaforms from Webflow's own pages (the
   * Marketplace, Apps) and the Designer proves it was them, it's offered, and becomes this site's
   * connection only when they press. Nothing is said otherwise.
   */
  async function offer(): Promise<SiteNotice | null> {
    if (told.has(`offer:${siteId}`)) return null;
    const idToken = await deps.idToken().catch(() => null);
    if (!idToken) return null;
    const r = await api.webflowClaim(siteId, idToken, true).catch(() => null);
    if (r?.status !== "claimable") return null;
    told.add(`offer:${siteId}`);
    return { tone: "needs", text: "You installed Seaforms on this site in Webflow. Connect it to this Seaforms workspace, so forms you put on its pages work once you publish.", action: { label: "Connect this site", busy: "Connecting…", run: claimNow } };
  }

  /** They pressed Connect this site: the install becomes the connection, with no second approval. */
  async function claimNow(): Promise<SiteNotice | null> {
    const again = (text: string): SiteNotice => ({ tone: "needs", text, action: connect("Connect Webflow") });
    let idToken: string;
    try { idToken = await deps.idToken(); } catch { return again("Seaforms couldn't confirm you're in this site's Designer. Connect Webflow instead, and approve Seaforms there."); }
    try {
      const r = await api.webflowClaim(siteId, idToken);
      if (r.status === "claimed" || r.status === "connected") return { tone: "ok", text: "Webflow is connected. Forms you put on this site's pages work once you publish." };
      return again("That install can't be used any more. Connect Webflow instead, and approve Seaforms there.");
    } catch (e) {
      if (e instanceof SignedOut) return { tone: "needs", text: "Sign in to Seaforms again, then press Connect this site." };
      return { tone: "needs", text: "Couldn't reach Seaforms. Try again in a moment.", action: { label: "Connect this site", busy: "Connecting…", run: claimNow } };
    }
  }

  /** Remove Seaforms from this site, once they've confirmed in the panel. Says what happened. */
  async function remove(): Promise<SiteNotice & { removed: boolean }> {
    const unchanged = (why: string) => ({ tone: "needs" as const, text: `${why} Nothing was changed.`, removed: false });
    let idToken: string;
    try { idToken = await deps.idToken(); } catch { return unchanged("Seaforms couldn't confirm you're in this site's Designer. Close and reopen the app, then try again."); }
    try {
      const r = await api.webflowRemove(siteId, idToken);
      if (r.status === "not_connected") return { tone: "ok", text: "Seaforms isn't connected to this site, so there's nothing to take off. You can uninstall the app.", removed: true };
      if (r.status === "problem") {
        switch (r.problem) {
          case "not_proven": return unchanged("Seaforms couldn't confirm you're in this site's Designer. Close and reopen the app, then try again.");
          case "wrong_site": return unchanged("Seaforms is connected to a different Webflow site from this one.");
          // Its grant is over, so Seaforms can't confirm this site or take anything off it from here.
          case "reconnect": return unchanged("Webflow no longer lets Seaforms reach this site, so it can't confirm the site or take its script off from here. You can remove the script in your site's custom code settings, and disconnect Webflow in the Seaforms app, in Settings, Connections.");
          case "rate_limited": return unchanged("Webflow asked us to slow down. Try again in a minute.");
          case "down": return unchanged("Webflow didn't answer. Try again in a moment.");
          default: return unchanged("Webflow didn't accept the change. Try again in a moment.");
        }
      }
      if (r.script === "still_used") return { tone: "needs", text: "Webflow is disconnected. Another Seaforms workspace still uses this site, so its script stays until that workspace removes Seaforms too.", removed: true };
      if (r.script === "could_not_remove") return { tone: "needs", text: "Webflow is disconnected, but Webflow no longer lets Seaforms change this site, so its script couldn't come off. You can remove it in your site's custom code settings.", removed: true };
      return { tone: "ok", text: "Seaforms is off this site. Publish your site to make it live: forms already on your pages stay as page content, and stop sending. You can uninstall the app now.", removed: true };
    } catch (e) {
      if (e instanceof SignedOut) return unchanged("Sign in to Seaforms again, then try again.");
      return unchanged("Couldn't reach Seaforms. Try again in a moment.");
    }
  }
  return { afterPlace: check, onOpen, offer, remove };
}

/** Before Remove Seaforms from this site, what it does, in plain words (the panel asks; no browser dialog). */
export const WEBFLOW_REMOVE = {
  label: "Remove Seaforms from this site",
  ask: "Seaforms takes its script off this site, disconnects Webflow and signs you out here. The change goes live the next time you publish your site. Forms already on your pages stay there as page content, but stop sending once you publish. Your forms and submissions stay in your Seaforms account.",
  confirm: "Remove from this site",
} as const;

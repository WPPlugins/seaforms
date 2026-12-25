/**
 * The funnel from seaforms.io into the app, counted in the marketing site's own Plausible site
 * (docs/app.md §12): sign-ups, workspaces, a workspace's first form published, and plans bought.
 * Sent from our servers, on the request the person's own browser made, so an ad blocker doesn't
 * lose it and Plausible joins it to the visit it began on seaforms.io (its visitor is a hash of the
 * site, the IP address and the browser, plausible.io/data-policy). Nothing about the person or what
 * they made is ever in it: each event has a fixed address on the app's host and, at most, one of a
 * few fixed words as a property. No cookies, nothing kept in the browser.
 *
 * Where someone came from (?ref=badge, ?utm_source=…) rides along in the address from the site's
 * sign-in links to the app's sign-in and into the sign-up's address, so a visit that starts there
 * (the site's visit over half an hour ago, or never counted) still has its source.
 */
import { brand } from "./index.ts";

/** The query keys Plausible reads a source from (plausible.io/docs, "Traffic sources"), and the only ones carried. */
export const SOURCE_KEYS = ["ref", "source", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;
export type Source = Partial<Record<(typeof SOURCE_KEYS)[number], string>>;

/** No campaign name is longer; anything past it is cut. */
const LONGEST = 100;

/**
 * The source in an address's query, or in what a browser sent (a sign-in's body, Google's OAuth
 * state): only SOURCE_KEYS, each a one-line, non-empty string of at most 100 characters. Null when
 * there's none, so a visit with no campaign carries nothing.
 */
export function sourceOf(from: unknown): Source | null {
  if (!from || typeof from !== "object") return null;
  const read = (key: string) => (from instanceof URLSearchParams ? from.get(key) : (from as Record<string, unknown>)[key]);
  const source: Source = {};
  for (const key of SOURCE_KEYS) {
    const value = read(key);
    if (typeof value !== "string") continue;
    const clean = value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, LONGEST);
    if (clean) source[key] = clean;
  }
  return Object.keys(source).length ? source : null;
}

/**
 * `href` with the source added to its query (a key it already has keeps its own value), or exactly
 * as it was with none. Works for absolute and relative links; a fragment stays at the end.
 */
export function withSource(href: string, source: Source | null | undefined): string {
  if (!source) return href;
  const hashAt = href.indexOf("#");
  const [path, hash] = hashAt === -1 ? [href, ""] : [href.slice(0, hashAt), href.slice(hashAt)];
  const queryAt = path.indexOf("?");
  const q = new URLSearchParams(queryAt === -1 ? "" : path.slice(queryAt + 1));
  let added = false;
  for (const key of SOURCE_KEYS) {
    const value = source[key];
    if (value && !q.has(key)) { q.set(key, value); added = true; }
  }
  if (!added) return href;
  return `${queryAt === -1 ? path : path.slice(0, queryAt)}?${q}${hash}`;
}

/** The goals, as named in Plausible (Settings, Goals: Custom event). */
export const FUNNEL_GOALS = ["Signup", "Workspace created", "Form published", "Plan purchased"] as const;
export type FunnelGoal = (typeof FUNNEL_GOALS)[number];

/** Each event's fixed address on the app's host: never a workspace, a form or anyone's id. */
const PATHS: Record<FunnelGoal, string> = {
  Signup: "/signup",
  "Workspace created": "/workspace-created",
  "Form published": "/form-published",
  "Plan purchased": "/plan-purchased",
};

/** What a property can say: one of a few fixed words. */
export type FunnelProps = { platform?: "framer" | "webflow" | "wordpress" | "react"; plan?: "starter" | "pro" | "agency" };

/**
 * An event to count: a goal, or the page view of a goal's address (a sign-up is both, so it can
 * start a visit with its source, as only a visit's first page view sets one).
 */
export type FunnelEvent = { goal: FunnelGoal; pageview?: true; props?: FunnelProps; source?: Source | null };

/** The site's platform as the funnel names it: a site built with code is "react". */
export const funnelPlatform = (platform: string): FunnelProps["platform"] =>
  platform === "framer" || platform === "webflow" || platform === "wordpress" ? platform : "react";

const loopback = (ip: string) => ip === "::1" || ip.startsWith("127.") || ip === "0:0:0:0:0:0:0:1";

/**
 * Plausible's events API request for `event` on Plausible site `domain` (plausible.io/docs/events-api),
 * made from the browser's own request (`from`): its User-Agent, and its IP address as Cloudflare
 * saw it (CF-Connecting-IP) as X-Forwarded-For, which Plausible needs to count the same visitor
 * and which it hashes and never keeps. Null when that request has neither, or came from this
 * machine: Plausible would drop it, or count us. No referrer: the app is never the source.
 */
export function funnelRequest(domain: string, event: FunnelEvent, from: Headers): Request | null {
  const agent = from.get("user-agent")?.trim();
  const ip = from.get("cf-connecting-ip")?.trim();
  if (!agent || !ip || loopback(ip)) return null;
  const body = {
    name: event.pageview ? "pageview" : event.goal,
    url: withSource(`${brand.app}${PATHS[event.goal]}`, event.source),
    domain,
    ...(!event.pageview && event.props && Object.keys(event.props).length ? { props: event.props } : {}),
  };
  return new Request("https://plausible.io/api/event", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": agent, "X-Forwarded-For": ip },
    body: JSON.stringify(body),
  });
}

/**
 * Sends `events` in order (a sign-up's page view before its event, so the page view starts the
 * visit when one is needed), each given up on after 5 seconds. Never throws: a count that doesn't
 * arrive never gets in the way of what the person did. Nothing at all when `domain` is empty (this
 * machine, the tests), so only a Worker configured for production counts.
 */
export async function sendFunnel(domain: string | undefined, from: Headers | null | undefined, events: FunnelEvent[], send: (req: Request) => Promise<Response> = (req) => fetch(req, { signal: AbortSignal.timeout(5_000) })): Promise<void> {
  if (!domain || !from) return;
  for (const event of events) {
    const req = funnelRequest(domain, event, from);
    if (!req) return;
    try {
      const res = await send(req);
      if (res.status !== 202) console.error(JSON.stringify({ msg: "Plausible didn't take a funnel event", goal: event.goal, status: res.status }));
    } catch (err) {
      console.error(JSON.stringify({ msg: "funnel event not sent", goal: event.goal, error: String(err).slice(0, 200) }));
    }
  }
}

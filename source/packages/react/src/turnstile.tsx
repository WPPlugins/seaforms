/**
 * Cloudflare Turnstile as the human check (human-check.ts): a tiny frame on our forms host, loaded
 * once the visitor starts. It runs invisibly and shows itself only if Cloudflare asks for a click; its
 * one-time token renews the session as verified. Everywhere a frame is allowed, so not in the Webflow
 * live-site script, which uses proof-of-work.ts.
 */
import { useEffect, useRef, useState } from "react";
import type { HumanCheck, HumanCheckHost, HumanCheckView } from "./human-check.ts";

function useTurnstile({ session, renew, done }: HumanCheckHost): HumanCheckView {
  const [open, setOpen] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const src = session && !session.human && session.turnstileFrame ? `${session.turnstileFrame}?origin=${encodeURIComponent(location.origin)}` : undefined;
  const latest = useRef({ renew, done });
  latest.current = { renew, done };

  // Messages from the check's frame, and only from it.
  useEffect(() => {
    if (!src) return;
    const from = new URL(src).origin;
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; event?: string; token?: unknown };
      if (e.origin !== from || !frame.current || e.source !== frame.current.contentWindow || d?.type !== "seaforms:turnstile") return;
      if (d.event === "interactive") setOpen(true);
      if (d.event === "token" && typeof d.token === "string") {
        latest.current.renew({ turnstile: d.token }).then((s) => { if (s.human) latest.current.done(); }).catch(() => { /* stays unchecked: what it sends is kept as spam, never lost */ });
        setOpen(false);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [src]);

  if (!src) return {};
  return {
    open,
    frame: <iframe ref={frame} src={src} title="Spam check by Cloudflare" data-sf-check="" {...(!open ? { tabIndex: -1, "aria-hidden": true } : {})} />,
  };
}

export const turnstile: HumanCheck = { kind: "turnstile", use: useTurnstile };

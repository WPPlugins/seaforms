/**
 * Proof of work as the human check (human-check.ts), for the Webflow live-site script: no frame, no
 * checkbox, nothing loaded from anyone else. Once the visitor starts, the server hands the session a
 * signed challenge (ALTCHA's protocol, apps/api/src/proof-of-work.ts); this solves it in the page with
 * altcha-lib's own solver (MIT, bundled into our script), using the browser's WebCrypto, which works
 * off the page's thread, so typing never stutters. It takes about a second on a laptop and up to
 * about 13 seconds on a slow phone, from their first touch, usually done before Send. Nothing is drawn: it takes no room.
 */
import { solveChallenge, type Challenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/web/pbkdf2";
import { useEffect, useRef } from "react";
import type { HumanCheck, HumanCheckHost, HumanCheckView } from "./human-check.ts";

/** A challenge that's run out or been used comes back with a new one; past this many, it's left (kept as spam, never lost). */
const TRIES = 3;

function useProofOfWork({ session, renew, done }: HumanCheckHost): HumanCheckView {
  const latest = useRef({ renew, done });
  latest.current = { renew, done };
  const first = session && !session.human ? session.challenge : undefined;

  useEffect(() => {
    if (!first) return;
    const stop = new AbortController();
    void (async () => {
      let challenge = first as Challenge | undefined;
      for (let i = 0; i < TRIES && challenge; i++) {
        // No timeout of its own: Send waits a while for it, and sends without it after that.
        const solution = await solveChallenge({ challenge, controller: stop, deriveKey, timeout: 0 }).catch(() => null);
        if (stop.signal.aborted) return;
        const s = solution ? await latest.current.renew({ proof: { challenge, solution } }).catch(() => null) : null;
        if (!s || s.human) break;
        challenge = s.challenge as Challenge | undefined;
      }
      latest.current.done();
    })();
    return () => stop.abort();
  }, [first]);

  return {};
}

/**
 * How long Send waits for a challenge still being solved: the slowest challenge's whole solve on a slow
 * phone (about 13.5 s at 20x CPU throttling, apps/api/src/proof-of-work.ts), so a real visitor isn't kept as spam.
 */
const WAIT_AT_SEND = 15_000;

export const proofOfWork: HumanCheck = { kind: "proof-of-work", waitAtSend: WAIT_AT_SEND, use: useProofOfWork };

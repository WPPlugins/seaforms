/**
 * Waiting for a sign-in code to be approved (the device flow, RFC 8628 §3.4 and §3.5), written once
 * for the builders and the CLI. Each asks for the token in its own way and says the outcome in its
 * own words; the waiting is the same: `slow_down` adds 5 seconds for good (more if the server asks),
 * and a server that can't be reached, or is busy, is waited for like a code not approved yet.
 */

/** The seconds a `Retry-After` header asks for, kept to 1 to 300; null without one, or when it isn't a number of seconds. */
export function retryAfterSeconds(header: string | null): number | null {
  const n = Number(header);
  return header !== null && Number.isFinite(n) && n > 0 ? Math.min(300, Math.max(1, n)) : null;
}

/** One answer from the token endpoint: status 0 when it couldn't be reached. */
export interface TokenAnswer { status: number; body: Record<string, unknown>; retryAfter?: number | null }

/** How the wait ended without a token: out of time, refused on the approval page, or anything else the server said. */
export class DeviceSignInEnded extends Error {
  readonly reason: "expired" | "denied" | "refused";
  /** RFC 8628's error, as the server sent it (`expired_token`, `access_denied`, …). */
  readonly error: string;
  readonly status: number;
  /** The server's own words, when it sent some. */
  readonly description: string | undefined;
  constructor(reason: DeviceSignInEnded["reason"], error: string, status: number, description?: string) {
    super(reason === "expired" ? "That sign-in ran out of time." : reason === "denied" ? "That sign-in was cancelled." : "That sign-in couldn't finish.");
    this.reason = reason;
    this.error = error;
    this.status = status;
    this.description = description;
  }
}

export interface DeviceWait {
  /** Asks the token endpoint once. */
  ask: () => Promise<TokenAnswer>;
  /** Seconds between asks, and until the code expires, as the server said when it gave the code. */
  interval: number;
  expiresIn: number;
  sleep: (ms: number) => Promise<void>;
  now?: () => number;
  /** True once the person gave up waiting (closed the panel): the wait ends with null. */
  stopped?: () => boolean;
}

/** The access token once the code is approved, or null if the wait was stopped. Throws DeviceSignInEnded otherwise. */
export async function waitForDeviceToken(w: DeviceWait): Promise<string | null> {
  const now = w.now ?? Date.now;
  const deadline = now() + w.expiresIn * 1000;
  let interval = w.interval;
  for (;;) {
    await w.sleep(interval * 1000);
    if (w.stopped?.()) return null;
    if (now() > deadline) throw new DeviceSignInEnded("expired", "expired_token", 0);
    const t = await w.ask().catch((): TokenAnswer => ({ status: 0, body: {} }));
    if (w.stopped?.()) return null;
    if (t.status === 200 && typeof t.body.access_token === "string" && t.body.access_token) return t.body.access_token;
    const error = t.status === 0 || t.status >= 500 ? "authorization_pending" : String(t.body.error ?? "");
    if (error === "authorization_pending") continue;
    if (error === "slow_down") { interval = Math.min(300, Math.max(interval + 5, t.retryAfter ?? 0)); continue; }
    const description = typeof t.body.error_description === "string" ? t.body.error_description : undefined;
    throw new DeviceSignInEnded(error === "access_denied" ? "denied" : error === "expired_token" ? "expired" : "refused", error || "server_error", t.status, description);
  }
}

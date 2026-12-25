/**
 * The builder's `fetch`: every call to Seaforms goes to the plugin's own route instead
 * (includes/relay.php), through WordPress's client (its cookie sign-in and REST nonce), and PHP sends
 * it on with this person's Seaforms sign-in. What comes back is our server's answer as it sent it,
 * marked `Seaforms-Relay: 1`.
 *
 * Anything unmarked is WordPress's own: an expired nonce is renewed once, the way WordPress's client
 * does; anything else (signed out of WordPress, not allowed) is said as a problem the builder shows,
 * never as Seaforms signing out.
 */

/** Our API's path (with its query), as the builder asks for it: `SeaformsApi` runs with an empty base. */
export async function relayFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const res = await viaWordPress(String(input), init);
  if (res.headers.get("Seaforms-Relay") === "1" || res.ok) return res;
  const said = (await res.clone().json().catch(() => ({}))) as { code?: unknown; message?: unknown };
  if (said.code === "rest_cookie_invalid_nonce" && (await renewNonce())) {
    const again = await viaWordPress(String(input), init);
    if (again.headers.get("Seaforms-Relay") === "1" || again.ok) return again;
  }
  const detail = res.status === 401 || res.status === 403 || said.code === "rest_cookie_invalid_nonce"
    ? "WordPress didn't let that through: you may have been signed out of WordPress. Reload this page and try again."
    : "WordPress couldn't pass that on to Seaforms. Reload this page and try again.";
  // Never a 401: that would be Seaforms signing this person out.
  return new Response(JSON.stringify({ code: "wordpress", detail }), { status: res.status === 401 ? 403 : res.status, headers: { "Content-Type": "application/json" } });
}

async function viaWordPress(to: string, init: RequestInit): Promise<Response> {
  try {
    return await wp.apiFetch<Response>({
      path: `/seaforms/v1/relay?to=${encodeURIComponent(to)}`,
      method: init.method ?? "GET",
      headers: (init.headers ?? {}) as Record<string, string>,
      ...(typeof init.body === "string" ? { body: init.body } : {}),
      ...(init.signal ? { signal: init.signal } : {}),
      parse: false,
    });
  } catch (e) {
    // Not parsed, WordPress's client throws the answer itself when it isn't a 2xx.
    if (e instanceof Response) return e;
    throw e;
  }
}

/** A fresh REST nonce, as WordPress's own client gets one (admin-ajax's rest-nonce). */
async function renewNonce(): Promise<boolean> {
  const at = wp.apiFetch.nonceEndpoint;
  if (!at || !wp.apiFetch.nonceMiddleware) return false;
  try {
    const r = await fetch(at, { credentials: "same-origin" });
    if (!r.ok) return false;
    wp.apiFetch.nonceMiddleware.nonce = await r.text();
    return true;
  } catch {
    return false;
  }
}

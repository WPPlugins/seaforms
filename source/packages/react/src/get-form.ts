/**
 * getForm: a published form, fetched while the site builds, for sites whose forms someone else
 * edits (an agency's client changes their quote form, publishes, and the next build has it). The
 * form still ends up in the page's HTML: nothing is fetched while a visitor's page loads.
 *
 * It asks the Management API for the form's latest revision (api.md §8.5, the call
 * `npx seaforms pull` makes) and returns exactly what the form's file would hold (core's
 * `formFile`, as the app's download and the CLI write it), so `<Form schema={await getForm(…)} />`
 * draws the same as an imported file.
 *
 * It runs only where secrets are safe: never where `window` exists. The key goes only to https,
 * or to this computer for testing, and never follows a redirect. Every failure throws a
 * SeaformsError worded for a build log, so a build stops rather than ship a page without its
 * form. No message, stack or property ever holds the key.
 *
 * `getForm` is exported from `@seaforms/react/server` (server.ts), never from the package's main entry.
 */
import { formFile, FormIdRe, type FormDefinition } from "@seaforms/core";
import { DEFAULT_API, prepareDefinition, unsupportedFeatures } from "./definition.ts";

/** What getForm passes on to `fetch`. It sets the method, the headers and redirects itself. */
export type GetFormFetchInit = Omit<RequestInit, "method" | "body" | "headers" | "redirect"> & {
  /** Next.js App Router's cache settings: `{ revalidate: 3600, tags: ["seaforms:frm_…"] }`. */
  next?: { revalidate?: number | false; tags?: string[] };
};

export interface GetFormOptions {
  /**
   * An API key (`sfk_…`) from the Seaforms app, Settings → API keys, with Read forms ticked and
   * the form's site chosen. Read it from the build's environment, such as
   * `process.env.SEAFORMS_API_KEY`; never write it into your code.
   */
  apiKey: string | undefined;
  /** The Seaforms server. Default `https://api.seaforms.io`. */
  api?: string;
  /** Passed to `fetch`, for your framework's caching: Next.js's `next: { revalidate, tags }`, or `cache`. */
  fetchInit?: GetFormFetchInit;
}

export type SeaformsErrorCode =
  | "browser" | "no_key" | "bad_key" | "dev_token" | "bad_id" | "unsafe_address"
  | "unauthenticated" | "forbidden" | "workspace_deleted" | "not_found" | "not_published" | "refused"
  | "rate_limited" | "unavailable" | "network" | "redirect" | "timeout" | "unreadable" | "cant_draw";

/** Why getForm stopped, said for a build log. Never holds the API key. */
export class SeaformsError extends Error {
  override readonly name = "SeaformsError";
  readonly code: SeaformsErrorCode;
  /** The HTTP status Seaforms answered with, or 0 when it didn't answer. */
  readonly status: number;
  constructor(message: string, code: SeaformsErrorCode, status = 0) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** What the tests swap out: the network, waiting, and how long one try may take. */
export interface Deps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  sleep: (ms: number) => Promise<void>;
  timeoutMs: number;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
const MAKE_KEY = "Make one in the Seaforms app under Settings → API keys: choose the form's site, and leave only Read forms ticked";

/** getForm's work, with the network and the clock swappable for tests. server.ts exports `getForm`. */
export async function fetchForm<T = FormDefinition>(formId: string, options: GetFormOptions, deps: Partial<Deps> = {}): Promise<T> {
  const d: Deps = {
    // Looked up on each call, not kept: Next.js replaces the global fetch with its caching one.
    fetch: (url, init) => globalThis.fetch(url, init),
    sleep: (ms) => new Promise<void>((done) => setTimeout(done, ms)),
    timeoutMs: 30_000,
    ...deps,
  };
  const name = typeof formId === "string" && FormIdRe.test(formId) ? formId : null;
  const call = `getForm(${name ? `"${name}"` : "…"})`;

  // In a browser the key would be anyone's (and the framework has already blanked it).
  if (typeof window !== "undefined") {
    throw new SeaformsError(`${call} can't run in a browser: it needs an API key, and anything in a browser is public. Call it where your site builds, such as a Next.js server component or an Astro page's frontmatter.`, "browser");
  }
  const key = typeof options?.apiKey === "string" ? options.apiKey.trim() : "";
  if (!key) throw new SeaformsError(`${call} needs an API key. ${MAKE_KEY}. Set it as SEAFORMS_API_KEY where your site builds, and pass it as apiKey.`, "no_key");
  if (key.startsWith("sfd_")) throw new SeaformsError(`${call} was given a dev token (sfd_…), which is only for trying forms on localhost. It needs an API key (sfk_…). ${MAKE_KEY}.`, "dev_token");
  // A space, a line break or anything else a header can't carry: fetch's own error would puzzle.
  if (!/^[\x21-\x7e]+$/.test(key)) throw new SeaformsError(`The API key given to ${call} has a space, a line break or a character API keys don't have. Copy it again from where you saved it.`, "bad_key");
  if (!name) {
    // Never repeat what was given: it may be the key, passed first by mistake.
    throw new SeaformsError(typeof formId === "string" && /^sf[kd]_/.test(formId)
      ? "getForm was given an API key where the form's id goes. Pass the form's id first (it looks like frm_7f3kq2m4xa), and the key as apiKey."
      : "getForm was given something that isn't a form's id. A form's id looks like frm_7f3kq2m4xa: copy it from the form's page in the Seaforms app, under its name.", "bad_id");
  }
  const origin = apiOrigin(options.api ?? DEFAULT_API, call);
  const host = new URL(origin).host;

  /** One GET with the key. Out of reach, too slow and a redirect each become a SeaformsError. */
  const ask = async (path: string, init: GetFormFetchInit): Promise<Response> => {
    const { headers: _h, method: _m, body: _b, redirect: _r, ...rest } = init as RequestInit & GetFormFetchInit;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, fail) => {
      timer = setTimeout(() => fail(new SeaformsError(`Seaforms at ${host} didn't answer within ${Math.round(d.timeoutMs / 1000)} seconds, so ${call} stopped. Try the build again.`, "timeout")), d.timeoutMs);
    });
    try {
      // A race, not an abort signal: a signal would change how Next.js caches the call.
      return await Promise.race([
        d.fetch(`${origin}${path}`, { ...rest, method: "GET", headers: { Accept: "application/json", Authorization: `Bearer ${key}` }, redirect: "error" }),
        late,
      ]);
    } catch (err) {
      if (err instanceof SeaformsError) throw err;
      // Their own signal stopped it: theirs to handle, as it is.
      if (init.signal?.aborted) throw init.signal.reason;
      if (/redirect/i.test(said(err))) throw new SeaformsError(`Seaforms at ${host} answered with a redirect, so ${call} stopped: the API key only goes to the address it's for. Check the api address.`, "redirect");
      const why = errorCode(err);
      throw new SeaformsError(`${call} couldn't reach Seaforms at ${host}${why ? ` (${why})` : ""}. Check the connection where your site builds, then try again.`, "network");
    } finally {
      clearTimeout(timer);
    }
  };

  /** The latest revision, with one more try when it's worth one: out of reach, slow, busy or briefly down. */
  const latest = async (): Promise<Response> => {
    for (let attempt = 1; ; attempt++) {
      let r: Response | null = null;
      let failed: SeaformsError;
      try {
        r = await ask(`/v1/forms/${name}/revisions/latest`, options.fetchInit ?? {});
        if (r.status !== 429 && r.status < 500) return r;
        failed = refusal(r, call, await problemOf(r));
      } catch (err) {
        if (!(err instanceof SeaformsError) || (err.code !== "network" && err.code !== "timeout")) throw err;
        failed = err;
      }
      if (attempt === 2) throw failed;
      const after = Number(r?.headers.get("Retry-After"));
      await d.sleep(Math.min(60, after > 0 ? after : 2) * 1000);
    }
  };

  const r = await latest();
  if (r.status === 404) {
    // One 404 means both "no such form here" and "not published yet": ask which, to say what to do.
    const form = (await ask(`/v1/forms/${name}`, {}).then((f) => (f.ok ? f.json() : null)).catch(() => null)) as { latestRevision?: unknown } | null;
    if (form?.latestRevision === null) throw new SeaformsError(`Form ${name} hasn't been published yet, so there's nothing to put on the page. Publish it in the Seaforms app, then build again.`, "not_published", 404);
    throw new SeaformsError(`Seaforms has no form ${name} that this API key can see. Check the form's id, and that the key is for the site the form is on (or every site).`, "not_found", 404);
  }
  if (!r.ok) throw refusal(r, call, await problemOf(r));

  const unreadable = () => new SeaformsError(`Seaforms sent something for ${name} that isn't its published form, so ${call} stopped. Try the build again.`, "unreadable", r.status);
  const body = (await r.json().catch(() => null)) as { definition?: unknown } | null;
  const def = body && typeof body === "object" ? body.definition : undefined;
  if (!def || typeof def !== "object" || Array.isArray(def)) throw unreadable();
  const { id, schemaVersion } = def as { id?: unknown; schemaVersion?: unknown };
  if (id !== name) throw new SeaformsError(`Seaforms sent another form's file for ${name}, so ${call} stopped. Try the build again.`, "unreadable", r.status);
  // A new schemaVersion is a breaking change (schema §18): this renderer can't read it at all.
  if (typeof schemaVersion === "number" && schemaVersion > 1) {
    throw new SeaformsError(`Form ${name} was published by a newer Seaforms (schema version ${schemaVersion}) than this @seaforms/react can draw. Update @seaforms/react, then build again.`, "cant_draw", r.status);
  }
  if (schemaVersion !== 1) throw unreadable();
  let missing: string[];
  try {
    missing = unsupportedFeatures(prepareDefinition(def));
  } catch {
    throw unreadable();
  }
  // The page would show "This form needs an update to display" in the form's place: better the build stops.
  if (missing.length) throw new SeaformsError(`Form ${name} uses ${and(missing)}, which this version of @seaforms/react can't show yet. Update @seaforms/react, then build again.`, "cant_draw", r.status);

  // Exactly the file's contents: the same bytes the app's download and `npx seaforms pull` write.
  return JSON.parse(formFile(def, name).text) as T;
}

const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const said = (err: unknown) => {
  const e = err as { message?: unknown; cause?: { message?: unknown } } | null;
  return `${String(e?.message ?? "")} ${String(e?.cause?.message ?? "")}`;
};
/** A network error's own short code, like ENOTFOUND or ECONNREFUSED, when it has one. */
const errorCode = (err: unknown) => {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  const c = e?.cause?.code ?? e?.code;
  return typeof c === "string" && /^[A-Z][A-Z0-9_]{2,39}$/.test(c) ? c : "";
};

/**
 * Where the key may go: https, or http on this computer. Never repeats the whole address, which
 * could have a password in it.
 */
function apiOrigin(raw: string, call: string): string {
  let u: URL | null = null;
  try { u = new URL(raw); } catch { /* not an address */ }
  if (!u) throw new SeaformsError(`The api address given to ${call} isn't a web address.`, "unsafe_address");
  if (u.username || u.password) throw new SeaformsError(`Take the user name and password out of the api address given to ${call}.`, "unsafe_address");
  if (u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK.has(u.hostname))) return u.origin;
  throw new SeaformsError(`The api address given to ${call} has to start with https:// (or be this computer, for testing), so no one can read the API key on the way. This one is ${u.protocol}//${u.host}.`, "unsafe_address");
}

interface Problem { code: string; detail: string }
async function problemOf(r: Response): Promise<Problem> {
  const b = (await r.json().catch(() => ({}))) as { code?: unknown; detail?: unknown } | null;
  return { code: typeof b?.code === "string" ? b.code : "", detail: typeof b?.detail === "string" ? b.detail.replace(/\s+/g, " ").trim() : "" };
}

/** A refusal from Seaforms (api.md §2.5), said for a build log. */
function refusal(r: Response, call: string, p: Problem): SeaformsError {
  if (r.status === 401) return new SeaformsError(`Seaforms didn't accept the API key given to ${call}: it may have been revoked, or copied only in part. Check it in the Seaforms app under Settings → API keys, or make a new one there for the form's site, with Read forms ticked.`, "unauthenticated", 401);
  if (r.status === 403 && p.code === "workspace_deleted") return new SeaformsError(`${call}: ${p.detail || "This workspace was deleted. For 7 days an owner can restore it in the Seaforms app."}`, "workspace_deleted", 403);
  if (r.status === 403) return new SeaformsError(`The API key given to ${call} can't read forms. ${MAKE_KEY}.`, "forbidden", 403);
  if (r.status === 429) return new SeaformsError(`Seaforms is busy with this API key's requests, so ${call} stopped. Wait a minute, then build again.`, "rate_limited", 429);
  if (r.status >= 500) return new SeaformsError(`Seaforms couldn't answer just now (${r.status}), so ${call} stopped rather than build the page without its form. Try the build again in a moment.`, "unavailable", r.status);
  return new SeaformsError(`Seaforms refused ${call} (${r.status}${p.detail ? `: ${p.detail}` : ""}).`, "refused", r.status);
}

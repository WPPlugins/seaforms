/**
 * What an error report may carry, the same for the API Worker, the app Worker and the app in the
 * browser (docs/sentry.md): the error, its stack, the release, the environment, the person's id and
 * the workspace's and site's ids. Nothing a person wrote or reads: no form answers, no email or
 * name, no request or response body, no headers, cookies or query strings, no local variables,
 * nothing clicked or logged before the error, and no token from an address.
 *
 * Pure rules with no error-reporting SDK in them, so anything can import and test them. Only the
 * three files that set reporting up import the SDK (apps/api/src/sentry.ts, apps/app/worker/sentry.ts
 * and apps/app/src/lib/error-reports.ts); `scripts/no-error-reporting.ts` keeps it out of everything
 * else. Imported as `@seaforms/core/error-report`, never through core's main entry, so nothing that
 * draws a form carries even these rules.
 */

/** Each SDK's data collection switched off but for the stack (its `dataCollection` option). */
export const reportedData = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [] as never[],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
};

/**
 * Whether a Worker reports at all: only with its DSN secret, and only where it runs as Seaforms
 * itself (its APP_ORIGIN is an https address that isn't this machine). Local runs, `wrangler dev`,
 * the tests and the e2e suites never report, even with a DSN in their settings.
 */
export function reportsErrors(env: { SENTRY_DSN?: string | undefined; APP_ORIGIN?: string | undefined }): boolean {
  if (!env.SENTRY_DSN || !env.APP_ORIGIN) return false;
  let url: URL;
  try { url = new URL(env.APP_ORIGIN); } catch { return false; }
  return url.protocol === "https:" && !local(url.hostname);
}

const local = (host: string) => host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");

/** Our own hosts, whose paths hold no secret but the ones below. Anyone else's address is only its origin. */
const ours = (host: string) => host === "seaforms.io" || host.endsWith(".seaforms.io") || local(host);

/**
 * The paths whose next part is a secret: an email's confirm and unsubscribe links
 * (forms.seaforms.io/confirm/<token>, /unsubscribe/<token>), the signed error page a form without
 * JavaScript lands on (/e/<ref>), an invitation (app.seaforms.io/invite/<id>) and Better Auth's
 * password reset. Resume links carry theirs in the fragment and sign-in codes in the query, which
 * are never kept.
 */
const tokenAfter = new Set(["confirm", "unsubscribe", "e", "invite", "reset-password"]);

/**
 * An address as a report may show it: no query or fragment, a token in its path replaced, and
 * files.seaforms.io's whole path (a file's capability and its visitor-given name) gone. Anyone
 * else's address is only its origin: an owner's webhook or a provider's path can hold their secret.
 */
export function reportedAddress(address: string): string {
  const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(address);
  let url: URL;
  try {
    url = new URL(address, "http://relative.invalid");
  } catch {
    return "[address]";
  }
  if (absolute && !ours(url.hostname)) return url.origin;
  if (absolute && url.hostname.startsWith("files.")) return `${url.origin}/:token`;
  const parts = url.pathname.split("/").map((part, i, all) => {
    if (part.startsWith("sfk_")) return ":token";
    return i > 0 && tokenAfter.has(all[i - 1] ?? "") && part ? ":token" : part;
  });
  const path = parts.join("/");
  return absolute ? `${url.origin}${path}` : path;
}

/**
 * An error's own words as a report may show them: every address cut down as above, and anything
 * that could be someone's (an email, an API key, a bearer token, a signed token, any quoted value,
 * since a message can echo what a visitor typed: `"jane@example.com" is not valid`) left out.
 */
export function reportedText(text: string): string {
  return text
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>()]*[^\s"'<>().,;:!?]/gi, (address) => reportedAddress(address))
    .replace(/[^\s"'<>()@:/]+@[^\s"'<>()@]+\.[a-z]{2,}/gi, "<email>")
    .replace(/\bsfk_[A-Za-z0-9_-]+/g, "sfk_…")
    .replace(/\b(Bearer|Basic) [A-Za-z0-9._~+/=-]{8,}/g, "$1 …")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*){0,2}/g, "<token>")
    .replace(/"[^"\n]*"/g, '"…"')
    .replace(/(^|[\s(:=,\[])'[^'\n]+'(?=$|[\s),.;:\]])/g, "$1'…'");
}

/**
 * What a line logged with console.error may send, in our own words only. The Workers log one JSON
 * object a line: only its `msg` is sent, never its other fields (an error's words, ids, a provider's
 * answer). A line marked `reported: true` was reported already, with its stack, so it isn't sent
 * again; a line with no `msg` (the API's own request failure, reported where it's caught) has no
 * words of ours, so it isn't sent either. Any other text, such as a library's, is cut down.
 * `null` means the line isn't sent.
 */
export function loggedWords(arg: string): string | null {
  const text = arg.trim();
  if (text.startsWith("{")) {
    try {
      const line = JSON.parse(text) as { msg?: unknown; reported?: unknown };
      if (line && typeof line === "object") {
        if (line.reported === true) return null;
        return typeof line.msg === "string" ? reportedText(line.msg) : null;
      }
    } catch { /* not one of ours: cut down below */ }
  }
  return reportedText(arg);
}

type Crumb = { category?: string; type?: string; message?: string; data?: Record<string, unknown> };

export type Reportable = {
  request?: { method?: string; url?: string; data?: unknown; query_string?: unknown; cookies?: unknown; headers?: unknown; env?: unknown };
  user?: { id?: string | number };
  transaction?: string;
  logger?: string;
  message?: string;
  logentry?: { message?: string; params?: unknown[] };
  extra?: unknown;
  contexts?: Record<string, unknown>;
  breadcrumbs?: Crumb[];
  exception?: { values?: { type?: string; value?: string; stacktrace?: { frames?: { filename?: string; abs_path?: string; vars?: unknown }[] } }[] };
};

const keptCrumbs = new Set(["navigation", "fetch", "xhr"]);
/** What a kept breadcrumb says: the call or the move, never a fragment or a body. */
const crumbData = ["method", "url", "status_code", "from", "to"];
const crumbAddresses = new Set(["url", "from", "to"]);

/** Each SDK's `beforeBreadcrumb`: only the pages visited and the calls made; a click or a logged line is never kept. */
export const keptCrumb = <C extends Crumb>(crumb: C): C | null => (keptCrumbs.has(crumb.category ?? "") ? crumb : null);

/** The contexts a report keeps: what ran it, never the visitor's time zone or locale (culture), which says where they are. */
const keptContexts = ["trace", "cloud_resource", "runtime", "browser", "os", "device", "app"];

/**
 * The last word before an event is sent (each SDK's `beforeSend`): whatever an integration added
 * that the rules above leave out is taken out again, and every address and message is cut down.
 * `null` drops the event (a logged line with nothing of ours to say, or one already reported).
 */
export function scrubReport<E extends Reportable>(event: E): E | null {
  const logged = (event.extra as { arguments?: unknown } | undefined)?.arguments;
  const args = Array.isArray(logged) ? logged.filter((a): a is string => typeof a === "string") : [];
  const said = args.map(loggedWords);
  const words = said.filter((w): w is string => w !== null);
  // A logged Error is reported as that error. A logged line (a message, whose stack the SDK carries
  // as an exception with the whole line as its words) only by its words, or not at all.
  const line = event.logger === "console" && (event.message !== undefined || event.logentry !== undefined);
  if (line) {
    if (said.some((w) => w === null) || !words.length) return null;
    for (const value of event.exception?.values ?? []) value.value = words.join(" ");
  }
  if (event.request) {
    const { method, url } = event.request;
    event.request = { method, url: url === undefined ? undefined : reportedAddress(url) };
  }
  if (event.user) event.user = event.user.id === undefined ? {} : { id: event.user.id };
  for (const value of event.exception?.values ?? []) {
    if (value.value !== undefined && !line) value.value = reportedText(value.value);
    for (const frame of value.stacktrace?.frames ?? []) {
      delete frame.vars;
      if (frame.filename !== undefined) frame.filename = reportedAddress(frame.filename);
      if (frame.abs_path !== undefined) frame.abs_path = reportedAddress(frame.abs_path);
    }
  }
  if (event.contexts) {
    const contexts = event.contexts;
    event.contexts = Object.fromEntries(keptContexts.flatMap((k) => (k in contexts ? [[k, contexts[k]]] : [])));
  }
  if (event.transaction !== undefined) event.transaction = event.transaction.startsWith("/") ? reportedAddress(event.transaction) : reportedText(event.transaction);
  if (event.message !== undefined) event.message = line ? words.join(" ") : reportedText(event.message);
  if (event.logentry) event.logentry = { message: line ? words.join(" ") : reportedText(event.logentry.message ?? "") };
  if (words.length) event.extra = { arguments: words };
  else delete event.extra;
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.filter((crumb) => keptCrumb(crumb) !== null);
  for (const crumb of event.breadcrumbs ?? []) {
    delete crumb.message;
    if (!crumb.data) continue;
    const data = crumb.data;
    crumb.data = Object.fromEntries(crumbData.flatMap((key) => {
      const value = data[key];
      if (value === undefined) return [];
      return [[key, crumbAddresses.has(key) && typeof value === "string" ? reportedAddress(value) : value]];
    }));
  }
  return event;
}

/** What makes two reports the same failure: the error's type and words, or the message. */
const sameAs = (event: Reportable) => {
  const first = event.exception?.values?.[0];
  return first ? `${first.type ?? ""}:${first.value ?? ""}` : `message:${event.message ?? event.logentry?.message ?? ""}`;
};

const HOUR = 3_600_000;

/**
 * Whether this is the first report of the same failure in the last hour, in this isolate or page:
 * a failure that loops can't use up the month's reports. `seen` is the isolate's own memory.
 */
export function firstThisHour(event: Reportable, seen: Map<string, number>, now = Date.now()): boolean {
  const key = sameAs(event);
  const last = seen.get(key);
  if (last !== undefined && now - last < HOUR) return false;
  if (seen.size >= 500) seen.clear();
  seen.set(key, now);
  return true;
}

const seenHere = new Map<string, number>();

/** Errors from a visitor's own browser or network that aren't ours to fix (the app's `ignoreErrors`). */
export const ignoredBrowserErrors = [
  "ResizeObserver loop limit exceeded",
  "ResizeObserver loop completed with undelivered notifications",
  "Failed to fetch",
  "Load failed",
  "NetworkError when attempting to fetch resource",
  // A tab opened before a new version: the app reloads into it (main.tsx, RouteProblem).
  "Failed to fetch dynamically imported module",
  "Importing a module script failed",
  "error loading dynamically imported module",
];

// biome-ignore lint/suspicious/noExplicitAny: any handler of a Worker's, whatever it's given.
type Method = (event: any, env: any, ctx: any) => unknown;
type Handlers = { fetch?: Method; scheduled?: Method; queue?: Method };

/**
 * A Worker's handlers that report what they throw only where `on(env)` says so: elsewhere each runs
 * exactly as written, and the SDK is never set up. `reported` is the same handlers wrapped by the SDK.
 */
export function gatedHandlers<H extends Handlers>(own: H, reported: H, on: (env: never) => boolean): H {
  const gated: Handlers = {};
  for (const name of ["fetch", "scheduled", "queue"] as const) {
    const plain = own[name];
    const wrapped = reported[name];
    if (!plain || !wrapped) continue;
    gated[name] = (event, env, ctx) => (on(env as never) ? wrapped : plain)(event, env, ctx);
  }
  return gated as H;
}

/**
 * A Worker entrypoint class (such as the app's `Auth`) that is the SDK's wrapped copy only where
 * `on(env)` says so, and the class as written everywhere else.
 */
// biome-ignore lint/suspicious/noExplicitAny: a Worker entrypoint's constructor.
export function gatedClass<C extends new (ctx: any, env: any) => object>(own: C, reported: C, on: (env: never) => boolean): C {
  return new Proxy(own, {
    construct: (_target, args: [unknown, unknown]) => Reflect.construct(on(args[1] as never) ? reported : own, args),
  });
}

/**
 * Every SDK's options: the release is the git SHA a deploy passes, errors only (no tracing, no
 * replay, no profiling), and the rules above. Only set up where `reportsErrors` (Workers) or a build
 * given its DSN (the app) says so; with no DSN nothing is ever set up.
 */
export const reportOptions = (dsn: string | undefined, release: string | undefined) => ({
  dsn: dsn || undefined,
  release: release || undefined,
  environment: "production",
  tracesSampleRate: 0,
  dataCollection: reportedData,
  maxBreadcrumbs: 30,
  beforeSend: <E extends Reportable>(event: E): E | null => {
    const clean = scrubReport(event);
    return clean && firstThisHour(clean, seenHere) ? clean : null;
  },
  beforeBreadcrumb: keptCrumb,
});

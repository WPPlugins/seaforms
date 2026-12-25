/**
 * The builder's side of our server (api.md §7, §8): signing in from a panel with the device flow,
 * and the forms, drafts and revisions it edits. Plain fetch, so it runs in any panel's frame.
 *
 * The token: one per sign-in (§7.3). A panel holds it in memory only (`panelTokens`), never in
 * browser storage, so it's gone when the panel closes and the person signs in again next time; or the
 * host's own server keeps it when it relays every call (WordPress). A panel's sign-in lasts a day at
 * most (docs/auth.md §5.1); there's no refresh, so a 401 signs out. A 503 (the server couldn't check it) keeps it.
 */
import { browserRegion, DeviceSignInEnded, retryAfterSeconds, waitForDeviceToken, type AiAllowance, type Column, type TokenAnswer, type ChatEvent, type ChatRequest, type ChatView, type FormDefinition, type Issue, type LiveConfig } from "@seaforms/core";

export interface Tokens { access: string }
export interface TokenStore { get(): Tokens | null; set(t: Tokens | null): void }

/**
 * A panel's token, in this frame's memory and nowhere else: never localStorage, sessionStorage or a
 * cookie (Webflow's Marketplace review, Dec 2026: a bearer token in browser storage outlives the
 * panel and is open to any script on its origin). Closing or reloading the panel forgets it; with
 * `SeaformsApi.signOutOnClose` the server ends it then too.
 */
export function panelTokens(): TokenStore {
  let held: Tokens | null = null;
  return { get: () => held, set: (t) => { held = t; } };
}

/** What a relayed sign-in keeps here in place of a token: the host's server has the token. */
const HELD: Tokens = Object.freeze({ access: "" });
/**
 * A host server holding the sign-in (`relayed`): this side only knows whether there is one. It starts
 * as that server said when the page loaded, and follows signing in and out here.
 */
export function heldSignIn(signedIn: boolean): TokenStore {
  let held = signedIn;
  return { get: () => (held ? HELD : null), set: (t) => { held = !!t; } };
}

/** A problem document from the server (api.md §2.5). */
export class ApiProblem extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly body: Record<string, unknown> = {}) { super(message); }
  get issues(): Issue[] { return (this.body.issues as Issue[] | undefined) ?? []; }
}
export class SignedOut extends Error { constructor() { super("Sign in to Seaforms again."); } }

export interface Site { id: string; name: string; platform: string; platformSiteId?: string | null; domains: string[] }
export interface FormSummary { id: string; siteId: string; name: string; slug: string; latestRevision: number | null; updatedAt: string }
/**
 * A form's live config, with what the server says about it. `autoBooking`: the calendar a booking
 * question books in while the config names none, the site's only calendar with one event type.
 */
export interface Live { live: LiveConfig; issues: Issue[]; autoBooking?: { provider: string; connectionId: string; eventType: string }; etag: string; updatedAt: string; updatedBy: string | null }
export interface Connection {
  id: string; siteId: string; provider: string; name: string; status: string; account?: string;
  /** Who connected it. Null once they've left, or if it wasn't recorded. */
  connectedBy?: { name: string | null; email: string } | null;
  /** The person who connected it has left, so anyone here can connect their own account in its place. */
  personLeft?: boolean;
  /** Google: forms still naming a sheet this connection can't reach, after someone else's account took it over. */
  formsNeedingSheet?: string[];
  /** Notion, Airtable, HubSpot and Pipedrive: connected by signing in on their page, or with a pasted token. */
  connectedWith?: "sign_in" | "token";
  /** Stripe: connected in Stripe's test mode, so every payment into it is a test. */
  testMode?: boolean;
  /** Google: the apps this account has let Seaforms use ("google-sheets", "google-calendar"). */
  apps?: string[];
}
/** A column of a Notion database or Airtable table, or a CRM's person's field (core's destinations.ts), with the provider's own type. */
export type AppColumn = Column & { type: string };
/** One thing to choose from a connection. `timeZone`: a Google calendar's own; `columns`: a Notion database's, an Airtable table's or a CRM's person's fields. */
export interface Choice { value: string; label: string; detail?: string; timeZone?: string; columns?: AppColumn[] }
/** What Google Picker needs in the browser: public values, there once the server has them (api.md §8.10). */
export interface SheetPickerConfig { apiKey: string; appId: string; clientId: string }
/** Whether this server offers Google (Sheets and Calendar); absent until it has a Google client. */
export interface GoogleOffer { picker?: SheetPickerConfig }
export interface SheetRef { spreadsheetId: string; sheetId: number; name: string; url: string }
/** A draft; the site's currency, what the form is priced in while it has none of its own (schema §5.2); and where the site is, once it's known. */
export interface Draft { definition: FormDefinition; etag: string; updatedAt: string; updatedBy: string | null; siteCurrency?: string; siteLocale?: string | null; siteTimezone?: string | null }
export interface Revision { revision: number; hash: string; definition: FormDefinition; warnings: Issue[]; publishedAt: string }
export interface Submission { id: string; createdAt: string; answers: Record<string, unknown> | null; labels: Record<string, string>; test: boolean; spam: boolean; state: string }
export interface Me { user: { email: string; name?: string }; account: { id: string; name: string; plan: string }; scopes?: string[]; appOrigin?: string }
/** A Zap receiving a form's submissions (api.md §8.12). `url` is masked after the host. */
export interface FormHook { id: string; connectedBy: { name: string | null; email: string } | null; url: string; createdAt: string }
/** One of the workspace's own templates (api.md §8.3b, Agency): a form saved to start new ones from on any site. */
export interface SavedTemplate { id: string; name: string; overview: { title: string | null; questions: number; steps: number; mode: string; takes: string[] }; updatedAt: string }
/** Where a new form starts: one of the site templates, one of the workspace's own, or blank. */
export type StartFrom = { template: string } | { savedTemplate: string } | { blank: true };

export interface SignIn {
  /** What the person checks on the approval page. */
  code: string;
  /** The approval page, with the code filled in. */
  url: string;
  /** Settles once approved (or rejects if refused or expired). */
  done: Promise<void>;
  cancel(): void;
}

/**
 * `session`: the page is already signed in (the Seaforms app, whose own server forwards each call
 * as the signed-in member with its cookie), so there are no tokens to send or refresh.
 */
export interface ApiOptions {
  base: string; clientId: string; store: TokenStore; fetch?: typeof fetch; session?: boolean;
  /**
   * The host's own server keeps the token and adds it to every call, which reach it through `fetch`
   * (WordPress: the plugin's relay, per person). Nothing here sees a token: `store` only says whether
   * there's a sign-in (`heldSignIn`); the device flow's device code stays on that server too, and its
   * last answer is `{ signed_in: true }`.
   */
  relayed?: boolean;
  /** The site this panel works on, shown when the sign-in is approved. */
  site?: string;
}

/** Better Auth's codes are 8 letters and digits; a person reads them as ABCD-EFGH. */
export const showCode = (code: string) => (/^[A-Z0-9]{8}$/.test(code) ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

export type SiteScriptProblem = "reconnect" | "refused" | "rate_limited" | "down" | "wrong_site" | "not_proven" | "failed";
export type SiteScriptAnswer =
  | { status: "added" | "updated" | "current"; version: string }
  | { status: "not_connected" | "unavailable" }
  | { status: "problem"; problem: SiteScriptProblem; retryAfter?: number };
/** What taking Seaforms off a Webflow site did. `script`: `still_used` when another workspace's forms still need it, `could_not_remove` once the grant is already over. */
export type WebflowRemoveAnswer =
  | { status: "removed"; script: "removed" | "still_used" | "could_not_remove" }
  | { status: "not_connected" }
  | { status: "problem"; problem: SiteScriptProblem; retryAfter?: number };

export class SeaformsApi {
  constructor(private readonly o: ApiOptions) {}

  get base() { return this.o.base.replace(/\/+$/, ""); }
  get signedIn(): boolean { return this.o.session === true || !!this.o.store.get(); }
  private get f(): typeof fetch { return this.o.fetch ?? fetch.bind(globalThis); }

  /** The two sign-in calls (relayed to Better Auth by our server): JSON both ways. */
  private async device(path: "/oauth/device" | "/oauth/token", body: Record<string, string>): Promise<TokenAnswer> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (path === "/oauth/device" && this.o.site) headers["Seaforms-Site"] = this.o.site;
    const r = await this.f(`${this.base}${path}`, { method: "POST", headers, body: JSON.stringify({ client_id: this.o.clientId, ...body }) });
    let said = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    // Relayed, the host's server keeps the token and says only that it has one: nothing else is a sign-in.
    if (this.o.relayed && path === "/oauth/token" && r.status === 200) said = said.signed_in === true ? { access_token: "held" } : {};
    return { status: r.status, body: said, retryAfter: retryAfterSeconds(r.headers.get("Retry-After")) };
  }

  /** Starts the device flow (RFC 8628): show the code, open the page, wait for `done`. */
  async startSignIn(): Promise<SignIn> {
    const d = await this.device("/oauth/device", {}).catch(() => ({ status: 0, body: {} as Record<string, unknown> }));
    if (d.status === 429) throw new ApiProblem(429, "slow_down", "Too many sign-ins from here just now. Try again in a minute.");
    // Relayed, the host's server keeps the device code too: only the code to show comes back.
    const deviceCode = typeof d.body.device_code === "string" ? d.body.device_code : null;
    if (d.status !== 200 || (!deviceCode && !this.o.relayed) || typeof d.body.user_code !== "string") throw new ApiProblem(d.status, String(d.body.error ?? "server_error"), "Signing in didn't start. Try again in a minute.");
    // Cancelling ends the wait at once: the timer goes, and a wait that was stopped never settles.
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wake: (() => void) | undefined;
    const sleep = (ms: number) => new Promise<void>((r) => { wake = r; timer = setTimeout(r, ms); });
    const done = waitForDeviceToken({
      ask: () => this.device("/oauth/token", { grant_type: "urn:ietf:params:oauth:grant-type:device_code", ...(deviceCode ? { device_code: deviceCode } : {}) }),
      interval: Number(d.body.interval ?? 5), expiresIn: Number(d.body.expires_in ?? 600), sleep, stopped: () => stopped,
    }).then(
      (token) => (token ? this.o.store.set(this.o.relayed ? HELD : { access: token }) : new Promise<void>(() => undefined)),
      (e: unknown) => { throw new Error(e instanceof DeviceSignInEnded && e.reason === "denied" ? "Sign-in was cancelled." : "That sign-in expired. Start again."); },
    );
    return { code: showCode(d.body.user_code), url: String(d.body.verification_uri_complete ?? d.body.verification_uri), done, cancel: () => { stopped = true; if (timer) clearTimeout(timer); wake?.(); } };
  }

  /**
   * Signs this panel out: forgotten here at once, then ended on the server. A refusal to say (a 503,
   * a 429, a dropped call) is tried again a few times, waiting as the server asks. Resolves with
   * whether the server said it's over (a 2xx, or a 401: it already was).
   */
  async signOut(): Promise<boolean> {
    const t = this.o.store.get();
    this.o.store.set(null);
    if (!t) return true;
    for (let attempt = 0; ; attempt++) {
      const r = await this.f(`${this.base}/v1/sign-out`, { method: "POST", headers: this.o.relayed ? {} : { Authorization: `Bearer ${t.access}` } }).catch(() => null);
      if (r && (r.ok || r.status === 401)) return true;
      if (attempt === 2 || (r && r.status < 500 && r.status !== 429)) return false;
      const wait = Math.min(retryAfterSeconds(r?.headers.get("Retry-After") ?? null) ?? attempt + 1, 10);
      await new Promise((done) => setTimeout(done, wait * 1000));
    }
  }

  /**
   * For a panel whose token is in its memory only (`panelTokens`): when the panel closes, the sign-in
   * ends on the server too, since nothing can use it again. Sent as a beacon (the token as a
   * text/plain body: no preflight, and the browser sends it after the frame has gone); best effort,
   * and the sign-in's day-long limit ends it anyway. A page kept whole for Back (`persisted`) keeps
   * its token, so it's left alone. Returns a function that stops listening.
   */
  signOutOnClose(win: Pick<Window, "addEventListener" | "removeEventListener"> & { navigator?: Pick<Navigator, "sendBeacon"> } = window): () => void {
    const closing = (e: PageTransitionEvent) => {
      const t = this.o.store.get();
      if (e.persisted || !t || this.o.relayed || this.o.session) return;
      this.o.store.set(null);
      const url = `${this.base}/v1/sign-out`;
      const body = new Blob([t.access], { type: "text/plain" });
      let sent = false;
      try { sent = win.navigator?.sendBeacon?.(url, body) ?? false; } catch { /* sent below instead */ }
      if (!sent) void this.f(url, { method: "POST", keepalive: true, headers: { "Content-Type": "text/plain" }, body: t.access }).catch(() => undefined);
    };
    win.addEventListener("pagehide", closing as EventListener);
    return () => win.removeEventListener("pagehide", closing as EventListener);
  }

  /**
   * A sign-in an earlier version of this panel kept in the frame's localStorage under `key` (before
   * Webflow's review, Dec 2026): taken out of storage, whether or not the server answers, and ended
   * there (best effort, the token as a plain body). Security clean-up: the token is never used.
   */
  async retireStoredSignIn(key: string, storage: Pick<Storage, "getItem" | "removeItem"> | undefined = globalThis.localStorage): Promise<void> {
    let token = "";
    try {
      const raw = storage?.getItem(key);
      if (raw === null || raw === undefined) return;
      storage!.removeItem(key);
      const access = (JSON.parse(raw) as { access?: unknown }).access;
      if (typeof access === "string") token = access;
    } catch { /* storage blocked, or not ours to read: nothing kept to end */ }
    if (token) await this.f(`${this.base}/v1/sign-out`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: token }).catch(() => undefined);
  }

  /** A Management API call, signed in. A 401 means the sign-in ended: the token is forgotten. */
  async call<T>(path: string, init: { method?: string; json?: unknown; ifMatch?: string; idempotent?: boolean } = {}): Promise<{ data: T; etag: string | null }> {
    const r = await this.request(path, init);
    return { data: (await r.json().catch(() => ({}))) as T, etag: r.headers.get("ETag") };
  }

  /** The response to a signed-in call, once it's known to have worked: a problem is thrown as an ApiProblem. */
  private async request(path: string, init: { method?: string; json?: unknown; ifMatch?: string; idempotent?: boolean; signal?: AbortSignal }): Promise<Response> {
    const session = this.o.session === true;
    const t = session ? null : this.o.store.get();
    if (!session && !t) throw new SignedOut();
    const headers: Record<string, string> = t && !this.o.relayed ? { Authorization: `Bearer ${t.access}` } : {};
    // In the app (session mode) every write is marked JSON, even with no body: the app takes writes only as JSON.
    if (init.json !== undefined || (session && (init.method ?? "GET") !== "GET")) headers["Content-Type"] = "application/json";
    if (init.ifMatch) headers["If-Match"] = init.ifMatch;
    if (init.idempotent) headers["Idempotency-Key"] = crypto.randomUUID();
    let r: Response;
    try {
      r = await this.f(`${this.base}${path}`, { method: init.method ?? "GET", headers, ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}), ...(init.signal ? { signal: init.signal } : {}) });
    } catch (e) {
      if (init.signal?.aborted) throw e;
      throw new ApiProblem(0, "network", "Couldn't reach Seaforms. Check your connection and try again.");
    }
    if (r.status === 401) { if (!session) this.o.store.set(null); throw new SignedOut(); }
    if (!r.ok) {
      const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      throw new ApiProblem(r.status, String(body.code ?? "server_error"), String(body.detail ?? body.title ?? "Something went wrong on our side. Try again."), body);
    }
    return r;
  }

  /**
   * Ask AI (api.md §8.15b): the reply's events as they come, one JSON object a line. Its body is
   * core's ChatRequest, the schema the server checks it against.
   */
  async *chat(body: ChatRequest, signal?: AbortSignal): AsyncGenerator<ChatEvent> {
    const r = await this.request("/v1/ai/chat", { method: "POST", json: body, ...(signal ? { signal } : {}) });
    if (!r.body) return;
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let held = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (value) held += value;
      const lines = held.split("\n");
      held = done ? "" : lines.pop()!;
      for (const line of lines) if (line.trim()) yield JSON.parse(line) as ChatEvent;
      if (done) return;
    }
  }
  /** The member's latest Ask AI chat about a form, as it's shown, and the AI messages left. */
  latestChat(formId: string) { return this.call<{ chat: ChatView | null; allowance: AiAllowance }>(`/v1/ai/chat?formId=${encodeURIComponent(formId)}`).then((r) => r.data); }

  me() { return this.call<Me>("/v1/me").then((r) => r.data); }
  sites() { return this.call<{ data: Site[] }>("/v1/sites?limit=100").then((r) => r.data.data); }
  site(id: string) { return this.call<Site>(`/v1/sites/${encodeURIComponent(id)}`).then((r) => r.data); }
  createSite(input: { name: string; platform: string; platformSiteId?: string; domains: string[] }) { return this.call<Site>("/v1/sites", { method: "POST", json: { ...input, browser: browserRegion() }, idempotent: true }).then((r) => r.data); }
  /** `addDomains` adds to the site's addresses as they are on the server; `domains` replaces them all. */
  updateSite(id: string, input: { domains?: string[]; addDomains?: string[]; platformSiteId?: string }) { return this.call<Site>(`/v1/sites/${id}`, { method: "PATCH", json: input }).then((r) => r.data); }
  /** Every form (all pages), the most recently edited first. */
  async forms(siteId?: string) {
    const all: FormSummary[] = [];
    let cursor: string | null = null;
    do {
      const r: { data: { data: FormSummary[]; nextCursor: string | null } } = await this.call(`/v1/forms?limit=100${siteId ? `&site=${encodeURIComponent(siteId)}` : ""}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      all.push(...r.data.data);
      cursor = r.data.nextCursor;
    } while (cursor && all.length < 2000);
    return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  form(id: string) { return this.call<FormSummary>(`/v1/forms/${id}`).then((r) => r.data); }
  /** An AI draft (api.md 8.15b): a new, unpublished form from a description, and the Ask AI chat it starts. Takes about a minute. */
  draftForm(input: { siteId: string; description: string }) { return this.call<{ form: { id: string }; chatId: string; allowance: AiAllowance }>("/v1/ai/drafts", { method: "POST", json: { ...input, browser: browserRegion() } }).then((r) => r.data); }
  updateForm(id: string, input: { name?: string; slug?: string }) { return this.call<FormSummary>(`/v1/forms/${id}`, { method: "PATCH", json: input }).then((r) => r.data); }
  createForm(input: { siteId: string; name: string; from?: StartFrom }) { return this.call<FormSummary>("/v1/forms", { method: "POST", json: { ...input, browser: browserRegion() }, idempotent: true }).then((r) => r.data); }
  /** The workspace's own templates, newest first (at most 100). */
  templates() { return this.call<{ data: SavedTemplate[] }>("/v1/templates?limit=100").then((r) => r.data.data); }
  /** Saves a form's draft, as it is on the server now, as one of the workspace's templates (Agency). */
  saveTemplate(formId: string, name: string) { return this.call<SavedTemplate>("/v1/templates", { method: "POST", json: { formId, name } }).then((r) => r.data); }

  async draft(id: string): Promise<Draft> {
    const r = await this.call<Omit<Draft, "etag">>(`/v1/forms/${id}/draft`);
    return { ...r.data, etag: r.etag ?? "" };
  }
  /** Saves the draft; a 412 means someone else saved meanwhile (`body.current` holds theirs). */
  async saveDraft(id: string, draft: { definition: FormDefinition }, etag: string): Promise<Draft> {
    const r = await this.call<Omit<Draft, "etag">>(`/v1/forms/${id}/draft`, { method: "PUT", json: draft, ifMatch: etag });
    return { ...r.data, etag: r.etag ?? "" };
  }
  /** Keeps a picture for a form (base64) and says where it is and how big. Anyone can see it there: it's for the page. */
  addPicture(id: string, data: string) { return this.call<{ url: string; width: number; height: number }>(`/v1/forms/${id}/assets`, { method: "POST", json: { data }, idempotent: true }).then((r) => r.data); }
  /** What runs on our server for a form (schema §9): emails, connections, open or closed, spam. Takes effect at once. */
  async live(id: string): Promise<Live> {
    const r = await this.call<Omit<Live, "etag">>(`/v1/forms/${id}/live`);
    return { ...r.data, etag: r.etag ?? "" };
  }
  /** Saves it; a 412 means someone else saved meanwhile (`body.current` holds theirs). */
  async saveLive(id: string, live: LiveConfig, etag: string): Promise<Live> {
    const r = await this.call<Omit<Live, "etag">>(`/v1/forms/${id}/live`, { method: "PUT", json: live, ifMatch: etag });
    return { ...r.data, etag: r.etag ?? "" };
  }
  /** What a CRM or Klaviyo picks in its account (a pipeline, stage and subscription, a list), checked in the connection's account now and saved as chosen there (after someone else's account took it over). */
  async useAccountPicks(id: string, integrationId: string, etag: string): Promise<Live> {
    const r = await this.call<Omit<Live, "etag">>(`/v1/forms/${id}/live/integrations/${encodeURIComponent(integrationId)}/account`, { method: "POST", ifMatch: etag });
    return { ...r.data, etag: r.etag ?? "" };
  }
  connections(siteId: string) { return this.call<{ data: Connection[]; google?: GoogleOffer; signIn?: Record<string, boolean>; /** Payments in forms are offered: the server can connect owners' own Stripe accounts. */ stripe?: boolean }>(`/v1/connections?site=${encodeURIComponent(siteId)}`).then((r) => r.data); }
  /**
   * Where to send the person to let this Google connection add events to their calendar (or use
   * another of Google's apps), coming back to the form's Integrations tab. Only a person in the
   * Seaforms app can: a panel links there instead.
   */
  allowGoogle(connectionId: string, app: "google-sheets" | "google-calendar", formId: string) { return this.call<{ authorizeUrl: string }>(`/v1/connections/${connectionId}/reconnect`, { method: "POST", json: { app, formId } }).then((r) => r.data.authorizeUrl); }
  /** Send a test: a sample event in that calendar. */
  testCalendar(connectionId: string, calendarId: string) { return this.call<{ ok: boolean; detail?: string }>(`/v1/connections/${connectionId}/test`, { method: "POST", json: { calendarId } }).then((r) => r.data); }
  /** A new Google sheet named after the form, or (with `spreadsheetId`) one this connection can open. */
  sheet(connectionId: string, input: { formId: string; spreadsheetId?: string }) { return this.call<SheetRef>(`/v1/connections/${connectionId}/sheets`, { method: "POST", json: input }).then((r) => r.data); }
  /** Whether this Webflow site is connected, so the panel can add our script to it (#31). */
  webflowStatus(siteId: string) { return this.call<{ available: boolean; status: "not_connected" | "connected" | "reconnect"; account?: string; scriptVersion?: string; connectedAt?: string; declinedAt?: string; version: string }>(`/v1/sites/${encodeURIComponent(siteId)}/webflow`).then((r) => r.data); }
  /**
   * Where to send the person to connect it. With the Designer's ID token, an install already approved
   * on Webflow's own pages is claimed instead (`claimed`), so nobody approves Webflow twice.
   */
  webflowConnect(siteId: string, idToken?: string) {
    return this.call<{ authorizeUrl: string; connectedAt?: string; declinedAt?: string } | { claimed: true; connectedAt?: string }>(`/v1/sites/${encodeURIComponent(siteId)}/webflow/connect`, { method: "POST", ...(idToken ? { json: { idToken } } : {}) }).then((r) => r.data);
  }
  /**
   * An install approved on Webflow's own pages becomes this site's connection, given the Designer's
   * proof. `check`: only whether it would (`claimable`), so the panel can offer it and they press.
   */
  webflowClaim(siteId: string, idToken: string, check = false) {
    return this.call<{ status: "claimed" | "claimable" | "connected" | "none" }>(`/v1/sites/${encodeURIComponent(siteId)}/webflow/claim`, { method: "POST", json: { idToken, ...(check ? { check: true } : {}) } }).then((r) => r.data);
  }
  /** Remove Seaforms from this site: our script off (live at the next publish), and Webflow disconnected. */
  webflowRemove(siteId: string, idToken: string) { return this.call<WebflowRemoveAnswer>(`/v1/sites/${encodeURIComponent(siteId)}/webflow/remove`, { method: "POST", json: { idToken } }).then((r) => r.data); }
  /** Makes sure the site has the current script. `idToken` is the Designer's, proving which site this is. */
  webflowScript(siteId: string, idToken: string) { return this.call<SiteScriptAnswer>(`/v1/sites/${encodeURIComponent(siteId)}/webflow/script`, { method: "POST", json: { idToken } }).then((r) => r.data); }
  /** The Zaps receiving this form's submissions. */
  hooks(formId: string) { return this.call<{ data: FormHook[] }>(`/v1/forms/${encodeURIComponent(formId)}/hooks`).then((r) => r.data.data); }
  removeHook(id: string) { return this.call<unknown>(`/v1/hooks/${encodeURIComponent(id)}`, { method: "DELETE" }).then(() => undefined); }
  /** What a connection offers to pick from, e.g. a Cal.com account's event types. */
  choices(connectionId: string, kind: "event-types" | "audiences" | "forms" | "tags" | "lists" | "sheets" | "tabs" | "calendars" | "databases" | "bases" | "tables" | "fields" | "pipelines" | "stages" | "subscriptions", of?: string) { return this.call<{ data: Choice[] }>(`/v1/connections/${connectionId}/choices/${kind}${of ? `?of=${encodeURIComponent(of)}` : ""}`).then((r) => r.data.data); }
  /** One sample submission to one of the form's targets, sent now (api.md §8.11). */
  testTarget(formId: string, targetId: string) { return this.call<{ attempt: { outcome: string; skipped?: string; response?: { status: number; body: string } } }>(`/v1/forms/${formId}/targets/${encodeURIComponent(targetId)}/test`, { method: "POST", json: {} }).then((r) => r.data.attempt); }
  publish(id: string, draftEtag: string) { return this.call<Revision>(`/v1/forms/${id}/revisions`, { method: "POST", ifMatch: draftEtag }).then((r) => r.data); }
  revision(id: string, n: number) { return this.call<Revision>(`/v1/forms/${id}/revisions/${n}`).then((r) => r.data); }
  submissions(id: string, limit = 25) { return this.call<{ data: Submission[] }>(`/v1/forms/${id}/submissions?limit=${limit}`).then((r) => r.data.data); }
}

/**
 * The browser's half of the Form API (api.md §3, §4): one visitor's session with one form, and the
 * calls it makes. Nothing is requested until the visitor first interacts (§3.1), unless they're
 * coming back to answers they left (§4.9). The session token is kept in `sessionStorage`, so a
 * reload carries on (§3.2); the code for coming back is kept in `localStorage`, never the
 * answers themselves. Lost connections and our own errors
 * are retried with backoff; a submit is safe to retry because the server stores at most one
 * submission per session (§2.7).
 */
import type { Answers, CouponResult, FieldError, FileRef, PriceBreakdown } from "@seaforms/core";
import type { HumanCheckKind } from "./human-check.ts";

/** A human check's pass, renewing the session as verified: Turnstile's token, or a solved proof-of-work challenge. */
export type RenewWith = { turnstile: string } | { proof: { challenge: unknown; solution: unknown } };

export const RUNTIME = "react/0.1.5";

export type FormStatus =
  | { state: "open" }
  | { state: "paused" | "closed"; message?: string }
  | { state: "scheduled"; opensAt: string; message?: string }
  | { state: "full"; message?: string };

export interface SessionInfo {
  session: string;
  human: boolean;
  status: FormStatus;
  revision: "current" | "outdated" | "unknown";
  partials: "answers" | "progress" | "off";
  serverChecks: string[];
  /** Which human check this session takes (human-check.ts), or null when it's off. Missing from servers before 18 Dec 2026. */
  check?: HumanCheckKind | null;
  /** Turnstile is this session's check (also what servers before 18 Dec 2026 say for the check being on). */
  turnstile: boolean;
  /** Where the human-check frame lives (forms host), when Turnstile is this session's check. */
  turnstileFrame?: string;
  /** Proof of work: this session's signed challenge (ALTCHA's), until it's verified. */
  challenge?: unknown;
  minFillMs: number;
  test: boolean;
  /**
   * Coming back (§4.9): the answers they left, and the step to open on. Opened from an emailed link
   * (docs/save-and-finish-later.md §4), also when they were saved and this device's own new code.
   */
  resume?: { answers: Answers; step: string; savedAt?: string; code?: string };
  /** Save and finish later: this session may email the visitor a link to their answers. */
  resumeLink?: boolean;
  /** A form that takes a payment, with a connected account: what's needed to show Stripe's fields (api.md §4.1). */
  payment?: PaymentInfo;
}

export interface PaymentInfo { provider: "stripe"; publishableKey: string; account: string; testMode: boolean; minimum: number }

/** Checkout (api.md §4.7): a pending submission and the payment to confirm, or, already paid, the submit's answer. */
export interface CheckoutStarted {
  submission: string;
  statusToken: string;
  payment: { provider: "stripe"; clientToken: string; amount: number; currency: string; testMode: boolean };
}
export interface CheckoutStatus {
  state: "pending" | "complete" | "failed" | "abandoned";
  ending?: string | null; redirect?: string;
  /** When complete: what Stripe confirmed was paid, minor units. */
  paid?: { amount: number; currency: string; testMode: boolean };
  error?: "payment_failed" | "payment_blocked";
}

/** `booking`: the time our server booked (api.md §4.6), for the thank-you's calendar links. */
export interface SubmitResult { submission: string; ending: string | null; redirect?: string; booking?: { start: string; end: string; title?: string; meetingUrl?: string } }
export type CouponCheck =
  | { valid: true; coupon: CouponResult; minSubtotal?: number }
  | { valid: false; reason: "unknown" | "expired" | "used_up" | "min_subtotal"; minSubtotal?: number };

/** A failed call: the API's stable `code` (§2.5), or `network` when no readable answer came back. */
export interface Problem { status: number; code: string; errors?: Record<string, FieldError>; status_?: FormStatus; reason?: string; retryAfter?: number; payment?: { amount: number; currency: string }; pricing?: PriceBreakdown }
export type Result<T> = { ok: true; data: T } | ({ ok: false } & Problem);

export interface ClientOptions {
  apiBase: string;
  formId: string;
  revision: number;
  hash: string;
  /** A builder test token or a dev token (`sfd_…`): marks the session as a test. */
  testToken?: string;
  /** Which human check this runtime does, told to the server with every session (human-check.ts). */
  check?: HumanCheckKind;
  /** Where the session token is kept between reloads. */
  storageKey: string;
  /** Where the code for coming back to saved answers is kept between visits. */
  resumeKey?: string;
  fetch?: typeof fetch;
  /** Waits between retries, in ms. */
  backoff?: number[];
}

const store = {
  get(k: string): string | null { try { return window.sessionStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { window.sessionStorage.setItem(k, v); } catch { /* private mode: the session lives for this page only */ } },
  drop(k: string) { try { window.sessionStorage.removeItem(k); } catch { /* nothing to do */ } },
};
const kept = {
  get(k: string): string | null { try { return window.localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { window.localStorage.setItem(k, v); } catch { /* storage off: they won't find their answers next time, nothing else changes */ } },
  drop(k: string) { try { window.localStorage.removeItem(k); } catch { /* nothing to do */ } },
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class FormClient {
  private info: SessionInfo | null = null;
  private pending: Promise<SessionInfo> | null = null;
  /** Start the form instead of an emailed link: this page view doesn't bring back this device's saved answers either. */
  private fresh = false;
  readonly startedAt = Date.now();
  private readonly fetch: typeof fetch;
  private readonly backoff: number[];

  constructor(private readonly o: ClientOptions) {
    this.fetch = o.fetch ?? ((...a) => globalThis.fetch(...a));
    this.backoff = o.backoff ?? [800, 2000, 4000];
  }

  private url(path = ""): string { return `${this.o.apiBase.replace(/\/+$/, "")}/f/${this.o.formId}${path}`; }

  /** The session, created on first use (or renewed from this tab's earlier one). */
  session(): Promise<SessionInfo> {
    if (this.info) return Promise.resolve(this.info);
    this.pending ??= this.open(store.get(this.o.storageKey) ?? undefined).finally(() => { this.pending = null; });
    return this.pending;
  }

  /** Renew: carries the fill time and session id over, and becomes verified when a human check's pass comes with it (§3.2). */
  async renew(pass?: RenewWith): Promise<SessionInfo> {
    const prev = this.info?.session ?? store.get(this.o.storageKey) ?? undefined;
    return this.open(prev, pass);
  }

  current(): SessionInfo | null { return this.info; }

  /** They have answers saved from an earlier visit to come back to. */
  returning(): boolean { return !!this.o.resumeKey && !!kept.get(this.o.resumeKey); }

  /** The visitor chose to start the form rather than open the link they came with. */
  startFresh(): void { this.fresh = true; }

  /**
   * An emailed link, opened when the visitor presses "Show my saved answers": always a new session,
   * carrying the link's token (never this device's code). The answers come back on a copy for this
   * device, whose code is kept from now on. No `resume` in the answer: the link no longer works.
   */
  async openLink(token: string): Promise<SessionInfo> {
    store.drop(this.o.storageKey);
    this.info = null;
    return this.open(undefined, undefined, token);
  }

  /** Save and finish later: email the visitor a link to the answers so far (docs/save-and-finish-later.md §4). */
  resumeLink(req: { email: string; page: string; step: string; answers: Answers }) { return this.call<{ sent: true }>("/resume-link", req); }

  /** After a submission the session is spent, and nothing is left to come back to; a reload starts afresh. */
  finish(): void {
    store.drop(this.o.storageKey);
    store.drop(this.filesKey);
    if (this.o.resumeKey) kept.drop(this.o.resumeKey);
  }

  private async open(previous?: string, pass?: RenewWith, link?: string): Promise<SessionInfo> {
    // The code for coming back goes with a new session only: a renewal already has the answers.
    // An emailed link goes instead of it, and never after "Start the form instead".
    const code = !previous && !link && !this.fresh && this.o.resumeKey ? kept.get(this.o.resumeKey) : null;
    const body = { revision: this.o.revision, hash: this.o.hash, ...(previous ? { continue: previous } : {}), ...(code ? { resume: code } : {}), ...(link ? { resumeLink: link } : {}), ...(pass ?? {}), ...(this.o.check ? { check: this.o.check } : {}), ...(this.o.testToken ? { testToken: this.o.testToken } : {}) };
    for (let attempt = 0; ; attempt++) {
      const r = await this.send<SessionInfo>("/sessions", body);
      if (r.ok) {
        this.info = r.data;
        store.set(this.o.storageKey, r.data.session);
        if (code && !r.data.resume) kept.drop(this.o.resumeKey!);   // sent, expired or unknown: nothing to come back to
        if (link && r.data.resume?.code && this.o.resumeKey) kept.set(this.o.resumeKey, r.data.resume.code);   // this device follows its own copy now
        return r.data;
      }
      if (!retryable(r) || attempt >= this.backoff.length) throw Object.assign(new Error(r.code), { problem: r });
      await sleep(this.backoff[attempt]!);
    }
  }

  /** A call that needs the session: renews once if the server says it's no longer valid, retries lost connections. */
  async call<T>(path: string, body: unknown, method = "POST", retries = this.backoff.length): Promise<Result<T>> {
    let renewed = false;
    for (let attempt = 0; ; attempt++) {
      let s: SessionInfo;
      try { s = await this.session(); } catch (e) { return { ok: false, ...((e as { problem?: Problem }).problem ?? { status: 0, code: "network" }) }; }
      const r = await this.send<T>(path, body, s.session, method);
      if (r.ok) return r;
      if (r.code === "session_invalid" && !renewed) { renewed = true; this.info = null; try { await this.renew(); } catch { return r; } continue; }
      if (!retryable(r) || attempt >= retries) return r;
      await sleep(this.backoff[attempt]!);
    }
  }

  submit(req: { answers: Answers; meta: Record<string, unknown>; coupon?: string; honeypot?: string }) {
    return this.call<SubmitResult>("", { revision: this.o.revision, hash: this.o.hash, ...req });
  }
  /** Pay (api.md §4.7): the same checks as a send, then a payment for the amount they were shown. */
  checkout(req: { answers: Answers; meta: Record<string, unknown>; coupon?: string; honeypot?: string; expected: { amount: number; currency: string } }) {
    return this.call<CheckoutStarted | SubmitResult>("/checkout", { revision: this.o.revision, hash: this.o.hash, ...req });
  }
  /** Where a payment has got to, asked with the status token checkout gave (it outlives the session, for a bank's redirect). */
  async checkoutStatus(submission: string, statusToken: string): Promise<Result<CheckoutStatus>> {
    for (let attempt = 0; ; attempt++) {
      const r = await this.send<CheckoutStatus>(`/checkout/${encodeURIComponent(submission)}`, undefined, statusToken, "GET");
      if (r.ok || !retryable(r) || attempt >= this.backoff.length) return r;
      await sleep(this.backoff[attempt]!);
    }
  }
  /**
   * The checks only the server can make, on Continue. The visitor is waiting on it and the submit makes
   * them again, so it gets one try and three seconds; after that they go on.
   */
  validate(step: string, answers: Answers): Promise<Result<{ errors: Record<string, FieldError> }>> {
    return Promise.race([
      this.call<{ errors: Record<string, FieldError> }>("/validate", { step, answers }, "POST", 0),
      sleep(3000).then(() => ({ ok: false as const, status: 0, code: "network" })),
    ]);
  }
  /** Saves how far they got, and on Pro what they've answered; the first time answers are kept, the server hands back the code for coming back. */
  async partial(step: string, answers?: Answers): Promise<Result<{ stored: string; resume?: string }>> {
    const r = await this.call<{ stored: string; resume?: string }>("/partials", { step, ...(answers ? { answers } : {}) });
    if (r.ok && r.data.resume && this.o.resumeKey) kept.set(this.o.resumeKey, r.data.resume);
    return r;
  }

  /**
   * The last save as the page closes: a request the browser finishes after the page is gone, sent
   * as plain text with the session in the body so it needs no preflight (api.md §4.3).
   */
  leave(step: string, answers?: Answers): void {
    const s = this.info?.session;
    if (!s) return;
    const body = JSON.stringify({ step, ...(answers ? { answers } : {}), session: s });
    if (body.length > 60_000) return;                         // over what a closing page may send
    try { void this.fetch(this.url("/partials"), { method: "POST", keepalive: true, headers: { "Content-Type": "text/plain" }, body }).catch(() => { /* the page is going */ }); } catch { /* the page is going */ }
  }
  checkCoupon(code: string, answers: Answers) { return this.call<CouponCheck>("/check-coupon", { code, answers }); }

  /** The owner's free times for the booking question (api.md §4.10), in the visitor's time zone. The answers pick the event type. */
  slots(req: { from: string; to: string; timeZone: string; answers: Answers }) { return this.call<{ timeZone: string; days: Record<string, string[]> }>("/booking/slots", req); }

  /**
   * The three-call upload (§4.4): ask, send the bytes, finish. Returns the file to put in the answer.
   * One that fails, or is stopped because another file took its place, is removed again: the server
   * counts every upload it has for the question, sent or not, and would refuse the next one.
   */
  async upload(field: string, file: File, stop?: AbortSignal): Promise<Result<FileRef>> {
    const gone: Problem = { status: 0, code: "aborted" };
    if (stop?.aborted) return { ok: false, ...gone };
    await this.forgetEarlier(field);
    const asked = await this.call<{ upload: { id: string; url: string; method: "PUT"; headers: Record<string, string> } }>("/uploads", { field, name: file.name, size: file.size, type: file.type });
    if (!asked.ok) return asked;
    const u = asked.data.upload;
    this.remember(field, u.id);
    const r = await this.sendFile(u, file, stop);
    if (r.ok && !stop?.aborted) return r;
    await this.removeUpload(u.id);
    return r.ok ? { ok: false, ...gone } : r;
  }

  private async sendFile(u: { id: string; url: string; method: "PUT"; headers: Record<string, string> }, file: File, stop?: AbortSignal): Promise<Result<FileRef>> {
    const ours = u.url.startsWith(`${this.o.apiBase.replace(/\/+$/, "")}/`);
    let sent: Response | null = null;
    for (let attempt = 0; ; attempt++) {
      try {
        sent = await this.fetch(u.url, { method: u.method, headers: { ...u.headers, ...(ours ? { Authorization: `Bearer ${(await this.session()).session}` } : {}) }, body: file, ...(stop ? { signal: stop } : {}) });
      } catch { sent = null; }
      if (sent && sent.ok) break;
      if (stop?.aborted) return { ok: false, status: 0, code: "aborted" };
      if ((sent && sent.status < 500) || attempt >= this.backoff.length) return { ok: false, ...(sent ? await problem(sent) : { status: 0, code: "network" }) };
      await sleep(this.backoff[attempt]!);
    }
    const done = await this.call<{ file: FileRef }>(`/uploads/${u.id}/complete`, {});
    return done.ok ? { ok: true, data: done.data.file } : done;
  }

  // A reload keeps the session but loses the files picked, so the uploads this tab made are remembered
  // beside it, and those from before the reload are removed as their question is answered again.
  private readonly mine = new Set<string>();
  private get filesKey() { return `${this.o.storageKey}:files`; }
  private uploadsMade(): Record<string, string[]> { try { return JSON.parse(store.get(this.filesKey) ?? "{}") as Record<string, string[]>; } catch { return {}; } }
  private remember(field: string, id: string): void {
    this.mine.add(id);
    const all = this.uploadsMade();
    store.set(this.filesKey, JSON.stringify({ ...all, [field]: [...(all[field] ?? []), id] }));
  }
  private readonly forgetting = new Map<string, Promise<unknown>>();
  private forgetEarlier(field: string): Promise<unknown> {
    let p = this.forgetting.get(field);
    if (!p) this.forgetting.set(field, (p = Promise.all((this.uploadsMade()[field] ?? []).filter((id) => !this.mine.has(id)).map((id) => this.removeUpload(id)))));
    return p;
  }
  async removeUpload(id: string): Promise<void> {
    await this.call<null>(`/uploads/${id}`, undefined, "DELETE");
    const all = this.uploadsMade();
    if (!Object.values(all).some((ids) => ids.includes(id))) return;
    store.set(this.filesKey, JSON.stringify(Object.fromEntries(Object.entries(all).map(([k, ids]) => [k, ids.filter((x) => x !== id)]))));
  }

  /** The one place a call goes out: a demo answers here instead (demo-client.ts). */
  protected async send<T>(path: string, body: unknown, session?: string, method = "POST"): Promise<Result<T>> {
    let r: Response;
    try {
      r = await this.fetch(this.url(path), {
        method,
        headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), "Seaforms-Runtime": RUNTIME, ...(session ? { Authorization: `Bearer ${session}` } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      return { ok: false, status: 0, code: "network" };                  // offline, or an answer we can't read (§2.5)
    }
    if (r.status === 204) return { ok: true, data: null as T };
    if (r.ok) {
      try { return { ok: true, data: (await r.json()) as T }; } catch { return { ok: false, status: r.status, code: "server" }; }
    }
    return { ok: false, ...(await problem(r)) };
  }
}

async function problem(r: Response): Promise<Problem> {
  const after = Number(r.headers.get("Retry-After"));
  let b: { code?: string; errors?: Record<string, FieldError>; status?: unknown; reason?: string; payment?: { amount?: unknown; currency?: unknown }; pricing?: unknown } = {};
  try { b = await r.json(); } catch { /* not a problem document */ }
  return {
    status: r.status,
    code: b.code ?? (r.status >= 500 ? "server_error" : "network"),
    ...(b.errors ? { errors: b.errors } : {}),
    ...(b.status && typeof b.status === "object" ? { status_: b.status as FormStatus } : {}),
    ...(b.reason ? { reason: b.reason } : {}),
    ...(b.pricing && typeof b.pricing === "object" ? { pricing: b.pricing as PriceBreakdown } : {}),
    ...(b.payment && typeof b.payment.amount === "number" && typeof b.payment.currency === "string" ? { payment: { amount: b.payment.amount, currency: b.payment.currency } } : {}),
    ...(Number.isFinite(after) && after > 0 ? { retryAfter: after } : {}),
  };
}

/** Worth trying again: no readable answer, or our side failed (§2.5). */
const retryable = (p: Problem): boolean => p.code === "network" || p.code === "server_error" || p.code === "unavailable" || p.status >= 500;

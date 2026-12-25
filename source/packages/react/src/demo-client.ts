/**
 * The Form API for a demo (`<Form demo />`): answered in the page, so the form works exactly as it
 * does on a site (steps, checks, logic, prices, discount codes, times to book, files) and nothing
 * leaves the browser. Every call the client makes goes through `send`, answered here; the browser's
 * `fetch` is never handed over, so no call, present or future, can reach a server. Nothing is stored
 * either, not even in the tab: a reload starts afresh. The calls a demo never makes (paying) are
 * refused like an unknown route.
 */
import { couponMinimum, couponResult, findCoupon, type Coupon, type FileRef, type FormDefinition } from "@seaforms/core";
import { sampleBooking } from "./booking.tsx";
import { FormClient, type CouponCheck, type Result, type SessionInfo } from "./client.ts";

const SESSION: SessionInfo = {
  session: "demo",
  human: true,
  status: { state: "open" },
  revision: "current",
  partials: "off",
  resumeLink: true,
  serverChecks: [],
  turnstile: false,
  minFillMs: 0,
  test: true,
};

const refuse = () => Promise.reject(new TypeError("A demo sends nothing."));

export class DemoClient extends FormClient {
  private files = 0;

  /** `coupons`: the codes the demo takes, as the form's live settings would have them. */
  constructor(o: { formId: string; revision: number; hash: string; storageKey: string }, private readonly def: FormDefinition, private readonly coupons: readonly Coupon[] = []) {
    super({ ...o, apiBase: "https://demo.invalid", fetch: refuse, backoff: [] });
  }

  override session(): Promise<SessionInfo> { return Promise.resolve(SESSION); }
  override renew(): Promise<SessionInfo> { return this.session(); }
  override openLink(): Promise<SessionInfo> { return this.session(); }
  override current(): SessionInfo { return SESSION; }
  override returning(): boolean { return false; }
  override finish(): void { /* nothing kept */ }
  override leave(): void { /* nothing kept */ }

  protected override async send<T>(path: string, body: unknown, _session?: string, method = "POST"): Promise<Result<T>> {
    const ok = (data: unknown): Result<T> => ({ ok: true, data: data as T });
    if (method === "POST" && path === "") return ok({ submission: "demo", ending: null });
    if (path === "/validate") return ok({ errors: {} });
    if (path === "/check-coupon") return ok(this.checkCode((body as { code: string }).code));
    if (path === "/booking/slots") return ok({ timeZone: (body as { timeZone: string }).timeZone, days: sampleBooking().days });
    if (method === "DELETE" && path.startsWith("/uploads/")) return ok(null);
    return { ok: false, status: 404, code: "not_found" };
  }

  /** As the server checks a code, without its limits on uses and guesses. A minimum is held by the form. */
  private checkCode(code: string): CouponCheck {
    const found = findCoupon(this.coupons, code, new Date());
    if ("reason" in found) return { valid: false, reason: found.reason };
    const min = couponMinimum(this.def, found.coupon);
    return { valid: true, coupon: couponResult(found.coupon), ...(min !== undefined ? { minSubtotal: min } : {}) };
  }

  /** A picked file is kept in the page: the answer names it, nothing is sent. */
  override async upload(_field: string, file: File): Promise<Result<FileRef>> {
    return { ok: true, data: { id: `demo-${++this.files}`, name: file.name, size: file.size, type: file.type } };
  }
}

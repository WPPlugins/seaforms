/**
 * One error shape for every Seaforms server (api.md §2.5): RFC 9457 problem documents with a
 * stable `code`, a `title` and, when there's more to say, a `detail` written for the person who
 * reads it. The API and the app both answer with `problem()`, so a panel, the CLI or the app's own
 * pages read any error the same way.
 */

/** The API's codes, documented one by one at developer.seaforms.io/api/errors (the docs read this table). */
export const API_ERRORS = {
  bad_request: { status: 400, title: "The request isn't valid" },
  unauthenticated: { status: 401, title: "Sign in first" },
  session_invalid: { status: 401, title: "The form session isn't valid" },
  forbidden: { status: 403, title: "Not allowed" },
  origin_not_allowed: { status: 403, title: "This address isn't on the site's list" },
  verification_required: { status: 403, title: "Verification is needed" },
  payment_blocked: { status: 403, title: "Payment isn't possible from this session" },
  plan_required: { status: 403, title: "Your plan doesn't include this" },
  workspace_deleted: { status: 403, title: "This workspace was deleted" },
  not_found: { status: 404, title: "Not found" },
  form_not_open: { status: 409, title: "The form isn't open" },
  price_changed: { status: 409, title: "The price changed" },
  revision_unknown: { status: 409, title: "This version of the form isn't known" },
  payments_paused: { status: 409, title: "Payments are paused for this form" },
  conflict: { status: 409, title: "That can't be done right now" },
  precondition_failed: { status: 412, title: "Someone else saved first" },
  payload_too_large: { status: 413, title: "Too large" },
  unsupported_media_type: { status: 415, title: "Unsupported content type" },
  validation_failed: { status: 422, title: "Some answers need fixing" },
  invalid_document: { status: 422, title: "The document has errors" },
  coupon_invalid: { status: 422, title: "That code can't be used" },
  idempotency_key_reused: { status: 422, title: "That Idempotency-Key was used with a different request" },
  precondition_required: { status: 428, title: "If-Match is required" },
  rate_limited: { status: 429, title: "Too many requests" },
  server_error: { status: 500, title: "Something went wrong on our side" },
  unavailable: { status: 503, title: "Temporarily unavailable" },
} as const satisfies Record<string, { status: number; title: string }>;

/** What only the app at app.seaforms.io answers, for its own pages: workspaces, sign-ins, keys and billing. */
export const APP_ERRORS = {
  no_workspace: { status: 403, title: "Choose a workspace" },
  workspace_changed: { status: 409, title: "The workspace changed in another tab" },
  last_owner: { status: 409, title: "A workspace needs an owner" },
  already_deleted: { status: 409, title: "This workspace is already deleted" },
  restored_meanwhile: { status: 409, title: "This workspace was restored meanwhile" },
  owns_another: { status: 409, title: "You've started another workspace" },
  not_yours: { status: 409, title: "That code isn't waiting for you" },
  no_plan: { status: 409, title: "There's no plan yet" },
  already_covered: { status: 409, title: "Your plan already includes that" },
  has_plan: { status: 409, title: "You already pay for a plan" },
  bad_code: { status: 400, title: "That isn't a sign-in code" },
  bad_name: { status: 400, title: "That name won't do" },
  bad_plan: { status: 400, title: "That isn't a plan" },
  bad_scopes: { status: 400, title: "Choose what it can do" },
  no_sites: { status: 400, title: "Add a site first" },
  confirm_name: { status: 400, title: "Type the workspace's name" },
  this_browser: { status: 400, title: "That's this browser" },
  stripe_failed: { status: 502, title: "Stripe didn't finish" },
} as const satisfies Record<string, { status: number; title: string }>;

export type ApiErrorCode = keyof typeof API_ERRORS;
export type AppErrorCode = keyof typeof APP_ERRORS;
export type ErrorCode = ApiErrorCode | AppErrorCode;

const ALL: Record<ErrorCode, { status: number; title: string }> = { ...API_ERRORS, ...APP_ERRORS };

/** The status a code is answered with. */
export const statusOf = (code: ErrorCode): number => ALL[code].status;
/** A code's title: what went wrong, in a few words. */
export const titleOf = (code: ErrorCode): string => ALL[code].title;

export interface ProblemDocument {
  type: string; title: string; status: number; code: ErrorCode; detail?: string; requestId?: string;
  [more: string]: unknown;
}

/** The body of a problem: `detail` only when it says more than the title. */
export function problemDocument(code: ErrorCode, o: { detail?: string; requestId?: string; extra?: Record<string, unknown> } = {}): ProblemDocument {
  const { status, title } = ALL[code];
  return {
    type: code in API_ERRORS ? `https://developer.seaforms.io/api/errors/#${code}` : "about:blank",
    title,
    status,
    code,
    ...(o.detail && o.detail !== title ? { detail: o.detail } : {}),
    ...o.extra,
    ...(o.requestId ? { requestId: o.requestId } : {}),
  };
}

/**
 * A problem as a response: `application/problem+json`, never cached. A 401 says how to sign in,
 * unless the caller names its own challenge (the MCP server's, RFC 9728).
 */
export function problem(code: ErrorCode, o: { detail?: string; requestId?: string; extra?: Record<string, unknown>; headers?: Record<string, string> } = {}): Response {
  // The status is the code's, whatever `extra` carries (a form's `status` is its open/paused/closed state).
  const status = statusOf(code);
  const h = new Headers({ "Content-Type": "application/problem+json", "Cache-Control": "no-store", ...o.headers });
  if (status === 401 && !h.has("WWW-Authenticate")) h.set("WWW-Authenticate", code === "session_invalid" ? 'Bearer realm="form"' : 'Bearer realm="seaforms"');
  return new Response(JSON.stringify(problemDocument(code, o)), { status, headers: h });
}

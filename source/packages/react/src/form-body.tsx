"use client";
/**
 * <Form schema={contact} />: a Seaforms form, rendered on the server as real HTML (schema §10.4),
 * styled by your site (§15), and brought to life in the browser (§11): steps, questions that
 * appear as you answer, errors, the live price, focus and announcements, and sending through the
 * Form API (api.md §3, §4) with the thank-you shown in place.
 *
 * The first browser render is identical to the server's HTML, so nothing moves when JavaScript
 * arrives. Inputs are the browser's own (uncontrolled): the runtime reads them with the same
 * parser the server uses, so typing is never slowed and answers given before JavaScript loaded
 * are kept. Nothing is requested from our server until the visitor first touches the form.
 */
import { billingEmail, billingEmailField, bookingMessages, couponRefusal, fieldsByKey, currencyDecimals, currencyOf, evaluate, fillTokens, formatMoney, fromDayNumber, isEmail, isRelativeDate, messageText, paymentField, resolveDate, todayIn, tokenValues, type Answers, type Coupon, type CouponResult, type Evaluation, type Field, type PriceBreakdown, type FieldError, type FileRef, type FormDefinition, type MessageKey } from "@seaforms/core";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type FocusEvent, type DragEvent, type ChangeEvent } from "react";
import { copySuffix, freeSuffix, takeCopy } from "./copies.ts";
import { DemoClient } from "./demo-client.ts";
import { FormClient, type CheckoutStatus, type FormStatus, type PaymentInfo, type Problem, type SessionInfo, type SubmitResult } from "./client.ts";
import { addDays, addMonths, fitFor, weekStart, zoneLabel, type BookedEvent, type BookingFit, type BookingView } from "./booking.tsx";
import { scrubAddress, takeLink } from "./link.ts";
import { FormMarkup, timeGoSteps, UpdateNotice, type LaterView, type UploadItem, type View } from "./markup.tsx";
import type { PayView } from "./payment.tsx";
import { appearanceFrom, type StripeClient, type StripeElement, type StripeElements, type StripeFactory } from "./stripe-js.ts";
import type { ClassNames } from "./parts.ts";
import { emit, mainUnits, type EventFacts, type Money } from "./analytics.ts";
import { answersToSend, applyPrefill, changedNames, controlFor, errorTexts, fadeIn, formIsDirty, isFirstStop, isOnDark, isTyping, keepAnswer, nameOf, nextQuantity, pageFills, prefersReducedMotion, readAnswers, restoreAnswers, screenFocus, stepErrors, stepKeys, upGoesBack } from "./runtime.ts";
import { checkIds, pathCanChange, questionAt, screenKeys, screenPath, screensOf, stepPath, type Screen } from "./screens.ts";
import { DEFAULT_API, prepareDefinition, unsupportedFeatures } from "./definition.ts";
import type { HumanCheck } from "./human-check.ts";

export { DEFAULT_API, prepareDefinition, SUPPORTED_FEATURES, unsupportedFeatures } from "./definition.ts";

/**
 * The day the first render evaluates on. Nothing is answered yet, so no date condition can
 * hold and any fixed day gives the same result (core's `estimate` does the same). A fixed
 * day keeps the server's HTML and the browser's first render identical.
 */
const FIRST_RENDER_DAY = "2000-01-01";

export interface StepChange { stepId: string; index: number; direction: "forward" | "back" }
export interface StepErrors { stepId: string; fields: string[] }
export interface Submitted { submissionId: string; ending: string }

export interface FormProps {
  /**
   * The form file from `npx seaforms pull` (`import contact from "./forms/contact.seaforms.json"`),
   * or the same thing fetched while the site builds: `await getForm("frm_…")` from `@seaforms/react/server`.
   */
  schema: unknown;
  /** A class for the `<form>` element. */
  className?: string;
  /** Your classes, keyed by part (`input`, `label`, `button-submit` …). Every element also has `data-sf="<part>"`. */
  classNames?: ClassNames;
  /** The heading level for step titles and endings. Default 2. */
  headingLevel?: 2 | 3 | 4;
  /**
   * Only for two copies of the same form on one page: a suffix that keeps their element ids apart from
   * the first moment. Without one, the second copy gets its own ids as its script arrives.
   */
  instance?: string;
  /** Where the form sends. Default `https://api.seaforms.io`. */
  apiBase?: string;
  /**
   * A dev token (`sfd_…`) from the app (Settings → Site details), for trying the form on localhost: answers are
   * stored as tests and never reach your integrations. Ignored by our server anywhere but localhost.
   */
  testToken?: string;
  /** The visitor moved to another step. */
  onStep?: (change: StepChange) => void;
  /** The visitor tried to continue or send with answers that need fixing. */
  onError?: (errors: StepErrors) => void;
  /** The answers were stored. Called before any redirect. */
  onSubmitted?: (result: Submitted) => void;
  /**
   * For a page that never loads this component's script (Astro without a `client:` directive, or
   * server rendering without hydration). The form is drawn the way it works with no JavaScript:
   * every step on one page, follow-up questions shown, one Send at the end, and the thank-you
   * from our server. Leave it off when the form is hydrated.
   */
  static?: boolean;
  /**
   * A demo, for a gallery of forms or a mock-up: the form works as it does on a site (steps, checks,
   * logic, prices, files, times to book) and sends nothing. Send shows the thank-you; a payment
   * question shows where the card fields go, and Save and finish later says what it would email.
   * Discount codes are the ones in `coupons`, given as the form's live settings have them (no code
   * works without). Nothing is stored, and without JavaScript it shows with no Send.
   */
  demo?: boolean | { coupons?: Coupon[] };
  /** @internal The page's HTML came from an earlier renderer (wake.tsx reads it off the page: `MARKUP` in markup.tsx). */
  oldMarkup?: boolean;
}

const NO_ANSWERS: Answers = Object.freeze({}) as Answers;

/** What the form is drawn from: what shows, what it says and what it costs. */
interface Picture { ev: Evaluation; answers: Answers; tokens: Record<string, string>; due: number }

/** The first render's view: nothing answered, the first step on the path showing. */
export function initialView(def: FormDefinition, props: Omit<FormProps, "schema"> = {}, ev = evaluate(def, NO_ANSWERS, { today: FIRST_RENDER_DAY })): View {
  // Conversational opens on the first thing to show: a step of only hidden fields or dividers has no screen.
  const opening = def.presentation.mode === "conversational" ? screenPath(def, ev)[0] : undefined;
  const active = opening?.step ?? stepPath(def, ev)[0] ?? 0;
  const screen = opening?.id;
  return {
    def,
    ev,
    answers: NO_ANSWERS,
    active,
    ...(screen ? { screen } : {}),
    errors: {},
    tokens: {},
    ...(props.demo ? {} : { action: `${(props.apiBase ?? DEFAULT_API).replace(/\/+$/, "")}/f/${def.id}${props.instance ? `?copy=${encodeURIComponent(props.instance)}` : ""}` }),
    idBase: `sf-${def.id}${props.instance ? `-${props.instance}` : ""}`,
    classNames: props.classNames ?? {},
    ...(props.className ? { className: props.className } : {}),
    headingLevel: props.headingLevel ?? 2,
    status: "",
    busy: false,
    ...(props.static ? { static: true } : {}),
    ...(props.oldMarkup ? { old: true } : {}),
  };
}

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const PAY_UNAVAILABLE = "This form can't take payments right now. Try again later.";
const PAY_BLOCKED = "This payment can't go ahead here. Contact the business to finish your order.";

interface CouponState { box: string; state: "checking" | "applied" | "invalid"; code: string; message: string; result?: CouponResult; minSubtotal?: number }
/** A question's files and what became of each: the uploaded file, or why it didn't upload. */
interface Batch { files: File[]; sent: Promise<(FileRef | string)[]>; stop: AbortController }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** No human check of its own (a demo, the builder's preview): the server's verdict stands, nothing is drawn. */
const NO_CHECK: HumanCheck = { kind: "turnstile", use: () => ({}) };
/** The session takes a human check it hasn't passed yet. A server before 18 Dec 2026 says only `turnstile`. */
const waitsForCheck = (s: SessionInfo) => !s.human && (s.check !== undefined ? s.check !== null : s.turnstile);
const ATTRIBUTION = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid", "msclkid"] as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The message key for a form that isn't open (api.md §2.5). */
const statusKey = (s: FormStatus): MessageKey => (s.state === "paused" || s.state === "scheduled" ? "paused" : "closed");

/**
 * The form itself, everything but where Stripe.js comes from. `Form` hands it the loader, which adds
 * Stripe's script to the page; drawing a form's markup for a builder's page (`page.tsx`, the Webflow
 * Designer) needs no loader, and keeps it out of that bundle: Designer apps may not add scripts. With
 * none, a payment question says it can't take payments.
 */
export function FormBody({ schema, onStep, onError, onSubmitted, testToken, loadStripe, humanCheck = NO_CHECK, ...props }: FormProps & {
  loadStripe?: () => Promise<StripeFactory>;
  /** The human check this host does (human-check.ts): Turnstile for <Form>, proof of work for the Webflow live-site script. */
  humanCheck?: HumanCheck;
}) {
  const def = useMemo(() => prepareDefinition(schema), [schema]);
  const fields = useMemo(() => fieldsByKey(def), [def]);
  // A form that takes a payment is sent through checkout, which is how the payment question gets
  // answered: every other answer is checked here as usual, the payment itself isn't (§11.5).
  const payKey = useMemo(() => [...fields.values()].find((x) => x.type === "payment")?.key, [fields]);
  const firstEv = useMemo(() => evaluate(def, NO_ANSWERS, { today: FIRST_RENDER_DAY, ...(payKey ? { checkout: true } : {}) }), [def, payKey]);
  const [copy, setCopy] = useState<string>();
  const first = initialView(def, copy === undefined ? props : { ...props, instance: copy }, firstEv);
  const formRef = useRef<HTMLFormElement>(null);
  const nth = useRef(1);
  // The same form twice on a page: each keeps its own saved answers, and ids that name only its own questions
  // (its labels too). Ids given while drawing stand (`instance`); a page that was drawn without them gets them here.
  useIsoLayoutEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const { n, release } = takeCopy(def.id);
    nth.current = n;
    const was = copySuffix(form, def.id);
    const now = n > 1 ? freeSuffix(form, def.id, n) : was;
    if (now !== (props.instance ?? "")) setCopy(now);
    return release;
  }, [def.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [answers, setAnswers] = useState<Answers>(NO_ANSWERS);
  const [today, setToday] = useState(FIRST_RENDER_DAY);
  const [active, setActive] = useState(first.active);
  const [screen, setScreen] = useState(first.screen);
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const [serverErrors, setServerErrors] = useState<Record<string, FieldError>>({});
  const [started, setStarted] = useState(false);
  const [status, setStatus] = useState("");
  const [fills, setFills] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState("");
  const [closed, setClosed] = useState<string | undefined>();
  const [done, setDone] = useState<string | undefined>();
  // Steps work like tabs (schema §10.4): the form is as tall as the step showing. When something the
  // visitor didn't just ask for takes its place (the thank-you once the server replies, a closed
  // notice, the server sending them back to an answer), the form keeps the room it had, so nothing
  // below it moves. Their next Continue or Back lets it go.
  const [hold, setHold] = useState<number>();
  // A returning visitor's step, offered in the progress line while the form is in view (§11.7).
  const [resumeAt, setResumeAt] = useState<{ step: number; screen?: string }>();
  const holdRoom = useCallback(() => {
    const box = formRef.current?.querySelector<HTMLElement>("[data-sf=steps]");
    if (box) setHold(box.getBoundingClientRect().height);
  }, []);
  // Save and finish later (docs/save-and-finish-later.md §2): the button shows once the server offers
  // links; its screen takes the step's place; an emailed link waits for a press before anything is sent.
  // A demo has links from the start: nothing is fetched to offer them.
  const [linkOffered, setLinkOffered] = useState(!!props.demo);
  const [later, setLater] = useState<LaterView>();
  const [savedNote, setSavedNote] = useState<string>();
  const link = useRef<string | null>(null);
  const paying = useRef(false);                              // a payment started in this session
  const [uploads, setUploads] = useState<Record<string, UploadItem[]>>({});
  const [checkSession, setCheckSession] = useState<SessionInfo>();
  const [awake, setAwake] = useState(false);
  // They've clicked, typed or answered something since the script arrived. Until then, answers it found
  // waiting (typed before it arrived, from the link, saved on an earlier visit) change nothing in sight:
  // that would move the page as it loads (§11.8). Only what's drawn waits (`held`): what's checked, priced
  // and sent, and where Continue goes, are always worked out from their answers as they are (`live`).
  const [acted, setActed] = useState(false);
  const [held, setHeld] = useState<Picture & { def: FormDefinition }>();
  /** What the keyboard was on at that first input: the button there may be the one that goes. */
  const actedOn = useRef<Element | null | undefined>(undefined);
  const act = useCallback(() => {
    if (actedOn.current === undefined) actedOn.current = document.activeElement;
    setActed(true);
  }, []);
  const [booking, setBooking] = useState<BookingView | undefined>();
  const [booked, setBooked] = useState<BookedEvent | undefined>();
  // The step being left while the next slides in over it (steps mode, §11.8: inside the steps' own cell).
  const [leaving, setLeaving] = useState<number>();
  const slide = useRef<StepChange["direction"] | null>(null);
  const [payInfo, setPayInfo] = useState<PaymentInfo | null | undefined>();
  const [pay, setPay] = useState<PayView | undefined>();
  const [coupon, setCoupon] = useState<CouponState | undefined>();
  /** The server's amount after a `price_changed`, kept while our own figure is still the one it corrected. */
  const [quoted, setQuoted] = useState<{ amount: number; local: number; pricing?: PriceBreakdown } | undefined>();

  const applied = coupon?.state === "applied" ? coupon.result : undefined;
  const ev = useMemo(() => (answers === NO_ANSWERS && today === FIRST_RENDER_DAY && !applied ? firstEv
    : evaluate(def, answers, { today, ...(payKey ? { checkout: true } : {}), ...(applied ? { coupon: applied } : {}) })), [def, answers, today, firstEv, payKey, applied]);
  // What Pay will charge: the payment question's amount when it's on their path, raised to Stripe's
  // minimum (§5.7), or the server's figure after it said the price had changed.
  const shownDue = ev.payment && ev.blocks[ev.payment.key]?.visible && ev.payment.amount > 0 ? Math.max(ev.payment.amount, payInfo?.minimum ?? 0) : 0;
  const requoted = quoted && quoted.local === shownDue ? quoted : undefined;
  const due = requoted ? requoted.amount : shownDue;
  // Steps and conversational mode both show one part at a time; conversational shows one question (§4.1.1).
  const convo = def.presentation.mode === "conversational";
  const steps = def.presentation.mode !== "single";
  const path = stepPath(def, ev);
  const sPath = useMemo(() => (convo ? screenPath(def, ev) : []), [convo, def, ev]);
  const msg = useCallback((key: MessageKey) => messageText(def, undefined, { key }), [def]);
  /** A payment that didn't go through: the owner's own words for it, else what Stripe says, else ours. Stripe's word on a field still to fill in stands unless they've worded that too. */
  const payMsg = useCallback((error?: { type?: string; message?: string }) => {
    const key = error?.type === "validation_error" ? "payment_required" as const : "payment_failed" as const;
    const f = payKey ? fields.get(payKey) : undefined;
    return f?.messages?.[key] || def.messages?.[key] ? messageText(def, f, { key }) : error?.message ?? msg("payment_failed");
  }, [def, fields, payKey, msg]);

  // Latest values for event handlers, without re-creating them on every keystroke.
  const live = useRef({ ev, active, path, started, answers, today, screen, sPath, done, due, shownDue, pay, coupon });
  live.current = { ev, active, path, started, answers, today, screen, sPath, done, due, shownDue, pay, coupon };
  /** What every analytics event says about this form (analytics.ts). */
  // What this mount has counted: drawn again after a client-side navigation, the form counts afresh.
  const counted = useRef(new Set<string>());
  const facts = useRef<EventFacts>({ formId: def.id });
  facts.current = { formId: def.id, ...(def.name ? { formName: def.name } : {}), counted: counted.current, ...(props.demo ? { demo: true } : {}) };

  // ── Our server ─────────────────────────────────────────────────────────────
  const client = useRef<FormClient | null>(null);
  const getClient = useCallback(() => {
    const kept = `sf-${def.id}${nth.current > 1 ? `-${nth.current}` : ""}`;
    client.current ??= props.demo
      ? new DemoClient({ formId: def.id, revision: def.revision, hash: def.hash ?? "", storageKey: `seaforms:${kept}` }, def, typeof props.demo === "object" ? props.demo.coupons : [])
      : new FormClient({ apiBase: props.apiBase ?? DEFAULT_API, formId: def.id, revision: def.revision, hash: def.hash ?? "", ...(testToken ? { testToken } : {}), ...(humanCheck !== NO_CHECK ? { check: humanCheck.kind } : {}), storageKey: `seaforms:${kept}`, resumeKey: `seaforms:resume:${kept}` });
    return client.current;
  }, [def, props.apiBase, props.demo, testToken, humanCheck]);

  const showStatus = useCallback((s: FormStatus) => {
    if (s.state !== "open") { holdRoom(); setClosed(s.message ?? msg(statusKey(s))); }
  }, [msg, holdRoom]);

  // The human check (§11.3, human-check.ts), the one this host does, started once the visitor starts.
  // Its pass renews the session as verified. Until then, `human` waits.
  const human = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  const humanReady = () => {
    if (!human.current) { let resolve!: () => void; const promise = new Promise<void>((r) => { resolve = r; }); human.current = { promise, resolve }; }
    return human.current;
  };
  const startCheck = useCallback((s: SessionInfo) => {
    if (waitsForCheck(s)) setCheckSession((was) => was ?? s);
  }, []);
  const checkView = humanCheck.use({
    session: checkSession,
    renew: (pass) => getClient().renew(pass),
    done: () => humanReady().resolve(),
  });
  /** How long Send waits for the check: the check's own while, or the rest of the short fill time since they started (§3.1). */
  const checkWait = (startedAt: number, minFillMs: number) => humanCheck.waitAtSend ?? Math.max(0, startedAt + minFillMs - Date.now());

  /** What the form's `{tokens}` read now (§8). */
  const tokensNow = () => { const l = live.current; return tokensOf(def, l.ev, l.due, bookingKey); };
  const bookingKey = useMemo(() => [...fields.values()].find((x) => x.type === "booking")?.key, [fields]);

  /** Set when only a press on Continue or Send has started the form: they haven't answered anything yet. */
  const pressedOnly = useRef(false);
  /** Continue or Send pressed: text fills in with the answers as they stand. */
  const start = useCallback(() => {
    if (live.current.started || !formRef.current) return;
    live.current.started = true;
    pressedOnly.current = true;
    setStarted(true);
  }, []);
  /**
   * Their first answer, or getting past a step with answers from the link: the owner's counts include them
   * from here. Answers put back from an earlier visit were counted then.
   */
  const answered = useCallback(() => {
    if ((live.current.started && !pressedOnly.current) || !formRef.current) return;
    live.current.started = true;
    pressedOnly.current = false;
    setStarted(true);
    emit(formRef.current, "seaforms:start", { formId: def.id, revision: def.revision }, facts.current);
  }, [def]);

  const announce = useCallback((text: string) => {
    // A changed string is always read out, even when the message repeats.
    setStatus((prev) => (prev === text ? `${text} ` : text));
  }, []);
  // Why a send didn't go through is read out as well as shown.
  useEffect(() => { if (sendError) announce(sendError); }, [sendError, announce]);

  /** The answers the visitor has changed themselves, by name (`<key>`, `<key>__other`): nothing we fill in may replace one, even one they've emptied. */
  const changed = useRef(new Set<string>());

  /**
   * Coming back (schema §11.7): the answers they left go back in (never over anything they've
   * changed since the page loaded), and the form opens on the first step with something missing.
   * The keyboard stays where it is: they didn't ask to be moved. Nor does the page: a later step has
   * its own height, so the form only opens on it while it's still out of sight below. In view, the
   * progress line offers it instead ("Welcome back · Carry on from step 3"), and one tap goes there.
   */
  const comeBack = useCallback((r: NonNullable<SessionInfo["resume"]>) => {
    const form = formRef.current;
    if (!form) return;
    const typed = changed.current.size > 0;
    if (!restoreAnswers(form, fields, r.answers, changed.current)) return;
    const next = readAnswers(form, def);
    setAnswers(next);
    setStarted(true);
    const index = openAt(def, evaluate(def, next, { today: live.current.today }), r.step);
    if (index >= 0 && !typed) {
      let to: string | undefined;
      if (convo) {
        const e = evaluate(def, next, { today: live.current.today });
        const here = screenPath(def, e).filter((x) => x.step === index);
        to = (here.find((x) => screenKeys(def, x).some((k) => e.errors[k] !== undefined)) ?? here[0])?.id;
      }
      const outOfSight = form.getBoundingClientRect().top >= window.innerHeight;
      if (outOfSight) {
        setActive(index);
        if (convo) setScreen(to);
      } else if (index !== live.current.active || (convo && to !== live.current.screen)) {
        setResumeAt({ step: index, ...(to ? { screen: to } : {}) });
      }
    }
    announce("Welcome back. Your answers are filled in.");
  }, [def, fields, convo, announce]);

  /**
   * The first touch opens the session (§3.1). Before it, a page with a form costs nothing, unless
   * they're coming back to saved answers. Not while an emailed link waits for its press: that opens
   * the session itself, with the link.
   */
  const opened = useRef(false);
  const begin = useCallback(() => {
    if (opened.current || link.current) return;
    opened.current = true;
    getClient().session().then((s) => { showStatus(s.status); startCheck(s); setPayInfo(s.payment ?? null); setLinkOffered(s.resumeLink === true); if (s.resume) comeBack(s.resume); }).catch(() => { /* retried on send */ });
  }, [getClient, showStatus, startCheck, comeBack]);

  /**
   * Partial fills (schema §9.9): how far they got, and on Pro what they've answered, saved as they
   * move between steps and as they leave the page. Never waited on. Files aren't saved.
   */
  const savedAs = useRef("");
  const saveable = useCallback((index = live.current.active): [string, Answers | undefined] | null => {
    const c = client.current?.current();
    const s = def.steps[index];
    if (!c || !s || c.partials === "off" || live.current.done) return null;
    const answers = c.partials === "answers"
      ? Object.fromEntries(Object.entries(answersToSend(live.current.ev, live.current.answers, fields)).filter(([k]) => fields.get(k)?.type !== "file")) as Answers
      : undefined;
    return [s.id, answers];
  }, [def, fields]);
  const save = useCallback((index?: number) => {
    const what = saveable(index);
    if (!what) return;
    savedAs.current = JSON.stringify(what);
    void client.current!.partial(...what);
  }, [saveable]);



  const refresh = useCallback(() => {
    const form = formRef.current;
    if (!form) return;
    const next = readAnswers(form, def);
    // A server's verdict on an answer lasts until that answer changes.
    setServerErrors((prev) => {
      const keep = Object.fromEntries(Object.entries(prev).filter(([k]) => same(next[k], live.current.answers[k])));
      return Object.keys(keep).length === Object.keys(prev).length ? prev : keep;
    });
    setAnswers(next);
    setSendError("");
    begin();
    answered();
  }, [def, begin, answered]);

  // ── Moving between steps ──────────────────────────────────────────────────
  // Where the keyboard goes after the next render: a step's title, a question, the thank-you, or an answer to fix.
  const pendingFocus = useRef<"title" | "screen" | "ending" | "later" | "save-again" | "fresh" | `key:${string}` | null>(null);
  /** Focus we move ourselves, which isn't the visitor starting the form. */
  const quiet = useRef(false);

  const goTo = useCallback((index: number, direction: StepChange["direction"], to?: string) => {
    const form = formRef.current;
    const s = def.steps[index];
    if (!form || !s) return;
    const from = def.steps[live.current.active];
    setHold(undefined);
    setResumeAt(undefined);
    setSavedNote(undefined);
    setSendError("");
    setActive(index);
    if (convo) {
      // One question: focus goes straight to its answer, and the count is read out.
      const sp = live.current.sPath;
      const id = to ?? sp.find((x) => x.step === index)?.id;
      setScreen(id);
      pendingFocus.current = "screen";
      const q = questionAt(sp, id);
      announce(`${from !== s && s.title ? `${fillTokens(s.title, tokensNow())}. ` : ""}Question ${q.n} of ${pathCanChange(def) ? "about " : ""}${q.of}`);
      if (from === s) return;                                // still the same step: no step event
    } else {
      pendingFocus.current = "title";
      if (from !== s && live.current.active !== index && !prefersReducedMotion()) {
        slide.current = direction;
        setLeaving(live.current.active);
      }
      const p = live.current.path;
      announce(`Step ${p.indexOf(index) + 1} of ${p.length}${s.title ? `: ${fillTokens(s.title, tokensNow())}` : ""}`);
    }
    const change = { stepId: s.id, index, direction };
    emit(form, "seaforms:step", change, { ...facts.current, step: { number: index + 1, ...(s.title ? { title: s.title } : {}) } });
    onStep?.(change);
    // Where they've got to, for the owner's partial fills (§4.3): saved once the new step is showing.
    setTimeout(() => save(index), 0);
  }, [def, convo, announce, onStep, save]);

  /**
   * Show the errors on these steps and put the keyboard on the first one. From then on, errors in
   * `scope` (the step, or in conversational mode the one question) update as the visitor types.
   */
  const reject = useCallback((indexes: number[], keys: string[], scope?: string[]) => {
    const form = formRef.current;
    if (!form || !keys.length) return;
    setShown((prev) => new Set([...prev, ...keys, ...(scope ?? indexes.flatMap((i) => stepKeys(def, i)))]));
    pendingFocus.current = `key:${keys[0]!}`;
    announce(keys.length === 1 ? "One answer needs your attention." : `${keys.length} answers need your attention.`);
    const s = def.steps[indexes[0]!]!;
    const detail = { stepId: s.id, fields: keys };
    emit(form, "seaforms:error", detail, facts.current);
    onError?.(detail);
  }, [def, announce, onError]);

  /** Checks only the server can make (a throwaway email address) for the fields on this step (§4.2). */
  const serverCheck = useCallback(async (index: number, only?: string[]): Promise<string[]> => {
    const c = client.current?.current();
    const step = def.steps[index];
    if (!c || !step || !c.serverChecks.length) return [];
    const types = new Set(c.serverChecks);
    const keys = (only ?? stepKeys(def, index)).filter((k) => { const f = fields.get(k); return f && types.has(f.type) && live.current.ev.blocks[k]?.visible; });
    if (!keys.length) return [];
    const r = await client.current!.validate(step.id, answersToSend(live.current.ev, live.current.answers, fields));
    if (!r.ok) return [];                                       // a failed check never blocks the visitor
    const errors = Object.fromEntries(Object.entries(r.data.errors).filter(([k]) => !only || only.includes(k)));
    if (!Object.keys(errors).length) return [];
    setServerErrors((prev) => ({ ...prev, ...errors }));
    return Object.keys(errors);
  }, [def, fields]);

  /** Conversational mode: where the visitor is among the screens on their path. */
  const here = () => {
    const { sPath: sp, screen: id } = live.current;
    const i = sp.findIndex((x) => x.id === id);
    return { sp, i, cur: sp[i] as Screen | undefined };
  };

  /** The keys one screen answers for: its fields, and its step's checks when it's the step's last. */
  const screenScope = useCallback((sp: Screen[], i: number): string[] => {
    const x = sp[i];
    if (!x) return [];
    return [...screenKeys(def, x), ...(sp[i + 1]?.step !== x.step ? checkIds(def, x.step) : [])];
  }, [def]);

  /**
   * Shows the part of the form holding this answer, quietly (an error message follows): the step,
   * and in conversational mode the question. Returns the step.
   */
  const reveal = useCallback((key: string): number => {
    const { path: p, sPath: sp, active: at } = live.current;
    if (convo) {
      const i = sp.findIndex((x, n) => screenScope(sp, n).includes(key));
      const x = sp[i];
      if (!x) return at;
      setActive(x.step);
      setScreen(x.id);
      return x.step;
    }
    const i = p.find((n) => stepKeys(def, n).includes(key)) ?? at;
    if (steps && i !== at) setActive(i);
    return i;
  }, [def, convo, steps, screenScope]);

  const moving = useRef(false);
  const next = useCallback(async () => {
    if (moving.current) return;
    start();
    if (convo) {
      const { sp, i, cur } = here();
      if (!cur) return;
      const scope = screenScope(sp, i);
      const errs = scope.filter((k) => live.current.ev.errors[k] !== undefined);
      if (errs.length) return reject([cur.step], errs, scope);
      answered();
      moving.current = true;
      try {
        const fromServer = await serverCheck(cur.step, screenKeys(def, cur));
        if (fromServer.length) return reject([cur.step], fromServer, scope);
        const after = live.current.sPath;                    // the answers may have changed the path meanwhile
        const to = after[after.findIndex((x) => x.id === cur.id) + 1];
        if (to) goTo(to.step, "forward", to.id);
      } finally { moving.current = false; }
      return;
    }
    const { ev: e, active: at, path: p } = live.current;
    const errs = stepErrors(def, e, at);
    if (errs.length) return reject([at], errs);
    answered();
    moving.current = true;
    try {
      const fromServer = await serverCheck(at);
      if (fromServer.length) return reject([at], fromServer);
      const to = p.find((i) => i > at);
      if (to !== undefined && live.current.active === at) goTo(to, "forward");   // unless they've been taken on already
    } finally { moving.current = false; }
  }, [def, convo, goTo, reject, serverCheck, screenScope]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A review's Edit: to the step (or question) asking it, with the keyboard on the answer itself. */
  const editing = useRef<string | null>(null);
  const focusEdited = (): boolean => {
    const el = editing.current && formRef.current ? controlFor(formRef.current, first.idBase, editing.current) : null;
    editing.current = null;
    el?.focus();
    return !!el?.matches(":focus");                           // a booking's times may still be loading: nothing to focus yet
  };
  const edit = (key: string) => {
    const { path: p, sPath: sp, active: at } = live.current;
    const x = convo ? sp.find((s) => screenKeys(def, s).includes(key)) : undefined;
    const to = x?.step ?? p.find((i) => stepKeys(def, i).includes(key));
    if (to === undefined) return;
    editing.current = key;
    if (x || (steps && to !== at)) goTo(to, to > at ? "forward" : "back", x?.id);
    else focusEdited();                                       // already on screen
  };

  const back = useCallback(() => {
    if (convo) {
      const { sp, i } = here();
      const to = sp[i - 1];
      if (to) goTo(to.step, "back", to.id);
      return;
    }
    const { active: at, path: p } = live.current;
    const to = p.filter((i) => i < at).at(-1);
    if (to !== undefined) goTo(to, "back");
  }, [convo, goTo]); // eslint-disable-line react-hooks/exhaustive-deps

  const isLast = (at: number) => !steps || path[path.length - 1] === at;

  // ── Booking: the owner's free times, fetched when the visitor reaches them (§4.5.3) ──
  const bookingAt = useMemo(() => {
    const f = [...fields.values()].find((x) => x.type === "booking");
    return f?.type === "booking" ? { field: f, step: def.steps.findIndex((_, i) => stepKeys(def, i).includes(f.key)) } : null;
  }, [def, fields]);
  const asked = useRef({ times: 0, routing: "" });
  const loadTimes = useCallback(async (again = false) => {
    if (!bookingAt) return;
    const timeZone = visitorZone();
    const today = dayIn(timeZone);
    const last = addDays(today, bookingAt.field.daysAhead ?? 14);
    const turn = ++asked.current.times;                        // an older question's answer is never shown over a newer one's
    asked.current.routing = routingOf(live.current.ev.effective, fields);
    if (again) {
      // Their answers changed which times apply: the ones showing stay until the new ones are here.
      const r = await getClient().slots({ from: today, to: last, timeZone, answers: answersToSend(live.current.ev, live.current.answers, fields) });
      if (!r.ok || turn !== asked.current.times) return;
      const days = r.data.days;
      setBooking((b) => (b ? { ...b, state: "ready", timeZone, today, last, days, ...openDay(b, days, today, last) } : b));
      // A time the new calendar doesn't have isn't theirs to book: they pick again.
      const hidden = formRef.current?.querySelector<HTMLInputElement>(`input[type=hidden][name="sf[${bookingAt.field.key}]"]`);
      if (hidden?.value && !Object.values(days).some((t) => t.includes(hidden.value))) {
        hidden.value = "";
        refresh();
        announce("The times have changed. Pick a time again.");
      }
      return;
    }
    // A size already measured stays while the times load again: it changes only where the visitor can't see it move.
    setBooking((b) => ({ state: "loading", timeZone, today, last, month: b?.month ?? today.slice(0, 7), ...(b?.day ? { day: b.day } : {}), days: b?.days ?? {}, ...(b?.fit ? { fit: b.fit } : {}) }));
    const r = await getClient().slots({ from: today, to: last, timeZone, answers: answersToSend(live.current.ev, live.current.answers, fields) });
    if (turn !== asked.current.times) return;
    if (!r.ok) { setBooking((b) => (b ? { ...b, state: "failed" } : b)); return; }
    const days = r.data.days;
    setBooking((b) => ({ state: "ready", timeZone, today, last, days, ...openDay(b, days, today, last), ...(b?.fit ? { fit: b.fit } : {}) }));
  }, [bookingAt, fields, getClient, refresh, announce]);
  // On one page there's no step to arrive on, so the booking and the card fields load as the visitor
  // nears them (before they're in sight, so what loads has its size by then) or first touches the form.
  const [near, setNear] = useState(false);
  useEffect(() => {
    const parts = formRef.current?.querySelectorAll("[data-sf=booking],[data-sf=payment]");
    if (!awake || steps || !parts?.length) return;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const seen = new IntersectionObserver((all) => { if (all.some((x) => x.isIntersecting)) { seen.disconnect(); setNear(true); } }, { rootMargin: "600px 0px" });
    parts.forEach((x) => seen.observe(x));
    return () => seen.disconnect();
  }, [awake, steps]);
  // Each time the visitor reaches the booking step: earlier answers may have changed which calendar it books.
  // Once per arrival: on the booking's step, starting the form there doesn't ask again.
  const atTimes = !!bookingAt && (steps ? active === bookingAt.step : near || started);
  useEffect(() => {
    if (awake && atTimes) void loadTimes();
  }, [awake, atTimes, loadTimes]);
  // An answer changed beside the calendar can change which one it books (§9.13): its times are asked for
  // again once the visitor pauses.
  const routing = bookingAt ? routingOf(ev.effective, fields) : "";
  useEffect(() => {
    if (!awake || !atTimes || routing === asked.current.routing) return;
    const t = setTimeout(() => void loadTimes(true), 400);
    return () => clearTimeout(t);
  }, [awake, atTimes, routing, loadTimes]);

  /**
   * The booking question's size, measured (§4.5.3, §11.8): the weeks its months need and the rows
   * of times its busiest day fills, at the columns the list has now. Until then it holds six weeks
   * and the whole times box. The measured size is applied only where that moves nothing the visitor
   * sees: as the question first shows (on the step they just moved to), while it's below the
   * visible part of the page, or as they use the calendar itself (a day, a month), whose boxes above
   * the times stay where they are. Never while any other press is under way: the question shrinking
   * would move a button below it (Send) out from under the mouse, and the press would be lost.
   */
  const bookingShown = useRef(false);
  const pendingFit = useRef<BookingFit | null>(null);
  const lastPress = useRef(0);
  const pressing = useRef(false);
  const timesRoom = useRef<number | null>(null);
  const measureFit = useCallback((b: BookingView, box: HTMLElement): BookingFit | null => {
    if (b.state !== "ready" && b.fit) return b.fit;            // loading again: keep the size it has
    const list = box.querySelector<HTMLElement>("[data-sf=booking-time-list]");
    if (!list) return null;
    const cs = getComputedStyle(list);
    const row = Number.parseFloat(cs.gridAutoRows);
    if (!(row > 0)) return null;
    // The room `--sf-booking-times` gives: the list's height before it was first measured.
    if (!box.hasAttribute("data-fit")) timesRoom.current = list.getBoundingClientRect().height;
    const cols = cs.gridTemplateColumns.split(/\s+/).filter(Boolean).length;
    return fitFor(b, { cols, row, gap: Number.parseFloat(cs.rowGap) || 0, room: timesRoom.current ?? row * 3 }, weekStart(def.locale));
  }, [def.locale]);
  useIsoLayoutEffect(() => {
    const box = formRef.current?.querySelector<HTMLElement>("[data-sf=booking]");
    const shown = !!box && box.getClientRects().length > 0;
    const justShown = shown && !bookingShown.current;
    bookingShown.current = shown;
    pendingFit.current = null;
    if (!box || !shown || !booking || booking.sample || booking.state === "failed") return;
    const target = measureFit(booking, box);
    if (!target || same(target, booking.fit)) return;
    if (justShown || box.getBoundingClientRect().top >= window.innerHeight || (!pressing.current && Date.now() - lastPress.current < 400)) setBooking((b) => (b ? { ...b, fit: target } : b));
    else pendingFit.current = target;
  });
  /** A press in the form. On the calendar (never its times), a size waiting to be applied is applied now. */
  const pressed = useCallback((t: EventTarget | null) => {
    const el = t as Element | null;
    if (el?.closest?.("[data-sf=booking-time-list]")) return;
    lastPress.current = Date.now();
    if (!el?.closest?.("[data-sf=booking]")) return;
    const fit = pendingFit.current;
    if (fit) { pendingFit.current = null; setBooking((b) => (b ? { ...b, fit } : b)); }
  }, []);

  // Until the mouse or finger is up (wherever it goes), nothing of ours may move what's under it.
  useEffect(() => {
    const up = () => {
      pressing.current = false;
      setTimeout(() => afterPress.current.splice(0).forEach((f) => f()), 0);   // after the click this makes
    };
    const ends = ["pointerup", "pointercancel"] as const;
    ends.forEach((e) => window.addEventListener(e, up, true));
    return () => ends.forEach((e) => window.removeEventListener(e, up, true));
  }, []);

  // ── Payment: Stripe's own fields, loaded a step before the visitor reaches them (§5.7, §11.5, §11.8) ──
  const payAt = useMemo(() => (payKey ? def.steps.findIndex((_, i) => stepKeys(def, i).includes(payKey)) : -1), [def, payKey]);
  const stripeRef = useRef<{ stripe: StripeClient; elements: StripeElements; element: StripeElement } | null>(null);
  const mountPay = useCallback(async (info: PaymentInfo) => {
    const form = formRef.current;
    const box = form?.querySelector<HTMLElement>("[data-sf=payment-element]");
    if (!form || !box || stripeRef.current) return;
    setPay({ state: "loading", testMode: info.testMode });
    try {
      if (!loadStripe) throw new Error("No way to load Stripe.js here");
      const Stripe = await loadStripe();
      if (stripeRef.current) return;
      // Direct charges: Stripe.js opens on the owner's own account. Deferred: nothing is created until Pay.
      const stripe = Stripe(info.publishableKey, { stripeAccount: info.account });
      const elements = stripe.elements({ mode: "payment", amount: Math.max(live.current.due, info.minimum), currency: currencyOf(def).toLowerCase(), ...appearanceFrom(form) });
      // The form has already asked for their email, so Stripe's fields don't: it's passed when they pay.
      // Not as `defaultValues`: that signs them up to Link unasked, and Pay then demands a name and phone.
      const element = elements.create("payment", { layout: "tabs", ...(billingEmailField(def) ? { fields: { billingDetails: { email: "never" } } } : {}) });
      // Ready while out of sight (on a step or screen not showing yet, or below the visible part of the
      // page): the box fits them now, so nothing the visitor can see moves. On screen, it keeps its
      // reserved height until the visitor first clicks or tabs into them (§11.8).
      element.on("ready", () => {
        const outOfSight = box.getClientRects().length === 0 || box.getBoundingClientRect().top >= window.innerHeight;
        setPay({ state: "ready", testMode: info.testMode, ...(outOfSight ? { open: true } : {}) });
      });
      // The visitor is in the card fields: from now on the box fits them (§11.8).
      element.on("focus", () => { act(); setPay((p) => (p?.state === "ready" && !p.open ? { ...p, open: true } : p)); });   // their clicks and keys in it never reach the form
      element.on("loaderror", () => { stripeRef.current = null; element.destroy(); setPay({ state: "failed", testMode: info.testMode }); });
      element.mount(box);
      stripeRef.current = { stripe, elements, element };
    } catch {
      setPay({ state: "failed", testMode: info.testMode });
    }
  }, [def, payKey, loadStripe]);
  const loadPay = useCallback(() => {
    if (props.demo) { setPay({ state: "demo", testMode: false }); return; }
    if (payInfo === null) { setPay({ state: "unavailable", testMode: false }); return; }
    if (payInfo) { void mountPay(payInfo); return; }
    // The session says whether this form can take payments, and on which account.
    getClient().session().then((s) => setPayInfo(s.payment ?? null), () => setPay({ state: "failed", testMode: false }));
  }, [payInfo, mountPay, getClient, props.demo]);
  useEffect(() => {
    // A step early, so they're ready (and fitted, out of sight) by the time the visitor arrives.
    if (!awake || !payKey || !(steps ? active >= payAt - 1 : near || started)) return;
    loadPay();
  }, [awake, payKey, steps, active, payAt, near, started, loadPay]);
  // Stripe's own amount (the one Apple Pay's sheet shows) follows the price.
  useEffect(() => { if (due > 0) stripeRef.current?.elements.update({ amount: due }); }, [due]);
  useEffect(() => () => { stripeRef.current?.element.destroy(); stripeRef.current = null; }, []);

  // ── Discount codes, checked by our server; the codes are never in the page (§5.6) ──
  const money = useCallback((minor: number) => formatMoney(minor, currencyOf(def), def.locale), [def]);
  const refusal = useCallback((reason?: string, minSubtotal?: number) => couponRefusal(reason, minSubtotal === undefined ? undefined : money(minSubtotal)), [money]);
  // One code at a time, from the box it was typed in. `turn` moves on whenever that code stops being the
  // one asked about (another code, the box edited or gone), so a late answer is never put on a newer one.
  const couponTurn = useRef(0);
  const couponCheck = useRef<Promise<void>>(Promise.resolve());
  const dropCoupon = useCallback(() => { couponTurn.current++; setCoupon(undefined); }, []);
  const applyCoupon = useCallback(async (at: Element | null) => {
    const box = at?.getAttribute("data-id") ?? "";
    const code = at?.querySelector<HTMLInputElement>("[data-sf=coupon-input]")?.value.trim() ?? "";
    const turn = ++couponTurn.current;
    if (!code) {
      if (live.current.coupon) announce("Code removed.");
      setCoupon(undefined);
      return;
    }
    begin();
    setCoupon({ box, state: "checking", code, message: "Checking the code…" });
    const r = await getClient().checkCoupon(code, answersToSend(live.current.ev, live.current.answers, fields));
    if (turn !== couponTurn.current) return;
    if (!r.ok) {
      setCoupon({ box, state: "invalid", code, message: r.code === "rate_limited" ? "Too many tries. Try again later." : r.code === "network" ? msg("network") : "The code couldn't be checked. Try again." });
      return;
    }
    if (!r.data.valid) { setCoupon({ box, state: "invalid", code, message: refusal(r.data.reason, r.data.minSubtotal) }); return; }
    const c = r.data.coupon;
    const cur = currencyOf(def);
    const off = c.kind === "percent" ? `${c.value}% off` : `${money(Math.round(c.value * 10 ** currencyDecimals(cur)))} off`;
    setCoupon({ box, state: "applied", code: c.code, result: c, ...(r.data.minSubtotal !== undefined ? { minSubtotal: r.data.minSubtotal } : {}), message: `${c.code} applied: ${off}.` });
  }, [def, fields, getClient, begin, announce, msg, money, refusal]);
  // A code with a minimum drops off when the order falls below it (api.md §4.5).
  useEffect(() => {
    if (coupon?.state !== "applied" || coupon.minSubtotal === undefined || !ev.pricing) return;
    if (ev.pricing.subtotal < coupon.minSubtotal) setCoupon({ box: coupon.box, state: "invalid", code: coupon.code, message: refusal("min_subtotal", coupon.minSubtotal) });
  }, [coupon, ev.pricing, refusal]);
  // Its box went with the path it was on: so does the code.
  useEffect(() => { if (coupon && ev.blocks[coupon.box]?.visible === false) dropCoupon(); }, [coupon, ev.blocks, dropCoupon]);

  // ── Files: uploaded as soon as they're picked (§4.4) ───────────────────────
  const batches = useRef(new Map<string, Batch>());
  const uploadOne = useCallback(async (key: string, batch: Batch, i: number): Promise<FileRef | string> => {
    const r = await getClient().upload(key, batch.files[i]!, batch.stop.signal);
    const err = r.ok ? undefined : r.errors?.[key];
    const message = r.ok ? "" : err ? messageText(def, fields.get(key), err) : msg(r.code === "network" ? "network" : r.code === "rate_limited" ? "rate_limited" : "server");
    // Files picked in their place meanwhile have their own list.
    if (batches.current.get(key) === batch) setUploads((prev) => {
      const list = [...(prev[key] ?? [])];
      if (list[i]) list[i] = r.ok ? { name: list[i]!.name, size: list[i]!.size, state: "done" } : { ...list[i]!, state: "failed", message };
      return { ...prev, [key]: list };
    });
    return r.ok ? r.data : message;
  }, [def, fields, getClient, msg]);

  const startUploads = useCallback((input: HTMLInputElement) => {
    const form = formRef.current;
    const key = nameOf(input);
    if (!form || !key) return;
    // What they'd picked before gives up its place: our server counts every file it still has for the question (§4.4).
    const old = batches.current.get(key);
    old?.stop.abort();
    batches.current.delete(key);
    const cleared = old?.sent.then((sent) => Promise.all(sent.map((x) => (typeof x === "string" ? null : getClient().removeUpload(x.id)))));
    const files = [...(input.files ?? [])];
    // Check type, size and count here first: a file we'd refuse is never sent.
    const check = evaluate(def, readAnswers(form, def), { today: live.current.today });
    if (check.errors[key] || !files.length) {
      setShown((prev) => new Set([...prev, key]));
      setUploads((prev) => { const { [key]: _gone, ...rest } = prev; return rest; });
      return;
    }
    const batch: Batch = { files, stop: new AbortController(), sent: Promise.resolve([]) };
    batches.current.set(key, batch);
    setUploads((prev) => ({ ...prev, [key]: files.map((f) => ({ name: f.name, size: f.size, state: "uploading" })) }));
    batch.sent = Promise.resolve(cleared).then(() => Promise.all(files.map((_, i) => uploadOne(key, batch, i))));
  }, [def, getClient, uploadOne]);

  /** The files that didn't upload, once more. */
  const retryUploads = useCallback((key: string, batch: Batch, was: (FileRef | string)[]) => {
    setUploads((prev) => ({ ...prev, [key]: (prev[key] ?? []).map((x, i) => (typeof was[i] === "string" ? { name: x.name, size: x.size, state: "uploading" } : x)) }));
    batch.sent = Promise.all(was.map((x, i) => (typeof x === "string" ? uploadOne(key, batch, i) : x)));
    return batch.sent;
  }, [uploadOne]);

  /**
   * The file picker opening over files that didn't upload lets those go, and keeps the ones that did.
   * Picking the same file again is then a change the browser tells us about, and closing the picker
   * with nothing picked is the way to send an optional question without them.
   */
  const dropFailed = useCallback((input: HTMLInputElement) => {
    const key = nameOf(input);
    const batch = key ? batches.current.get(key) : undefined;
    const items = key ? uploads[key] : undefined;
    if (!key || !batch || !items?.some((x) => x.state === "failed") || items.some((x) => x.state === "uploading")) return;
    const good = (_: unknown, i: number) => items[i]?.state === "done";
    const files = batch.files.filter(good);
    const keep = new DataTransfer();
    files.forEach((f) => keep.items.add(f));
    input.files = keep.files;
    if (files.length) batches.current.set(key, { files, stop: batch.stop, sent: batch.sent.then((sent) => sent.filter(good)) });
    else batches.current.delete(key);
    setUploads((prev) => { const { [key]: _gone, ...rest } = prev; return files.length ? { ...rest, [key]: items.filter(good) } : rest; });
    refresh();
  }, [uploads, refresh]);

  // ── Sending (§4.6), and paying (§4.7) ──────────────────────────────────────
  /** Sent (or paid): the ending shows in place, or the owner's redirect is followed. */
  const finished = useCallback((data: SubmitResult, paid?: Money) => {
    const form = formRef.current;
    if (!form) return;
    client.current?.finish();
    const ending = data.ending ?? live.current.ev.ending ?? def.endings[0]?.id ?? "";
    holdRoom();
    // The booked time, for the thank-you's calendar links: as our server booked it, else as picked.
    const picked = bookingAt ? live.current.ev.effective[bookingAt.field.key] : undefined;
    if (bookingAt && typeof picked === "string") {
      const b = data.booking;
      const start = b?.start ?? picked;
      const title = b?.title || def.name || "Booking";
      setBooked({ start, end: b?.end ?? new Date(Date.parse(start) + (bookingAt.field.durationMinutes ?? 30) * 60_000).toISOString(), title, ...(b?.meetingUrl ? { meetingUrl: b.meetingUrl } : {}) });
    }
    setDone(ending);
    pendingFocus.current = "ending";
    const e = def.endings.find((x) => x.id === ending);
    if (e) announce(fillTokens(e.title, tokensNow()));
    const result = { submissionId: data.submission, ending };
    if (paid) emit(form, "seaforms:payment", { ...paid }, facts.current);
    const pr = live.current.ev.pricing;
    emit(form, "seaforms:submit", result, { ...facts.current, ...(pr ? { value: mainUnits(pr.total, pr.currency) } : {}), ...(paid ? { paid } : {}) });
    onSubmitted?.(result);
    if (data.redirect && /^https?:\/\//i.test(data.redirect)) window.location.assign(data.redirect);
  }, [def, announce, onSubmitted, bookingAt]);

  /**
   * After Stripe confirms: our server finalises the submission when Stripe tells it the payment
   * succeeded (or, a few seconds late, by asking Stripe). Asked at 1, 1, 2, 3, then every 5 seconds,
   * for up to 2 minutes (api.md §4.7).
   */
  const settle = useCallback(async (submission: string, statusToken: string) => {
    const c = getClient();
    const waits = [1000, 1000, 2000, 3000];
    const until = Date.now() + 120_000;
    let outcome: CheckoutStatus | null = null;
    for (let i = 0; Date.now() < until; i++) {
      await sleep(waits[i] ?? 5000);
      const r = await c.checkoutStatus(submission, statusToken);
      if (r.ok && r.data.state !== "pending") { outcome = r.data; break; }
    }
    // Revenue is what our server says Stripe confirmed, never the price on the page; a test payment is none.
    const paid = outcome?.paid && !outcome.paid.testMode ? mainUnits(outcome.paid.amount, outcome.paid.currency) : undefined;
    if (outcome?.state === "complete") return finished({ submission, ending: outcome.ending ?? null, ...(outcome.redirect ? { redirect: outcome.redirect } : {}) }, paid);
    if (outcome?.state === "failed") return setSendError(outcome.error === "payment_blocked" ? PAY_BLOCKED : payMsg());
    if (outcome?.state === "abandoned") return setSendError(msg("server"));
    setSendError("Payment received. We'll email your confirmation.");
  }, [getClient, finished, msg, payMsg]);

  const sending = useRef(false);
  const send = useCallback(async () => {
    const form = formRef.current;
    if (!form || sending.current) return;
    sending.current = true;
    setBusy(true);
    setSendError("");
    try {
      const c = getClient();
      let s: SessionInfo;
      try { s = await c.session(); } catch (e) { setSendError(msg((e as { problem?: Problem }).problem?.code === "rate_limited" ? "rate_limited" : "network")); return; }
      if (s.status.state !== "open") { showStatus(s.status); return; }

      // Files finish uploading first. One that failed is tried again, and shown on its question if it fails still.
      // A discount code still being checked: the answer first, so it's counted or they're told why not.
      if (live.current.coupon?.state === "checking") {
        await couponCheck.current;
        await sleep(0);                                          // the new price is drawn
        const c2 = live.current.coupon as CouponState | undefined;
        if (c2?.state === "invalid") { setSendError(c2.message); return; }
      }
      const answers = answersToSend(live.current.ev, live.current.answers, fields);
      for (const [key, batch] of batches.current) {
        if (!(key in answers)) continue;
        let files = await batch.sent;
        if (files.some((x) => typeof x === "string")) files = await retryUploads(key, batch, files);
        const why = files.find((x) => typeof x === "string");
        if (typeof why === "string") {
          const at = reveal(key);
          reject([at], [key]);
          return setSendError(why);
        }
        answers[key] = files as FileRef[];
      }

      // No human check yet: wait for it a while (checkWait).
      // They're thanked either way; without the check, what they send is kept as spam, and "Not spam" sends it on.
      if (waitsForCheck(s)) await Promise.race([humanReady().promise, sleep(checkWait(c.startedAt, s.minFillMs))]);

      const params = new URLSearchParams(location.search);
      const attribution = Object.fromEntries(ATTRIBUTION.flatMap((k) => { const v = params.get(k); return v ? [[k, v.slice(0, 200)]] : []; }));
      const meta = {
        page: { url: location.href.slice(0, 2000), ...(document.title ? { title: document.title.slice(0, 300) } : {}), ...(document.referrer ? { referrer: document.referrer.slice(0, 2000) } : {}) },
        ...(() => { try { return { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }; } catch { return {}; } })(),
        ...(navigator.language ? { locale: navigator.language } : {}),
        ...(Object.keys(attribution).length ? { attribution } : {}),
        mode: convo ? "conversational" : steps ? "steps" : "one-page",
      };
      const honeypot = form.querySelector<HTMLInputElement>('[name="sf_hp"]')?.value ?? "";
      const code = live.current.coupon?.state === "applied" ? live.current.coupon.code : undefined;
      const extra = { ...(honeypot ? { honeypot } : {}), ...(code ? { coupon: code } : {}) };

      // A payment due: Stripe checks its own fields, our server checks everything else and creates
      // the payment, then Stripe confirms it, a bank's check included (§11.5).
      const amount = live.current.due;
      if (payKey && amount > 0 && !props.demo) {
        if (!s.payment) { setSendError(PAY_UNAVAILABLE); return; }
        const st = stripeRef.current;
        if (!st || live.current.pay?.state !== "ready") { setSendError("The payment fields are still loading. Try again in a moment."); return; }
        const checked = await st.elements.submit();
        if (checked.error) { setSendError(payMsg(checked.error)); return; }
        const r = await c.checkout({ answers, meta, ...extra, expected: { amount, currency: currencyOf(def) } });
        if (!r.ok) return refused(r);
        if (!("statusToken" in r.data)) return finished(r.data);          // paid already (a retry)
        paying.current = true;                                          // from here a saved-answer link would wait on this payment (§4)
        const { submission, statusToken, payment } = r.data;
        // Read as they press Pay, so it's the address they've ended up with.
        const email = billingEmail(def, answers);
        const confirmed = await st.stripe.confirmPayment({
          elements: st.elements,
          clientSecret: payment.clientToken,
          confirmParams: {
            // After a bank's check on another page, the page comes back here and carries on (§4.7).
            return_url: `${location.href.split("#")[0]}#sf-pay-${submission}.${statusToken}`,
            ...(email ? { payment_method_data: { billing_details: { email } } } : {}),
          },
          redirect: "if_required",
        });
        if (confirmed.error) { setSendError(payMsg(confirmed.error)); return; }
        await settle(submission, statusToken);
        return;
      }

      // Nothing to pay on their path: a form that takes payments still sends through checkout,
      // which clears a payment started earlier in this visit.
      const r = payKey && s.payment
        ? await c.checkout({ answers, meta, ...extra, expected: { amount: 0, currency: currencyOf(def) } })
        : await c.submit({ answers, meta, ...extra });
      if (r.ok && !("statusToken" in r.data)) return finished(r.data);
      if (!r.ok) return refused(r);
      setSendError(msg("price_changed"));
    } finally {
      sending.current = false;
      setBusy(false);
    }

    function refused(r: Problem) {
      switch (r.code) {
        case "validation_failed": {
          const errs = r.errors ?? {};
          setServerErrors((prev) => ({ ...prev, ...errs }));
          const keys = Object.keys(errs);
          // The first answer to fix, in the order the visitor met them.
          const order = convo ? live.current.sPath.flatMap((x, n) => screenScope(live.current.sPath, n)) : live.current.path.flatMap((i) => stepKeys(def, i));
          const firstKey = order.find((k) => keys.includes(k));
          holdRoom();
          const at = firstKey ? reveal(firstKey) : live.current.active;
          reject([at], keys.length ? keys : stepKeys(def, at));
          if (bookingAt && errs[bookingAt.field.key]) void loadTimes();   // that time was just taken: show what's free now
          return;
        }
        case "price_changed":
          // Never charge an amount they weren't shown: show the server's, and they press Pay again.
          if (r.payment) {
            setQuoted({ amount: r.payment.amount, local: live.current.shownDue, ...(r.pricing ? { pricing: r.pricing } : {}) });
            stripeRef.current?.elements.update({ amount: r.payment.amount });
          }
          setSendError(msg("price_changed"));
          return;
        case "coupon_invalid": {
          const cur = live.current.coupon;
          if (cur) setCoupon({ box: cur.box, state: "invalid", code: cur.code, message: refusal(r.reason) });
          setSendError("Your discount code no longer applies. Check the new total, then try again.");
          return;
        }
        case "payment_blocked": setSendError(PAY_BLOCKED); return;
        case "payments_paused": setSendError("This form can't take payments for a little while. Try again in an hour."); return;
        // A form books a time or takes a payment, never both (the checker says so).
        case "unavailable": setSendError(bookingAt ? bookingMessages.unavailable : PAY_UNAVAILABLE); return;
        case "verification_required": setSendError("We're still checking this is a real visit. Try again in a moment."); return;
        // Picked on a page whose address isn't on the site's list: kept in Spam, and nothing was booked.
        case "origin_not_allowed": setSendError(bookingAt ? bookingMessages.notBooked : "This form can't take payments on this website."); return;
        case "form_not_open": showStatus(r.status_ ?? { state: "closed" }); return;
        // The same answers were sent from another tab or device (an emailed link's): never twice.
        case "conflict": setSendError(r.reason === "sent" ? "You already sent this form from another tab or device." : msg("server")); return;
        case "rate_limited": setSendError(msg("rate_limited")); return;
        case "network": setSendError(msg("network")); return;
        default: setSendError(msg("server"));
      }
    }
  }, [def, steps, convo, payKey, getClient, msg, showStatus, reject, reveal, screenScope, finished, settle, refusal, bookingAt, loadTimes, retryUploads, fields, payMsg]);

  // ── Save and finish later (docs/save-and-finish-later.md §2) ────────────────
  /** The screen opens in the step's place, at the step's height, with the first email they gave filled in. */
  const openSave = useCallback(() => {
    const form = formRef.current;
    if (!form) return;
    holdRoom();
    pendingFocus.current = "later";
    if (paying.current) { setLater({ screen: "paying" }); return; }
    const { ev: e, path: p } = live.current;
    let email = "";
    for (const k of p.flatMap((i) => stepKeys(def, i))) {
      const a = e.effective[k];
      if (fields.get(k)?.type === "email" && e.blocks[k]?.visible && typeof a === "string" && a) { email = a; break; }
    }
    const files = [...form.querySelectorAll<HTMLInputElement>("[data-sf=steps] input[type=file]")].some((x) => (x.files?.length ?? 0) > 0);
    const booking = !!bookingAt && !!e.effective[bookingAt.field.key];
    setLater({ screen: "save", email, ...(files ? { files } : {}), ...(booking ? { booking } : {}) });
  }, [def, fields, holdRoom, bookingAt]);

  /** Back to the step they were on, the keyboard back on the button. */
  const closeLater = useCallback(() => {
    setLater(undefined);
    setHold(undefined);
    pendingFocus.current = "save-again";
  }, []);

  const sendingLink = useRef(false);
  const sendLink = useCallback(async () => {
    const form = formRef.current;
    const email = form?.querySelector<HTMLInputElement>("[data-sf=save-input]")?.value.trim() ?? "";
    const stay = (error: string) => { setLater({ screen: "save", email, error }); pendingFocus.current = "key:save-input"; announce(error); };
    if (!form || sendingLink.current) return;
    if (!isEmail(email)) return stay(msg("invalid_email"));
    if (props.demo) { setLater({ screen: "sent", email }); pendingFocus.current = "later"; return; }   // nothing is emailed
    sendingLink.current = true;
    setLater((l) => (l?.screen === "save" ? { ...l, email, busy: true } : l));
    try {
      const c = getClient();
      let s: SessionInfo;
      try { s = await c.session(); } catch { return stay(msg("network")); }
      // A link is only sent once the human check has passed (§4): wait for it a little.
      if (waitsForCheck(s)) await Promise.race([humanReady().promise, sleep(Math.max(8000, humanCheck.waitAtSend ?? 0))]);
      const what = saveable();
      if (!what) return stay(msg("server"));
      const r = await c.resumeLink({ email, page: location.href.split("#")[0]!, step: what[0], answers: what[1] ?? {} });
      if (r.ok) {
        savedAs.current = JSON.stringify(what);                // saved with it, as a step change would
        setLater({ screen: "sent", email });
        pendingFocus.current = "later";
        return;
      }
      const field: string | undefined = r.errors?.email?.key;   // the server also says test_address (a test link to a stranger)
      const consent = Object.keys(r.errors ?? {}).find((k) => k !== "email");
      if (r.code === "conflict" && r.reason === "payment_pending") { paying.current = true; setLater({ screen: "paying" }); pendingFocus.current = "later"; return; }
      return stay(
        field === "blocked_email" ? msg("blocked_email")
          : field === "test_address" ? "Test links go to you or your team."
          : field ? msg("invalid_email")
          : consent ? `To save your answers, first tick “${fillTokens(fields.get(consent)?.label ?? "the box", tokensNow())}”.`
          : r.code === "rate_limited" ? "A link can't be sent right now. Try again later, or carry on now."   // the same whichever limit it was
          : r.code === "conflict" ? "This form was already sent."
          : r.code === "verification_required" ? "We're still checking this is a real visit. Try again in a moment."
          : r.code === "forbidden" || r.code === "origin_not_allowed" || r.code === "bad_request" ? "Links can't be sent from this page."
          : r.code === "network" ? msg("network")
          : "We couldn't send it. Try again in a moment.",
      );
    } finally { sendingLink.current = false; }
  }, [getClient, saveable, msg, announce, fields, props.demo]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * "Show my saved answers": the first time anything is sent for an emailed link (§4). A new
   * session with the link fills in a copy of the saved answers and opens where they saved, saying
   * when that was; the keyboard goes to the step, as moving to it would.
   */
  const openLink = useCallback(async () => {
    const form = formRef.current;
    const token = link.current;
    if (!form || !token || later?.screen !== "welcome" || later.busy) return;
    setLater({ screen: "welcome", busy: true });
    let s: SessionInfo;
    try { s = await getClient().openLink(token); } catch (e) {
      const code = (e as { problem?: Problem }).problem?.code;
      setLater({ screen: "welcome", error: msg(code === "rate_limited" ? "rate_limited" : code === "network" ? "network" : "server") });
      return;
    }
    link.current = null;
    opened.current = true;
    showStatus(s.status); startCheck(s); setPayInfo(s.payment ?? null); setLinkOffered(s.resumeLink === true);
    if (!s.resume) {
      setLater({ screen: "dead" });
      pendingFocus.current = "later";
      return;
    }
    restoreAnswers(form, fields, s.resume.answers, changed.current);
    const next = readAnswers(form, def);
    setAnswers(next);
    setStarted(true);
    const index = Math.max(0, openAt(def, evaluate(def, next, { today: live.current.today }), s.resume.step));
    if (convo) {
      const e = evaluate(def, next, { today: live.current.today });
      const here = screenPath(def, e).filter((x) => x.step === index);
      setScreen((here.find((x) => screenKeys(def, x).some((k) => e.errors[k] !== undefined)) ?? here[0])?.id);
    }
    setActive(index);
    setLater(undefined);
    const note = `Welcome back. These answers were saved on ${savedOn(s.resume.savedAt, def.locale)}. Check them before you send.`;
    setSavedNote(note);
    pendingFocus.current = convo ? "screen" : "title";
    announce(note);
  }, [def, fields, convo, later, getClient, msg, showStatus, startCheck, announce]);

  /** "Start the form instead": the link is forgotten, and so, for this visit, are this device's saved answers. */
  const startInstead = useCallback(() => {
    link.current = null;
    getClient().startFresh();
    setLater(undefined);
    setHold(undefined);
    pendingFocus.current = "fresh";
  }, [getClient]);

  // Back from a bank's check on another page: carry on where the payment got to (§4.7). A demo never pays.
  useEffect(() => {
    if (!awake || !payKey || props.demo) return;
    const m = /^#sf-pay-(sub_[A-Za-z0-9]+)\.(.+)$/.exec(location.hash);
    if (!m) return;
    history.replaceState(history.state, "", location.href.split("#")[0]);
    setBusy(true);
    void settle(m[1]!, decodeURIComponent(m[2]!)).finally(() => setBusy(false));
  }, [awake, payKey, settle, props.demo]);

  // ── Events, all handled once on the form ───────────────────────────────────
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();                                     // with JavaScript, we send; without it, the browser posts (§10.4)
    if (done || closed || later) return;
    start();
    if (convo) {
      const { sp, i } = here();
      if (i < sp.length - 1) { void next(); return; }
      // Every question on the path, in order: the first with an answer to fix.
      for (let n = 0; n < sp.length; n++) {
        const scope = screenScope(sp, n);
        const errs = scope.filter((k) => live.current.ev.errors[k] !== undefined);
        if (!errs.length) continue;
        const at = reveal(errs[0]!);
        reject([at], errs, scope);
        return;
      }
      answered();
      void send();
      return;
    }
    const { ev: e2, active: at, path: p } = live.current;
    if (steps && p[p.length - 1] !== at) { void next(); return; }
    const bad = p.filter((i) => stepErrors(def, e2, i).length);
    if (bad.length) {
      const target = steps ? bad[0]! : at;
      if (steps && target !== at) setActive(target);
      reject(steps ? [target] : bad, steps ? stepErrors(def, e2, target) : bad.flatMap((i) => stepErrors(def, e2, i)));
      return;
    }
    answered();
    void send();
  };

  /** The way on from where the visitor is: the next step (or question), or Send on the last. */
  const goOn = () => {
    const form = formRef.current;
    if (!form) return;
    begin();
    if (convo ? here().i < here().sp.length - 1 : steps && !isLast(live.current.active)) { void next(); return; }
    form.requestSubmit(form.querySelector<HTMLButtonElement>(convo ? "[data-step-active] [data-screen-active] [data-sf=button-submit]" : "[data-step-active] [data-sf=button-submit]") ?? undefined);
  };

  const onClick = (e: MouseEvent<HTMLFormElement>) => {
    const t = e.target as HTMLInputElement;
    if (t instanceof HTMLInputElement && t.type === "file") { dropFailed(t); return; }
    // A booking's picked time, pressed again on a step whose only question it is: the way on (§4.5.3).
    // A new pick only reaches the hidden answer on its change event, after this click.
    if (t instanceof HTMLInputElement && t.name.startsWith("sf-time-") && !done && !later) {
      const key = t.name.slice(8);
      const hidden = formRef.current?.querySelector<HTMLInputElement>(`input[type=hidden][name="sf[${CSS.escape(key)}]"]`);
      if (hidden?.value === t.value && [...timeGoSteps(def).values()].includes(key)) goOn();
      return;
    }
    const btn = (e.target as Element).closest?.("button[data-sf]");
    if (!btn || (btn as HTMLButtonElement).disabled) return;
    const p = btn.getAttribute("data-sf");
    if (p === "button-next") { e.preventDefault(); begin(); void next(); }
    else if (p === "button-back") { e.preventDefault(); back(); }
    else if (p === "resume") { e.preventDefault(); if (resumeAt) goTo(resumeAt.step, "forward", resumeAt.screen); }
    else if (p === "booking-recap") {
      e.preventDefault();
      const to = def.steps.findIndex((s) => s.id === btn.getAttribute("data-step-to"));
      if (to >= 0) goTo(to, "back");
    }
    else if (p === "review-edit") { e.preventDefault(); edit(btn.getAttribute("data-edit") ?? ""); }
    else if (p === "quantity-button") { e.preventDefault(); stepQuantity(btn); }
    else if (p === "booking-nav") {
      e.preventDefault();
      const dir = btn.getAttribute("data-dir") === "next" ? 1 : -1;
      setBooking((b) => (b ? { ...b, month: clampMonth(addMonths(b.month, dir), b) } : b));
    } else if (p === "booking-retry") { e.preventDefault(); void loadTimes(); }
    else if (p === "coupon-button") { e.preventDefault(); couponCheck.current = applyCoupon(btn.closest("[data-sf=coupon]")); }
    else if (p === "payment-retry") { e.preventDefault(); stripeRef.current = null; setPay(undefined); loadPay(); }
    else if (p === "button-save") { e.preventDefault(); if (linkOffered) openSave(); }
    else if (p === "save-button") {
      e.preventDefault();
      if (later?.screen === "save") void sendLink();
      else if (later?.screen === "welcome") void openLink();
      else if (later?.screen === "dead") startInstead();
    } else if (p === "save-back") { e.preventDefault(); if (later?.screen === "welcome") startInstead(); else closeLater(); }
  };

  const stepQuantity = (btn: Element) => {
    const input = btn.closest("[data-sf=quantity]")?.querySelector<HTMLInputElement>("[data-sf=quantity-value]");
    const key = /^sf\[(.+)\]$/.exec(input?.name ?? "")?.[1];
    const f = key ? fields.get(key) : undefined;
    if (!input || !f || f.type !== "quantity" || f.readOnly) return;
    const cur = Number.parseInt(input.value, 10);
    input.value = String(nextQuantity(f, Number.isFinite(cur) ? cur : f.min ?? 0, btn.getAttribute("data-dir") === "up" ? 1 : -1));
    changed.current.add(f.key);
    refresh();
  };

  const onChange = (e: ChangeEvent<HTMLFormElement>) => {
    const t = e.target as unknown as HTMLInputElement;
    if (t.getAttribute?.("data-sf") === "save-input") return;   // where to send a link: not an answer
    // A discount code being changed no longer counts until it's applied again.
    if (t.name === "sf_coupon") { if (live.current.coupon?.box === t.closest("[data-sf=coupon]")?.getAttribute("data-id")) dropCoupon(); return; }
    // Booking: a day shows its times; a time is the answer, kept in the question's hidden input.
    if (t.name?.startsWith("sf-day-")) { setBooking((b) => (b ? { ...b, day: t.value } : b)); return; }
    if (t.name?.startsWith("sf-time-")) {
      const hidden = formRef.current?.querySelector<HTMLInputElement>(`input[type=hidden][name="sf[${CSS.escape(t.name.slice(8))}]"]`);
      if (hidden) hidden.value = t.value;
    }
    const name = nameOf(t);
    const locked = name ? fields.get(name) : undefined;
    if (locked?.readOnly) { keepAnswer(formRef.current!, locked, live.current.answers[locked.key]); return; }
    if (name) changed.current.add(name);
    refresh();
    if (t.type === "file") startUploads(t);
  };

  /**
   * Conversational keys (§4.1.1), only while the keyboard is in the question on screen: Enter
   * continues, a letter or number picks an option, and ↑ or Shift+Tab (from the first control) go back.
   */
  const conversationKey = (e: KeyboardEvent<HTMLFormElement>) => {
    const form = formRef.current;
    const t = e.target as HTMLElement;
    const el = form?.querySelector<HTMLElement>("[data-step-active] [data-screen-active]");
    if (!form || !el || !el.contains(t) || e.nativeEvent.isComposing || e.altKey) return;
    const { sp, i } = here();
    if (e.key === "Enter") {
      if (t instanceof HTMLButtonElement || t instanceof HTMLAnchorElement || (t instanceof HTMLInputElement && t.type === "file")) return;
      // In a long answer, Shift+Enter starts a new line; on a touch keyboard, Enter always does.
      if (t instanceof HTMLTextAreaElement && !e.ctrlKey && !e.metaKey && (e.shiftKey || matchMedia("(pointer: coarse)").matches)) return;
      e.preventDefault();
      if (i < sp.length - 1) { begin(); void next(); }
      else form.requestSubmit(el.querySelector<HTMLButtonElement>("[data-sf=button-submit]") ?? undefined);
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    if (i > 0 && ((e.key === "ArrowUp" && !e.shiftKey && upGoesBack(t, el)) || (e.key === "Tab" && e.shiftKey && isFirstStop(t, el)))) {
      e.preventDefault();
      back();
      return;
    }
    if (e.key.length !== 1 || !/^[a-z0-9]$/i.test(e.key) || e.shiftKey || isTyping(t)) return;
    const fieldsHere = el.querySelectorAll<HTMLElement>("[data-sf=field]");
    const field = t.closest<HTMLElement>("[data-sf=field]") ?? (fieldsHere.length === 1 ? fieldsHere[0]! : null);
    let input: HTMLInputElement | null | undefined = null;
    if (field?.dataset.type === "choice") {
      const k = e.key.toLowerCase();
      const n = /\d/.test(k) ? Number(k) - 1 : k.charCodeAt(0) - 97;
      input = [...field.querySelectorAll<HTMLInputElement>("[data-sf=choices] > [data-sf=choice] > input")][n];
    } else if (field?.dataset.type === "rating") {
      input = field.querySelector<HTMLInputElement>(`[data-sf=rating-item] > input[value="${e.key}"]`);
    }
    if (!input || input.disabled) return;
    e.preventDefault();
    input.click();                                           // picks it (or, for a tick box, toggles it) like a tap would
    input.focus();
  };

  // Enter in a field moves on a step (or sends on the last one), never a surprise post.
  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    // Enter in Save and finish later's email box sends the link; it never sends the form.
    if (e.key === "Enter" && !e.nativeEvent.isComposing && (e.target as HTMLElement).getAttribute?.("data-sf") === "save-input") {
      e.preventDefault();
      void sendLink();
      return;
    }
    // Enter in the discount code box applies the code; it never sends the form.
    if (e.key === "Enter" && !e.nativeEvent.isComposing && (e.target as HTMLElement).getAttribute?.("data-sf") === "coupon-input") {
      e.preventDefault();
      couponCheck.current = applyCoupon((e.target as HTMLElement).closest("[data-sf=coupon]"));
      return;
    }
    if (convo) return conversationKey(e);
    const t = e.target as HTMLElement;
    if (e.key !== "Enter" || e.nativeEvent.isComposing || !(t instanceof HTMLInputElement) || t.type === "file") return;
    e.preventDefault();
    if (steps && !isLast(live.current.active)) void next();
    else formRef.current?.requestSubmit(formRef.current.querySelector<HTMLButtonElement>("[data-step-active] [data-sf=button-submit]") ?? undefined);
  };

  // A format problem (an email missing its @) shows when the visitor leaves the field, not while typing.
  // If it's a press that takes them out of it, once that press is over: the message pushes what's below
  // down, and Back or Continue would move out from under the mouse before it counted.
  const afterPress = useRef<(() => void)[]>([]);
  const onBlur = (e: FocusEvent<HTMLFormElement>) => {
    const t = e.target as unknown as Partial<HTMLInputElement>;
    const key = nameOf(t);
    if (!key) return;
    const err = live.current.ev.errors[key];
    const v = t.value;
    if (!err || err.key === "required" || !v) return;
    const show = () => { act(); setShown((prev) => (prev.has(key) ? prev : new Set([...prev, key]))); };
    if (pressing.current) afterPress.current.push(show); else setTimeout(show, 0);
  };

  const onDrop = (e: DragEvent<HTMLFormElement>) => {
    const drop = (e.target as Element).closest?.("[data-sf=file]");
    const input = drop?.querySelector<HTMLInputElement>("input[type=file]");
    if (!input || !e.dataTransfer?.files.length) return;
    e.preventDefault();
    input.files = e.dataTransfer.files;
    refresh();
    startUploads(input);
  };
  const onDragOver = (e: DragEvent<HTMLFormElement>) => { if ((e.target as Element).closest?.("[data-sf=file]")) e.preventDefault(); };

  // The last save as they leave or hide the page, unless nothing changed since the one before.
  useEffect(() => {
    const onLeave = (e: Event) => {
      if (e.type === "visibilitychange" && document.visibilityState !== "hidden") return;
      const what = live.current.started ? saveable() : null;
      if (!what || JSON.stringify(what) === savedAs.current) return;
      savedAs.current = JSON.stringify(what);
      client.current!.leave(...what);
    };
    window.addEventListener("pagehide", onLeave);
    document.addEventListener("visibilitychange", onLeave);
    return () => { window.removeEventListener("pagehide", onLeave); document.removeEventListener("visibilitychange", onLeave); };
  }, [saveable]);

  // ── Once, when JavaScript arrives ──────────────────────────────────────────
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    form.noValidate = true;                                  // our messages, in place of the browser's bubbles
    setAwake(true);                                          // steps out of view become inert (see StepSection)
    // Hidden values only the browser knows: set now so this first read sees them, and kept in state
    // so React renders the same values from here on.
    const values = pageFills(fields);
    let filled = false;
    for (const [key, value] of Object.entries(values)) {
      const h = form.querySelector<HTMLInputElement>(key === "sf_page" ? "[data-sf-page]" : `input[type=hidden][name="sf[${key}]"]`);
      if (h && h.value !== value) { h.value = value; filled ||= key !== "sf_page"; }
    }
    setFills(values);
    const typed = formIsDirty(form);                         // before the link's answers go in
    for (const name of changedNames(form)) changed.current.add(name);
    const prefilled = applyPrefill(form, fields);            // answers from the link: read below, but they don't start the form
    const day = todayIn(def.timezone, new Date());        // the form's day, as on the server (§7.9)
    for (const f of fields.values()) {
      if (f.type !== "date") continue;
      const input = form.querySelector<HTMLInputElement>(`[name="sf[${f.key}]"]`);
      for (const side of ["min", "max"] as const) {
        const limit = f[side];
        if (!input || !limit || !isRelativeDate(limit)) continue;
        const n = resolveDate(limit, day);
        if (n !== null) input[side] = fromDayNumber(n);
      }
    }
    setToday(day);
    if (filled || typed || prefilled) {
      setAnswers(readAnswers(form, def));
      if (typed) { setStarted(true); begin(); }               // they typed before JavaScript arrived: keep it
    }
    // Files picked before JavaScript arrived go up now.
    form.querySelectorAll<HTMLInputElement>("input[type=file]").forEach((x) => { if (x.files?.length) startUploads(x); });
    emit(form, "seaforms:view", { formId: def.id, revision: def.revision }, facts.current);
    // Opened from an emailed link (docs/save-and-finish-later.md §2): "Welcome back", in the step's
    // place and held at its height, brought into view if it's out of sight. Nothing is sent yet.
    link.current ??= def.presentation.saveResume === true && !props.demo ? takeLink(def.id) : null;
    if (link.current) {
      setTimeout(() => scrubAddress(), 0);
      holdRoom();
      setLater({ screen: "welcome" });
      const r = form.getBoundingClientRect();
      if (r.top < 0 || r.top >= window.innerHeight) form.scrollIntoView({ block: "start", behavior: "instant" });
      pendingFocus.current = "later";
    } else if (getClient().returning()) begin();             // answers saved on an earlier visit: fetch them now
  }, [def, fields, begin, getClient, holdRoom, startUploads, props.demo]);

  // On a dark page the browser's own parts of a control are drawn for dark too (theme.css), and follow
  // a site that switches. Nothing changes size.
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const look = () => form.toggleAttribute("data-sf-dark", isOnDark(form));
    look();
    const watch = new MutationObserver(look);
    for (const el of [document.documentElement, document.body]) watch.observe(el, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-framer-theme"] });
    const system = matchMedia?.("(prefers-color-scheme: dark)");
    system?.addEventListener?.("change", look);
    return () => { watch.disconnect(); system?.removeEventListener?.("change", look); };
  }, []);

  // Save and finish later's button fades in where its room was kept, once links are offered (a demo's is there from the start).
  useIsoLayoutEffect(() => {
    if (linkOffered && !props.demo) formRef.current?.querySelectorAll("[data-sf=button-save]").forEach((b) => fadeIn(b));
  }, [linkOffered, props.demo]);

  // ── What's drawn (§11.8) ───────────────────────────────────────────────────
  const priced = requoted?.pricing ? { ...ev, pricing: requoted.pricing } : ev;
  const tokens = started ? tokensOf(def, priced, due, bookingKey) : {};
  const movedOn = active !== first.active || screen !== first.screen;
  const waiting = !acted && !movedOn;
  const now: Picture = { ev: priced, answers, tokens, due };
  const asLoaded: Picture = held?.def === def ? held : { ev: firstEv, answers: NO_ANSWERS, tokens: {}, due: firstEv.payment?.amount ?? 0 };
  const drawn = waiting ? asLoaded : now;
  // Out of sight below, there's nothing to move: the form is up to date before they reach it.
  useIsoLayoutEffect(() => {
    if (!waiting || (asLoaded.answers === answers && asLoaded.ev === priced) || !formRef.current) return;
    if (formRef.current.getBoundingClientRect().top >= window.innerHeight) setHeld({ def, ...now });
  });
  // Their first input, and the picture catches up with it.
  useIsoLayoutEffect(() => {
    const form = formRef.current;
    if (waiting || !form) return;
    // The button they're on gave its place to the other (Continue, with nothing after it now, is Send): the keyboard goes with it.
    const at = actedOn.current;
    actedOn.current = null;
    if (at && form.contains(at) && at.matches("[data-sf-slot] > [data-sf-off]")) at.parentElement!.querySelector<HTMLElement>(":scope > :not([data-sf-off])")?.focus({ preventScroll: true });
    if (done || closed || later) return;
    // The step or question they were on isn't asked after all: the next one that is, never a blank.
    const { path: p, sPath: sp, active: on, screen: id } = live.current;
    if (convo ? !sp.length || sp.some((x) => x.id === id) : !steps || p.includes(on)) return;
    const order = screensOf(def).map((x) => x.id);
    const to = convo ? sp.find((x) => order.indexOf(x.id) > order.indexOf(id ?? "")) ?? sp.at(-1)! : undefined;
    const step = to?.step ?? p.find((i) => i > on) ?? p.at(-1)!;
    goTo(step, step < on ? "back" : "forward", to?.id);
  }, [waiting, !!later, !!closed]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── After each render: focus, and a quiet fade for whatever just appeared ─
  const visibleBefore = useRef<Set<string> | null>(null);
  useIsoLayoutEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const now = new Set(Object.entries(drawn.ev.blocks).filter(([, b]) => b.visible).map(([k]) => k));
    const before = visibleBefore.current;
    visibleBefore.current = now;
    if (before) for (const k of now) {
      if (before.has(k)) continue;
      fadeIn(form.querySelector(`[data-sf=steps] [data-key="${CSS.escape(k)}"], [data-sf=steps] [data-id="${CSS.escape(k)}"]`));
    }
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    if (target === "later") {
      const screenNow = form.querySelector<HTMLElement>("[data-sf=save]");
      fadeIn(screenNow);
      screenNow?.querySelector<HTMLElement>("[data-sf=save-title]")?.focus({ preventScroll: true });
      return;
    }
    if (target === "fresh") {
      // "Start the form instead": the keyboard goes to the first step, which doesn't start the form.
      const shownNow = form.querySelector<HTMLElement>("[data-sf=step][data-step-active]");
      fadeIn(shownNow);
      quiet.current = true;
      (convo ? screenFocus(shownNow?.querySelector<HTMLElement>("[data-screen-active]") ?? null) : shownNow?.querySelector<HTMLElement>("[data-sf=step-title]") ?? controlFor(form, first.idBase, stepKeys(def, live.current.active)[0] ?? ""))?.focus({ preventScroll: true });
      quiet.current = false;
      return;
    }
    if (target === "save-again" || target === "key:save-input") {
      const el = target === "save-again"
        ? form.querySelector<HTMLElement>("[data-step-active] [data-screen-active] [data-sf=button-save], [data-step-active] [data-sf=nav] [data-sf=button-save]")
        : form.querySelector<HTMLElement>("[data-sf=save-input]");
      if (target === "save-again") fadeIn(form.querySelector("[data-step-active]"));
      el?.focus({ preventScroll: true });
      return;
    }
    if (target === "screen") {
      const shownNow = form.querySelector<HTMLElement>("[data-step-active] [data-screen-active]");
      fadeIn(shownNow);
      if (focusEdited()) return;
      // The card screen: the keyboard goes into Stripe's own fields (they're in Stripe's frame, so no
      // control of ours can take it), but only once the box already fits them (data-open: loaded
      // while out of sight), so focusing them moves nothing on the page (§11.8).
      // Ours first, so the keyboard is somewhere useful where Stripe's can't take it (iOS 13+).
      screenFocus(shownNow)?.focus({ preventScroll: true });
      if (shownNow?.querySelector("[data-sf=payment][data-open]:not([data-due])")) stripeRef.current?.element.focus();
      if (form.getBoundingClientRect().top < 0) form.scrollIntoView({ block: "start" });
    } else if (target === "title" || target === "ending") {
      const shownNow = form.querySelector<HTMLElement>(target === "title" ? "[data-sf=step][data-step-active]" : "[data-sf=ending][data-ending-active]");
      const dir = target === "title" ? slide.current : null;
      slide.current = null;
      if (dir) slideIn(form, shownNow, dir, () => setLeaving(undefined));
      else fadeIn(shownNow);
      if (focusEdited()) return;
      const focus = target === "ending" ? shownNow : shownNow?.querySelector<HTMLElement>("[data-sf=step-title]") ?? controlFor(form, first.idBase, stepKeys(def, live.current.active)[0] ?? "");
      focus?.focus({ preventScroll: true });
      if (form.getBoundingClientRect().top < 0) form.scrollIntoView({ block: "start" });
    } else {
      const key = target.slice(4);
      const check = def.steps.flatMap((s) => s.checks ?? []).find((c) => c.id === key);
      // The question the check is about, when it's in sight.
      const about = check?.fields?.map((k) => controlFor(form, first.idBase, k)).find((x) => x?.closest(convo ? "[data-screen-active]" : "[data-step-active]") && !x.closest("[hidden]"));
      const onCheck = convo ? screenFocus(form.querySelector<HTMLElement>("[data-step-active] [data-screen-active]")) : controlFor(form, first.idBase, stepKeys(def, live.current.active)[0] ?? "");
      (check ? about ?? onCheck : controlFor(form, first.idBase, key))?.focus();
    }
  });

  if (unsupportedFeatures(def).length) return <UpdateNotice v={first} />;

  const allErrors = { ...ev, errors: { ...ev.errors, ...serverErrors } };
  const errors = waiting ? {} : errorTexts(def, allErrors, new Set([...shown, ...Object.keys(serverErrors)]), fields, tokens);
  const pointed = new Set(def.steps.flatMap((s) => (s.checks ?? []).flatMap((c) => (errors[c.id] !== undefined ? c.fields ?? [] : []))));
  const view: View = {
    ...first,
    ev: drawn.ev,
    ...(waiting ? { waiting: drawn.answers } : {}),
    answers,
    active,
    ...(convo && screen ? { screen } : {}),
    errors,
    ...(pointed.size ? { pointed } : {}),
    tokens: drawn.tokens,
    status,
    fills,
    busy,
    ...(sendError ? { sendError } : {}),
    ...(closed ? { closed } : {}),
    ...(done ? { done } : {}),
    ...(hold ? { hold } : {}),
    // Its number on the path they're really on, which the progress line shows once they go.
    ...(resumeAt ? { resumeAt: { ...resumeAt, n: convo ? questionAt(sPath, resumeAt.screen).n : path.indexOf(resumeAt.step) + 1 } } : {}),
    ...(linkOffered ? { linkOffered } : {}),
    ...(later ? { later } : {}),
    ...(savedNote ? { savedNote } : {}),
    uploads,
    ...(checkView.frame || checkView.open ? { check: { frame: checkView.frame, open: !!checkView.open } } : {}),
    ...(booking ? { booking } : {}),
    ...(booked && done ? { booked } : {}),
    ...(leaving !== undefined && leaving !== active ? { leaving } : {}),
    ...(payKey ? { pay: { ...(pay ?? { state: "loading" as const, testMode: false }), due: drawn.due } } : {}),
    ...(coupon ? { coupon: { box: coupon.box, state: coupon.state, message: coupon.message } } : {}),
    ...(awake && (movedOn || (started && acted)) ? { reviewing: true } : {}),
    live: awake,
  };
  return (
    <FormMarkup
      v={view}
      formRef={formRef}
      formProps={{ onSubmit: (e) => { act(); onSubmit(e); }, onClick: (e) => { act(); onClick(e); }, onChange: (e) => { act(); onChange(e); }, onKeyDown: (e) => { if (!pressesButton(e)) act(); pressed(e.target); onKeyDown(e); }, onKeyUp: (e) => { if (e.key === "Tab") act(); }, onBlur, onDrop: (e) => { act(); onDrop(e); }, onDragOver, onFocus: () => { if (!quiet.current) begin(); }, onPointerDown: (e) => { pressing.current = true; pressed(e.target); begin(); } }}
    />
  );
}

/**
 * Moving between steps (§11.8): the next step slides in sideways over the one being left, which
 * slides out the other way, both in the steps' own cell. Only transforms and opacity move, which
 * never shift the layout; the cell is as tall as the taller of the two until the old one goes, a
 * moment after the visitor's own press. Clipped at the form's sides for those moments, so it never
 * runs over the page beside it. Not for anyone who asks for reduced motion (goTo doesn't ask then).
 */
function slideIn(form: HTMLFormElement, step: HTMLElement | null, dir: StepChange["direction"], done: () => void) {
  const old = form.querySelector<HTMLElement>("[data-sf=step][data-step-leaving]");
  const cell = form.querySelector<HTMLElement>("[data-sf=steps]");
  if (!step || typeof step.animate !== "function") { done(); return; }
  const d = dir === "forward" ? 1 : -1;
  const timing: KeyframeAnimationOptions = { duration: 280, easing: "cubic-bezier(.22,.8,.24,1)" };
  if (cell) cell.style.clipPath = "inset(-2em 0)";
  step.animate([{ transform: `translateX(${d * 1.5}em)`, opacity: 0 }, { transform: "none", opacity: 1 }], timing);
  const out = old?.animate([{ transform: "none", opacity: 1 }, { transform: `translateX(${-d * 1.5}em)`, opacity: 0 }], { ...timing, duration: 200, fill: "forwards" });
  let finished = false;
  // The old step's last frame is held until React has hidden it, then let go, so it shows normally when they come back to it.
  const end = () => { if (finished) return; finished = true; if (cell) cell.style.clipPath = ""; done(); setTimeout(() => out?.cancel(), 60); };
  if (out) out.finished.then(end, end); else end();
  setTimeout(end, 400);                                       // never left drawn, whatever the browser does with the animation
}

/** Enter or Space on a button: the click it makes is what counts, or the button could go before it does. */
const pressesButton = (e: KeyboardEvent) => (e.key === "Enter" || e.key === " ") && e.target instanceof HTMLButtonElement;

/** The step saved answers open on: the one named, or if it has nothing to show now, the last before it that does. */
function openAt(def: FormDefinition, ev: Evaluation, id: string): number {
  const at = def.steps.findIndex((s) => s.id === id);
  const p = stepPath(def, ev);
  return at < 0 || p.includes(at) ? at : p.filter((i) => i < at).at(-1) ?? p[0] ?? at;
}

/** "22 November at 3:14 pm", in the visitor's own time zone, in the form's language. */
function savedOn(iso: string | undefined, locale?: string): string {
  const d = new Date(iso ?? Date.now());
  try {
    return `${d.toLocaleDateString(locale || undefined, { day: "numeric", month: "long" })} at ${d.toLocaleTimeString(locale || undefined, { hour: "numeric", minute: "2-digit" })}`;
  } catch { return d.toLocaleString(); }
}

/** The visitor's time zone, from their browser. */
function visitorZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}

/** Today in a time zone, as YYYY-MM-DD. */
function dayIn(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * The answers that could send a booking to another calendar (§9.13), to notice one changing. What's typed isn't
 * among them, so typing a name asks for nothing: the server has the last word when it's sent.
 */
const TYPED = new Set<Field["type"]>(["text", "textarea", "email", "phone", "url", "booking", "file", "payment"]);
const routingOf = (a: Answers, fields: Map<string, Field>): string => JSON.stringify(Object.entries(a).filter(([k]) => { const f = fields.get(k); return f && !TYPED.has(f.type); }));

/** The day whose times show: the one they were on if it still has times, else the first free day, so it never looks empty. */
function openDay(b: BookingView | undefined, days: Record<string, string[]>, today: string, last: string): { month: string; day?: string } {
  const day = b?.day && days[b.day]?.length ? b.day : Object.keys(days).filter((d) => d >= today && d <= last && days[d]!.length).sort()[0];
  return { month: (day ?? today).slice(0, 7), ...(day ? { day } : {}) };
}

/** Months with something to show: from this month to the last day offered. */
const clampMonth = (m: string, b: BookingView) => (m < b.today.slice(0, 7) ? b.today.slice(0, 7) : m > b.last.slice(0, 7) ? b.last.slice(0, 7) : m);

/**
 * Token values, with the amount the payment will charge where a label shows it ("Pay {total}"):
 * the server's figure after it said the price changed, or Stripe's minimum when the total is below
 * it. A visitor is never charged an amount they weren't shown (§11.5).
 */
function chargedTokens(def: FormDefinition, ev: Evaluation, due: number): Record<string, string> {
  const t = tokenValues(def, ev);
  const a = paymentField(def)?.amount;
  if (!a || due <= 0 || !("from" in a)) return t;
  return { ...t, [a.deposit ? "deposit" : a.from]: formatMoney(due, currencyOf(def), def.locale) };
}
const tokensOf = (def: FormDefinition, ev: Evaluation, due: number, booking: string | undefined) => zonedTokens(def, chargedTokens(def, ev, due), booking);

/**
 * The booked time reads on the visitor's own clock (they picked it there). Where that isn't the
 * business's time zone, the thank-you names it: "Tuesday 8 December, 4:00 pm (Perth time)".
 */
function zonedTokens(def: FormDefinition, t: Record<string, string>, key: string | undefined): Record<string, string> {
  if (!key || !t[key]) return t;
  const zone = visitorZone();
  return !def.timezone || zone === def.timezone ? t : { ...t, [key]: `${t[key]} (${zoneLabel(zone)} time)` };
}

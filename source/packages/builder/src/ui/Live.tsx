/**
 * Integrations: what happens on our server when someone sends the form (schema §9). Who's emailed,
 * the email the visitor gets, connected apps, whether the form is taking submissions, and spam.
 * None of it is baked into the page, so changes work straight away with no Update page; each change
 * saves on its own, the same way as the draft (autosave.tsx).
 */
import { accountPath, appName, currencyOf, DEFAULT_SPAM, HIDDEN_DELETED_AFTER_DAYS, isBookingProvider, isCrmApp, isPlan, KEEPS_PROFILES, KeyRe, picksInAccount, PLANS, questionHeaders, questionsInLive, takesCodes, type FormDefinition, type Issue, type LiveConfig } from "@seaforms/core";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SignedOut, type Choice, type Connection, type GoogleOffer, type Live as Loaded, type SeaformsApi } from "../api.ts";
import { fields, type Frozen } from "../model.ts";
import { ConflictBanner, useAutosave } from "./autosave.tsx";
import { Button, Group, NumberInput, Segmented, Select, Setting, Text, TickList, Toggle } from "./controls.tsx";
import type { BuilderHost } from "./host.ts";
import { ListInput } from "./ListInput.tsx";
import { ChatRow, chatNote, isChatApp, leftOver, NO_ADDRESS, OwnerEmail, thankYou, ThankYou, type EmailNote, type Note } from "./live/alerts.tsx";
import { CrmRow } from "./live/crm.tsx";
import { CalendarRow, SheetRow } from "./live/google.tsx";
import { BookInto, couponProblem, CouponRow, PaidInto } from "./live/money.tsx";
import { NEWSLETTER_KINDS, NewsletterRow } from "./live/newsletter.tsx";
import { AskFirst, ConnectLink, DateTime, Fold, LiveForm, Uses, type Integration, type LiveFormValue, type PutUse, useLiveForm } from "./live/parts.tsx";
import { TableRow } from "./live/tables.tsx";
import { HookRow, hookIntegration } from "./live/webhook.tsx";
import { Gate, PlanTag, usePlan } from "./plan.tsx";
import { plain } from "./words.ts";
import { Zaps } from "./Zaps.tsx";

type LiveProps = { api: SeaformsApi; formId: string; formName: string; pickSheet?: BuilderHost["pickSheet"]; siteId: string; def: FormDefinition; /** What's published: live settings are checked against it, so a question only in the draft can't be used yet. */ frozen: Frozen; /** Saves what's waiting on the form itself first: the server's settings follow a question renamed there. */ saveForm?: () => Promise<unknown>; /** Adds a newsletter opt-in to the draft and saves it; answers its key. */ onAddOptIn: () => Promise<string>; /** The app's Connections page, where Stripe, Cal.com, webhooks, Discord and Teams are connected. */ connections?: string; /** The site's plan, for how long it keeps submissions anyway. */ plan?: string; onSignedOut: () => void };

/** A setting that uses a question or an answer the form no longer has: what that means, and taking it off where nothing below can. */
interface Stale { says: string; remove?: (l: LiveConfig) => LiveConfig }
const GONE = new Set(["live_reference", "unknown_reference", "unknown_option", "unknown_token", "operator", "value"]);
const NOT_THERE = "a question or answer that’s changed or isn’t in the form any more";
function staleSetting(i: Issue, live: LiveConfig): Stale | null {
  if (!GONE.has(i.code)) return null;
  const [, list, at, rest = ""] = /^(notifications|confirmations|integrations)\[(\d+)\]\.(.+)$/.exec(i.path) ?? [];
  const n = Number(at);
  if (list === "notifications") {
    if (rest.startsWith("when")) return { says: `An alert’s rule uses ${NOT_THERE}. Change it under Only send when.` };
    if (rest === "channel.replyToField") return { says: "An email alert’s replies went to an email question that isn’t in the form any more. Choose where they go." };
    const k = /^include\[(\d+)\]/.exec(rest);
    if (k) return { says: "An alert includes a question that isn’t in the form any more, so it’s left out.", remove: (l) => ({ ...l, notifications: l.notifications!.map((x, m) => (m === n && Array.isArray(x.include) ? { ...x, include: x.include.filter((_, j) => j !== Number(k[1])) } : x)) }) };
    if (rest === "title") return { says: "An alert’s subject or heading shows an answer that isn’t in the form any more, so it’s left out.", remove: (l) => ({ ...l, notifications: l.notifications!.map((x, m) => { if (m !== n) return x; const { title: _, ...kept } = x; return kept; }) }) };
  }
  if (list === "confirmations") {
    if (rest === "toField") return { says: "The thank-you email went to an email question that isn’t in the form any more, so nobody gets it." };
    if (rest === "subject" || rest === "body") return { says: `The thank-you email’s ${rest === "body" ? "message" : "subject"} shows an answer that isn’t in the form any more, so it’s left out.` };
    if (rest.startsWith("when")) return { says: `The thank-you email’s rule uses ${NOT_THERE}. Change it under Only send when.` };
  }
  if (list === "integrations") {
    const app = appName(live.integrations?.[n]?.provider ?? "");
    const k = /^mapping\[(\d+)\]/.exec(rest);
    if (k) return { says: `${app} is sent an answer that isn’t in the form any more, so it gets nothing for it.`, remove: (l) => ({ ...l, integrations: l.integrations!.map((x, m) => (m === n ? { ...x, mapping: x.mapping.filter((_, j) => j !== Number(k[1])) } : x)) }) };
    // The opt-in's own words (core's opt-in.ts) already say what to do.
    if (rest.startsWith("when") && i.code !== "live_reference") return { says: `What’s sent to ${app} depends on ${NOT_THERE}. ${KEEPS_PROFILES.has(live.integrations?.[n]?.provider ?? "") ? "Choose who’s marked subscribed" : "Change its rule"} under ${app}.` };
  }
  if (i.path === "partials.requireConsent") return { says: "Answers left part way are kept only with a consent question that isn’t in the form any more, so none are kept.", remove: (l) => { const { requireConsent: _, ...kept } = l.partials!; return { ...l, partials: { ...kept, enabled: false } }; } };
  const route = /^booking\.routes\[(\d+)\]/.exec(i.path);
  if (route) return { says: `A rule for which event is booked uses ${NOT_THERE}.`, remove: (l) => { const { routes, ...kept } = l.booking!; const left = routes!.filter((_, j) => j !== Number(route[1])); return { ...l, booking: left.length ? { ...kept, routes: left } : kept }; } };
  return null;
}

export function Live(props: LiveProps) {
  const { api, formId, onSignedOut, saveForm } = props;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    (saveForm?.() ?? Promise.resolve()).then(() => api.live(formId)).then(setLoaded, (e: unknown) => { if (e instanceof SignedOut) onSignedOut(); else setError(e instanceof Error ? e.message : String(e)); });
  }, [api, formId, onSignedOut]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  if (error) return <div className="sfb-page"><p className="sfb-error">{error}</p><div><Button onClick={load}>Try again</Button></div></div>;
  if (!loaded) return <div className="sfb-page"><p className="sfb-muted">Loading…</p></div>;
  // Use theirs opens their copy afresh, with the server's warnings about it and nothing left of this one.
  return <LiveSettings key={loaded.etag} {...props} loaded={loaded} onTheirs={load} onReplaced={setLoaded} />;
}

function LiveSettings({ api, formId, formName, siteId, def, frozen, onAddOptIn, connections: connectAt, pickSheet, plan, onSignedOut, loaded, onTheirs, onReplaced }: Omit<LiveProps, "saveForm"> & { loaded: Loaded; onTheirs: () => void; /** What the server saved in its place (a CRM's choices checked in the account now): opened afresh. */ onReplaced: (l: Loaded) => void }) {
  const [live, setLive] = useState<LiveConfig>(loaded.live);
  // What's there now, ahead of React's state, so changes in a row build on each other.
  const now = useRef(live);
  const [issues, setIssues] = useState<Issue[]>(loaded.issues);
  /** What was in the settings when they opened: those are saved already, whatever the page has. */
  const settled = useMemo(() => questionsInLive(loaded.live), [loaded]);
  const [autoBooking, setAutoBooking] = useState(loaded.autoBooking);
  const autosave = useAutosave({
    first: loaded, current: () => now.current, body: (l: LiveConfig) => l, onSignedOut,
    send: (l: LiveConfig, etag: string) => api.saveLive(formId, l, etag),
    onSaved: (r) => { setIssues(r.issues); setAutoBooking(r.autoBooking); },
  });
  const save = autosave.state;
  const [conns, setConns] = useState<Connection[]>([]);
  const [googleOffer, setGoogleOffer] = useState<GoogleOffer | null>(null);
  const [siteName, setSiteName] = useState("");
  // A calendar (Cal.com or Calendly) picked but not saved yet: booking needs an event type too.
  const [calPick, setCalPick] = useState<string | null>(null);
  const [eventTypes, setEventTypes] = useState<Choice[] | null | "error">(null);
  // With none chosen, the server books in the site's only calendar when it has one event type: shown as chosen.
  const shownBooking = live.booking ?? autoBooking;
  const calId = calPick ?? shownBooking?.connectionId ?? null;
  useEffect(() => {
    if (!calId) return;
    let current = true;
    setEventTypes(null);
    api.choices(calId, "event-types").then((t) => { if (current) setEventTypes(t); }, () => { if (current) setEventTypes("error"); });
    return () => { current = false; };
  }, [api, calId]);
  // Connecting happens on the app's Connections page, often in another tab: coming back here shows it.
  useEffect(() => {
    const fetchConns = () => api.connections(siteId).then((r) => { setConns(r.data); setGoogleOffer(r.google ?? null); }, () => undefined);
    void fetchConns();
    window.addEventListener("focus", fetchConns);
    return () => window.removeEventListener("focus", fetchConns);
  }, [api, siteId]);
  useEffect(() => {
    api.sites().then((list) => setSiteName(list.find((s) => s.id === siteId)?.name ?? ""), () => undefined);
  }, [api, siteId]);

  /** A question these settings use that isn't on the page yet, by its name: the server checks them against the page. */
  const tooNew = (l: LiveConfig): string | undefined => {
    if (!frozen.keys.size) return undefined;
    const key = [...questionsInLive(l)].find((k) => !frozen.keys.has(k) && !settled.has(k));
    const f = key ? [...fields(def)].find((x) => x.key === key) : undefined;
    return f && `Update the page first: “${plain(f.label || f.key)}” is new, so it can’t be used here until it’s on the page.`;
  };
  // The page was updated with the new question on it: what waited for that saves now.
  const waits = useRef(false);
  useEffect(() => { if (waits.current && !tooNew(now.current)) { waits.current = false; autosave.changed(); } }, [frozen]);  // eslint-disable-line react-hooks/exhaustive-deps
  /** Something just added that isn't finished, which the server would refuse: whatever else changes, saving waits for it. */
  const unfinished = (l: LiveConfig): string | undefined => {
    if (l.notifications?.some((n) => n.channel.type === "email" && !n.channel.to.length)) return NO_ADDRESS;
    const codes = couponProblem(l.coupons ?? []);
    return codes === true ? undefined : codes;
  };
  /**
   * Change it now on screen; save a moment later, once typing stops. A change that isn't right yet
   * (half an address, a question that isn't on the page) holds saving until one that is: `ready` says why.
   */
  const change = (fn: (l: LiveConfig) => LiveConfig, ready?: string) => {
    now.current = fn(now.current);
    setLive(now.current);
    const half = ready ?? unfinished(now.current), early = tooNew(now.current);
    waits.current = !!early && !half;
    autosave.changed(half ?? early);
  };
  /** Changes one part of the settings, or takes it out. */
  const setPart = <K extends keyof LiveConfig>(k: K, next: LiveConfig[K] | undefined, ready?: string) => change((l) => {
    const { [k]: _, ...rest } = l;
    return (next === undefined ? rest : { ...rest, [k]: next }) as LiveConfig;
  }, ready);

  const emailFields = [...fields(def)].filter((f) => f.type === "email");
  const status = live.status ?? { state: "open" as const };
  // Set to open later.
  const waiting = status.state === "open" && !!status.opensAt && Date.parse(status.opensAt) > Date.now();
  const spam = live.spam ?? { ...DEFAULT_SPAM, blockedDomains: [] };
  const owners = (live.notifications ?? []).filter((n): n is EmailNote => n.channel.type === "email");
  /** Page addresses kept for a thank-you that isn't in the form any more. */
  const lostPages = Object.entries(live.redirects ?? {}).filter(([id]) => id !== "*" && !def.endings.some((e) => e.id === id));
  const said = save.kind === "saved" ? (save.at === loaded.updatedAt ? "" : "Saved. It works straight away.")
    : save.kind === "saving" || save.kind === "pending" ? "Saving…"
    : save.kind === "offline" ? "Offline: saving when you're back"
    : save.kind === "conflict" ? "Someone else changed these meanwhile."
    : save.message;

  /** Replaces one of a list (its alerts, its thank-yous, its apps) in its place, by id; adds one for null; `next` null takes it off. */
  const putIn = (k: "notifications" | "confirmations" | "integrations") => (was: string | null, next: { id: string } | null, ready?: string) => change((l) => {
    const list = (l[k] ?? []) as { id: string }[];
    const { [k]: _, ...rest } = l;
    const fresh = (id: string) => (list.some((x) => x.id === id) ? `${id}_${Date.now().toString(36)}` : id);
    const out = !next ? list.filter((x) => x.id !== was)
      // Its id is kept however it was made again, so deliveries already on their way still find it.
      : was === null ? [...list, { ...next, id: fresh(next.id) }] : list.map((x) => (x.id === was ? { ...next, id: was } : x));
    return (out.length || k !== "confirmations" ? { ...rest, [k]: out } : rest) as LiveConfig;
  }, ready);
  const putNote = putIn("notifications"), putThanks = putIn("confirmations"), putApp = putIn("integrations");
  const offAll = (k: "notifications" | "integrations", uses: { id: string }[]) => () => change((l) => ({ ...l, [k]: ((l[k] ?? []) as { id: string }[]).filter((x) => !uses.some((u) => u.id === x.id)) }) as LiveConfig);
  const setSpam = (patch: Partial<typeof spam>, ready?: string) => setPart("spam", { ...spam, ...patch }, ready);
  const setStatus = (patch: Partial<typeof status>) => {
    const next = { ...status, ...patch };
    for (const key of ["opensAt", "closesAt", "maxSubmissions", "message"] as const) if (next[key] === undefined) delete next[key];
    setPart("status", next);
  };
  const setCoupons = (list: NonNullable<LiveConfig["coupons"]>) => setPart("coupons", list.length ? list : undefined);

  const hooks = conns.filter((c) => c.provider === "webhook" || isChatApp(c.provider));
  const letters = conns.filter((c) => c.provider in NEWSLETTER_KINDS && c.status !== "revoked");
  // Only once this server has a Google client: without it, Sheets and Calendar aren't anywhere.
  // Each Google account is one connection, with a row for Sheets and one for Calendar.
  const googles = googleOffer ? conns.filter((c) => c.provider === "google" && c.status !== "revoked") : [];
  const usesOf = (c: Connection, provider: string) => (live.integrations ?? []).filter((x) => x.connectionId === c.id && x.provider === provider);
  const alertsTo = (c: Connection) => (live.notifications ?? []).filter((n) => "connectionId" in n.channel && n.channel.connectionId === c.id);
  const tables = conns.filter((c) => (c.provider === "notion" || c.provider === "airtable") && c.status !== "revoked");
  const crms = conns.filter((c) => isCrmApp(c.provider) && c.status !== "revoked");
  // The server's warning that what a CRM or Klaviyo picks in its account (core's account-choices.ts) was chosen in another: shown on its row, with a way to choose them in this one.
  const pickedElsewhere = new Set((live.integrations ?? []).flatMap((g, i) => (picksInAccount(g.provider) && issues.some((x) => x.path === accountPath(i)) ? [accountPath(i)] : [])));
  const elsewhere = (g: Integration | undefined) => !!g && pickedElsewhere.has(accountPath((live.integrations ?? []).indexOf(g)));
  // Use these: what's waiting is saved first, then the server checks the choices in the account now and saves them as chosen there.
  const useAccountPicks = async (integrationId: string) => {
    if (!(await autosave.flush())) throw new Error("Your other changes aren’t saved yet. Try again once they are.");
    onReplaced(await api.useAccountPicks(formId, integrationId, autosave.etag()));
  };
  const stripes = conns.filter((c) => c.provider === "stripe" && c.status === "active");
  const cals = conns.filter((c) => isBookingProvider(c.provider) && c.status === "active");
  const takesPayment = [...fields(def)].some((f) => f.type === "payment");
  const takesBooking = [...fields(def)].some((f) => f.type === "booking");
  // Nothing chosen and nothing the server can use by itself: say what to do (booking.ts bookingSetup).
  const bookingIssue = issues.find((i) => i.path === "booking" && i.severity === "error");
  const connectHref = connectAt ? `${connectAt}?site=${encodeURIComponent(siteId)}` : null;
  const form: LiveFormValue = { api, formId, formName, def, frozen, ...(connectHref ? { connectHref } : {}) };
  const thanks = live.confirmations ?? [];
  /** Every use of one app's connection, each with its own settings. */
  const each = (c: Connection, provider: string, another: string, row: (g: Integration | undefined, use: Parameters<Parameters<typeof Uses<Integration>>[0]["children"]>[1], onChange: PutUse) => ReactNode, make?: () => Integration) => {
    const uses = usesOf(c, provider);
    return <Uses key={`${c.id}-${provider}`} uses={uses} another={another} {...(make ? { make } : {})} put={putApp} offAll={offAll("integrations", uses)}>{row}</Uses>;
  };

  return (
    <LiveForm.Provider value={form}>
    <div className="sfb-page">
      <div className="sfb-page-head"><h2>Integrations</h2><span className={save.kind === "error" || save.kind === "invalid" || save.kind === "conflict" ? "sfb-error" : "sfb-muted"} role="status">{said}</span></div>
      {save.kind === "conflict" && <ConflictBanner onResolve={(keep) => (keep === "theirs" ? onTheirs() : autosave.resolve(keep))}>{save.by ?? "Someone"} changed these settings while you were changing them.</ConflictBanner>}
      {issues.filter((i) => i.severity !== "error" && !(googleOffer && (i.path?.endsWith("options.spreadsheetId") || i.path?.endsWith("options.calendarId"))) && !pickedElsewhere.has(i.path) && !lostPages.some(([id]) => i.path === `redirects.${id}`)).map((i, n) => {
        const stale = staleSetting(i, live);
        return <p key={n} className="sfb-note">{stale?.says ?? plain(i.message)}{stale?.remove && <>{" "}<button type="button" className="sfb-link" onClick={() => { setIssues((was) => was.filter((x) => x !== i)); change(stale.remove!); }}>Remove it</button></>}</p>;
      })}

      <Group title="Email you" description="Who’s told when someone sends this form.">
        {owners.length === 0 && <p className="sfb-group-note">Nobody is emailed yet. Submissions still show in Submissions.</p>}
        {owners.map((n) => <OwnerEmail key={n.id} n={n} onChange={(next, ready) => putNote(n.id, next, ready)} onRemove={() => putNote(n.id, null)} />)}
        <div className="sfb-group-foot"><button type="button" className="sfb-link" onClick={() => putNote(null, { id: `email_${Date.now().toString(36)}`, channel: { type: "email", to: [], ...(emailFields[0] ? { replyToField: emailFields[0].key } : {}) }, include: "all" } as Note, NO_ADDRESS)}>+ Email someone</button></div>
      </Group>

      <Group title="Email them" description="A thank-you to the person who filled it in.">
        {emailFields.length === 0 && <p className="sfb-group-note">{thanks.length ? "The email question this went to isn’t in the form any more, so nobody gets it. Add an email question, or switch it off." : "Add an email question to send people a copy or a thank-you."}</p>}
        {(emailFields.length > 0 || thanks.length > 0) && (
          <Uses uses={thanks} {...(emailFields.length ? { another: "Another thank-you email", make: () => thankYou(def, "visitor") } : {})} put={putThanks} offAll={() => setPart("confirmations", undefined)}>
            {(c, use, onChange) => <ThankYou c={c} use={use} businessName={siteName} ownerAddress={owners[0]?.channel.to[0]} onChange={onChange} />}
          </Uses>
        )}
      </Group>

      <Group title="Apps" description="Send each submission on to your other tools." {...(hooks.length + letters.length + googles.length + tables.length + crms.length && connectAt ? { aside: <ConnectLink href={connectHref!}>Connect another</ConnectLink> } : {})}>
        {hooks.length + letters.length + googles.length + tables.length + crms.length === 0 && <p className="sfb-group-note">Connect {googleOffer ? "Google Sheets, Google Calendar, " : ""}HubSpot, Pipedrive, Notion, Airtable, Mailchimp, Kit, Klaviyo, Slack, Discord, Teams, Zapier or a webhook (for your own tools, Make or n8n) {connectAt ? <ConnectLink href={connectHref!}>in Connections</ConnectLink> : "under Settings, Connections in your Seaforms account"}. Then switch it on here.</p>}
        {googles.map((c) => each(c, "google-sheets", "Another sheet here", (g, use, onChange) => (
          <SheetRow c={c} g={g} use={use} offer={googleOffer!} {...(pickSheet ? { pickSheet } : {})}
            {...(connectAt ? { appForm: `${connectAt.replace(/\/settings\/connections$/, "")}/forms/${formId}/edit?tab=integrations` } : {})} onChange={onChange} />
        )))}
        {googles.map((c) => each(c, "google-calendar", "Another calendar event here", (g, use, onChange) => <CalendarRow c={c} g={g} use={use} inApp={!!pickSheet} onChange={onChange} />))}
        {crms.map((c) => each(c, c.provider, `Add people to ${appName(c.provider)} another way`, (g, use, onChange) => <CrmRow c={c} g={g} use={use} elsewhere={elsewhere(g)} onUseAccount={useAccountPicks} onChange={onChange} />))}
        {tables.map((c) => each(c, c.provider, c.provider === "notion" ? "Another database here" : "Another table here", (g, use, onChange) => <TableRow c={c} g={g} use={use} onChange={onChange} />))}
        {letters.map((c) => each(c, c.provider, `Another ${c.provider === "kit" ? "form" : c.provider === "klaviyo" ? "list" : "audience"} here`, (g, use, onChange) => <NewsletterRow c={c} g={g} use={use} onAddOptIn={onAddOptIn} elsewhere={elsewhere(g)} onUseAccount={useAccountPicks} onChange={onChange} />))}
        {hooks.map((c) => {
          if (c.provider === "webhook") return each(c, "webhook", "Another one here", (g, use, onChange) => <HookRow c={c} g={g} use={use} onChange={onChange} />, () => hookIntegration(c));
          const uses = alertsTo(c);
          return (
            <Uses key={c.id} uses={uses} another="Another alert here" make={() => chatNote(c, `${c.provider}_${c.id.slice(-8).toLowerCase()}`)} put={putNote} offAll={offAll("notifications", uses)}>
              {(n, use, onChange) => <ChatRow c={c} n={n} use={use} onChange={onChange} />}
            </Uses>
          );
        })}
        <Zaps api={api} formId={formId} onSignedOut={onSignedOut} />
      </Group>

      {(takesPayment || live.payments) && (
        <Group title="Payments" description="The Stripe account this form’s payments go into. Stripe’s own card fields take the card; Seaforms adds no fee.">
          {stripes.length === 0 && <p className="sfb-group-note">Connect your Stripe account {connectAt ? <ConnectLink href={connectHref!}>in Connections</ConnectLink> : "under Settings, Connections in your Seaforms account"}, then choose it here. Until then the form shows its pay step but can’t take a payment.</p>}
          {(stripes.length > 0 || live.payments) && <PaidInto stripes={stripes} payments={live.payments} onChange={(next) => setPart("payments", next)} />}
        </Group>
      )}

      {(takesCodes(def) || live.coupons?.length) ? (
        <Group title="Discount codes" description="Codes people can type in the form. They work as soon as they’re saved, and never show in the page.">
          {!takesCodes(def) && <p className="sfb-group-note">This form has no box for a code yet. Add a Discount code to the form (Add, under Content) to use these.</p>}
          {(live.coupons ?? []).length === 0 && <p className="sfb-group-note">No codes yet. Until you add one, any code someone tries is turned down.</p>}
          {(live.coupons ?? []).map((c, i) => (
            <CouponRow key={i} c={c} currency={currencyOf(def)} locale={def.locale}
              onChange={(next) => setCoupons((live.coupons ?? []).map((x, n) => (n === i ? next : x)))}
              onRemove={() => setCoupons((live.coupons ?? []).filter((_, n) => n !== i))} />
          ))}
          <div className="sfb-group-foot"><button type="button" className="sfb-link" onClick={() => setCoupons([...(live.coupons ?? []), { code: "", kind: "percent", value: 10 }])}>+ Add a code</button></div>
        </Group>
      ) : null}

      {(takesBooking || live.booking) && (
        <Group title="Booking" description="Where the free times come from. A time is booked when the form is sent." aside={<PlanTag c="booking" />}>
          {cals.length === 0 && <p className="sfb-group-note">Connect Cal.com or Calendly {connectAt ? <ConnectLink href={connectHref!}>in Connections</ConnectLink> : "under Settings, Connections in your Seaforms account"}, then choose the event type here. Until then visitors see no times.</p>}
          {(cals.length > 0 || live.booking) && (
              <Gate c="booking">
                <BookInto cals={cals} live={live.booking} auto={autoBooking} pick={calPick} setPick={setCalPick} types={eventTypes} missing={!!bookingIssue} onChange={(next) => setPart("booking", next)} />
              </Gate>
          )}
        </Group>
      )}

      <Group title="After sending" description="Send people to a page of your own instead of the thank-you. It shows for a moment first, and it’s the same without JavaScript.">
        {[{ id: "*", title: "Every thank-you" }, ...def.endings.map((e, i) => ({ id: e.id, title: def.endings.length > 1 ? `${plainTitle(e.title) || "Thank-you"}${i < def.endings.length - 1 ? " (for some answers)" : ""}` : "The thank-you" }))].map((e) => (
          <RedirectRow key={e.id} title={e.title} r={live.redirects?.[e.id]}
            empty={e.id === "*" ? "One page for them all, unless a thank-you has its own below." : live.redirects?.["*"] ? "Empty: they go to the page for every thank-you, above." : "Empty: they see the thank-you."}
            onChange={(next, text) => {
              const { [e.id]: _, ...others } = live.redirects ?? {};
              const all = next ? { ...others, [e.id]: next } : others;
              setPart("redirects", Object.keys(all).length ? all : undefined, !text || PAGE.test(text) ? undefined : "A page address starts with https://, like https://yoursite.com/thank-you.");
            }} />
        ))}
        {lostPages.map(([id, r]) => (
          <Setting key={id} title="A thank-you you’ve deleted" description={`It sent people to ${r.url}. It’s no longer used once the page is updated.`}>
            <button type="button" className="sfb-link sfb-link-danger" onClick={() => {
              const { [id]: _, ...others } = live.redirects ?? {};
              setPart("redirects", Object.keys(others).length ? others : undefined);
            }}>Remove this address</button>
          </Setting>
        ))}
      </Group>

      <Group title="Taking submissions">
        <Setting title="This form is" description={waiting ? "Not open yet: visitors see the message below until it opens." : { open: "Taking submissions.", paused: "Paused for now: visitors see the message below.", closed: "Closed: visitors see the message below." }[status.state as "open" | "paused" | "closed"] ?? ""}>
          <Segmented label="Taking submissions" value={status.state} onChange={(state) => setStatus({ state })}
            options={[{ value: "open", label: "Open" }, { value: "paused", label: "Paused" }, { value: "closed", label: "Closed" }]} />
        </Setting>
        <Setting title="Open from" description={waiting ? "It isn’t taking submissions until then. Empty it to open now." : "A date and time it starts, in your time zone."}>
          <DateTime label="Open from" value={status.opensAt} onChange={(opensAt) => setStatus({ opensAt })} />
        </Setting>
        <Setting title="Close on" description="A date and time it stops, in your time zone.">
          <DateTime label="Close on" value={status.closesAt} onChange={(closesAt) => setStatus({ closesAt })} />
        </Setting>
        <Setting title="Stop after" description="It closes once this many have come in.">
          <NumberInput value={status.maxSubmissions} min={1} placeholder="No limit" onChange={(n) => setStatus({ maxSubmissions: n && n >= 1 ? Math.round(n) : undefined })} />
        </Setting>
        {status.state !== "open" || status.opensAt || status.closesAt || status.maxSubmissions || status.message ? (
          <Setting title="Closed message" description="What visitors see instead of the form."><Text value={status.message ?? ""} placeholder="This form isn’t taking submissions right now." onChange={(v) => setStatus({ message: v.trim() ? v : undefined })} /></Setting>
        ) : null}
      </Group>

      <Keeping days={live.retention?.days} plan={plan} onChange={(days) => setPart("retention", days ? { days } : undefined)} />

      <LeftPartWay value={live.partials} onChange={(next, ready) => setPart("partials", next, ready)} />

      <Group title="Spam" description="Kept out before it reaches you.">
        <Setting title="Hidden trap" description="Catches most bots, invisibly."><Toggle label="Hidden trap" on={spam.honeypot} onChange={(honeypot) => setSpam({ honeypot })} /></Setting>
        <Setting title="Bot check" description="Cloudflare Turnstile, or an in-page check on Webflow. Usually nobody sees it."><Toggle label="Bot check" on={spam.turnstile} onChange={(turnstile) => setSpam({ turnstile })} /></Setting>
        <Setting title="Throwaway emails" description="Turn away addresses from throwaway email services."><Toggle label="Block throwaway email addresses" on={spam.blockDisposable} onChange={(blockDisposable) => setSpam({ blockDisposable })} /></Setting>
        <Setting title="Blocked domains" description={spam.blockedDomains.length ? "Addresses at these are turned away, with a message on the email question." : "Turn away addresses at domains you name, like a competitor’s. Press Enter after each."}>
          <ListInput label="Blocked domains" values={spam.blockedDomains} placeholder="competitor.com" clean={cleanDomain}
            problem={(d) => (DOMAIN.test(d) ? undefined : `“${d}” isn’t a domain. Write it like example.com.`)}
            onChange={(blockedDomains) => setSpam({ blockedDomains })} />
        </Setting>
        <Setting title="Repeat sends" description={{ normal: "5 a minute from one place, then it asks them to wait.", event: "30 a minute from one place, like an event’s wifi.", off: "No limit." }[spam.rateLimit as "normal" | "event" | "off"] ?? ""}>
          <Segmented label="Repeat sends from one place" value={spam.rateLimit} onChange={(rateLimit) => setSpam({ rateLimit })}
            options={[{ value: "normal", label: "Limit" }, { value: "event", label: "Event" }, { value: "off", label: "Off" }]} />
        </Setting>
        <Fold title="Sent too fast" set={spam.minFillSeconds !== DEFAULT_SPAM.minFillSeconds}>
          <Setting title="Seconds" description="Anything sent quicker than this after the form opens goes to Spam. 0 turns it off.">
            <NumberInput ariaLabel="Sent too fast: seconds" min={0} step={1} placeholder={String(DEFAULT_SPAM.minFillSeconds)} value={spam.minFillSeconds === DEFAULT_SPAM.minFillSeconds ? undefined : spam.minFillSeconds}
              onChange={(n) => (n !== undefined && n < 0 ? setSpam({}, "Seconds can’t be less than 0.") : setSpam({ minFillSeconds: n ?? DEFAULT_SPAM.minFillSeconds }))} />
          </Setting>
        </Fold>
      </Group>
    </div>
    </LiveForm.Provider>
  );
}

/** A domain as it's kept, from what's typed: lower case, an address or a link reduced to its domain. */
const cleanDomain = (raw: string) => raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^.*@/, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

type Redirect = NonNullable<LiveConfig["redirects"]>[string];
const PAGE = /^https:\/\/[^\s/]+\.[^\s]+$/;
/** A thank-you's title without its answer tokens, to name it in a list. */
const plainTitle = (t: string) => t.replace(/\{[^}]*\}/g, "").replace(/\s*,\s*([.!?])/g, "$1").replace(/\s+/g, " ").replace(/[\s,]+$/, "").trim();

function RedirectRow({ title, r, empty, onChange }: { title: string; r: Redirect | undefined; /** What happens with no page of its own. */ empty: string; onChange: (next: Redirect | undefined, text?: string) => void }) {
  const { def } = useLiveForm();
  const headers = new Map(questionHeaders(def).map((q) => [q.key, plain(q.header)]));
  const picked = r?.appendAnswers ?? [];
  const every = [...fields(def)].filter((f) => !["payment", "file", "booking"].includes(f.type)).flatMap((f) => {
    const name = headers.get(f.key) ?? `${plain(f.dataLabel || f.label || f.key)}${f.type === "hidden" ? " (hidden)" : ""}`, typed = `${f.key}__other`;
    // "Something else" sends that word; what they typed for it is an answer of its own (not on a name too long to take __other).
    return [{ id: f.key, label: name }, ...(f.type === "choice" && ((f.other && KeyRe.test(typed)) || picked.includes(typed)) ? [{ id: typed, label: `${name}: what they typed` }] : [])];
  });
  const answers = [...every, ...leftOver(def, every, picked)];
  return (
    <div className="sfb-owner" role="group" aria-label={title}>
      <Setting title={title} description={r ? "They go to this page after sending." : empty}>
        <Text ariaLabel={`${title}: page address`} value={r?.url ?? ""} placeholder="https://yoursite.com/thank-you" onChange={(v) => {
          const url = v.trim();
          if (!url) return onChange(undefined, "");
          onChange(PAGE.test(url) ? { url, ...(r?.appendAnswers?.length ? { appendAnswers: r.appendAnswers } : {}) } : r, url);
        }} />
      </Setting>
      {r && answers.length > 0 && (
        <Setting title="Add to the link" description="Answers the page can read, like their name to greet them. Links can end up in analytics, so add only what it needs." wide>
          <TickList label={`${title}: answers added to the link`} items={answers} value={picked} onChange={(keys) => onChange({ url: r.url, ...(keys.length ? { appendAnswers: keys } : {}) })} />
        </Setting>
      )}
    </div>
  );
}

type Partials = NonNullable<LiveConfig["partials"]>;
const KEEP_PARTIALS = 30, NO_TICK = "__none";

/**
 * Answers left part way (schema §9.9): kept on plans that have them unless it's switched off, as the
 * server does. With nothing changed, nothing's stored.
 */
function LeftPartWay({ value, onChange }: { value: Partials | undefined; onChange: (next: Partials | undefined, ready?: string) => void }) {
  const { def } = useLiveForm();
  const plan = usePlan();
  const has = plan.has("partials");
  const p = value ?? { enabled: true, retentionDays: KEEP_PARTIALS };
  // Still on from a plan that had it: shown on, so it can be switched off (the server refuses other changes until it is).
  const on = p.enabled && (has || !!value);
  const consents = [...fields(def)].filter((f) => f.type === "consent");
  const set = (patch: Partial<Partials>) => {
    const next = { ...p, ...patch };
    if (!next.requireConsent) delete next.requireConsent;
    onChange(next.enabled && !next.requireConsent && next.retentionDays === KEEP_PARTIALS ? undefined : next);
  };
  const keep = <Toggle label="Keep answers left part way" on={on} onChange={(enabled) => set({ enabled })} />;
  const gone = p.requireConsent && !consents.some((f) => f.key === p.requireConsent) ? p.requireConsent : undefined;
  return (
    <Group title="Answers left part way" description="For when someone starts the form and leaves before sending it.">
      <Setting title="Keep their answers" description={on && !has ? "On, but your plan doesn’t have it, so nothing is kept. Switch it off to save other changes here." : on ? "Under Submissions, Left part way." : "How far people got is still counted."} tag={<PlanTag c="partials" />}>
        {on && !has ? keep : <Gate c="partials">{keep}</Gate>}
      </Setting>
      {!(on && has) && def.presentation.saveResume && <p className="sfb-group-note">Save and finish later is on in Settings, but its link isn’t offered while this is off{has ? "" : " or not on your plan"}.</p>}
      {on && (consents.length > 0 || gone) && (
        <Setting title="Only after they tick" description={p.requireConsent ? "Nothing is kept before they tick it, and unticking it deletes what was." : "Answers are kept as they go."}>
          <Select label="Only after they tick" value={p.requireConsent ?? NO_TICK} options={[{ value: NO_TICK, label: "Not needed" }, ...consents.map((f) => ({ value: f.key, label: plain(f.label || f.key) })), ...(gone ? [{ value: gone, label: "A question that’s gone", disabled: true }] : [])]} onChange={(k) => set({ requireConsent: k === NO_TICK ? undefined : k })} />
        </Setting>
      )}
      {on && (
        <Setting title="Keep for" description="Days since they last changed an answer. Then they’re deleted for good.">
          <NumberInput ariaLabel="Days to keep answers left part way" min={1} max={365} step={1} placeholder={String(KEEP_PARTIALS)} value={p.retentionDays === KEEP_PARTIALS ? undefined : p.retentionDays}
            onChange={(n) => (n === undefined || (Number.isInteger(n) && n >= 1 && n <= 365) ? set({ retentionDays: n ?? KEEP_PARTIALS }) : onChange(value, "Keep answers left part way for 1 to 365 days."))} />
        </Setting>
      )}
    </Group>
  );
}

const KEEP = [7, 30, 90, 180, 365, 730];
const forDays = (d: number) => (d % 365 === 0 ? (d === 365 ? "1 year" : `${d / 365} years`) : d === 180 ? "6 months" : d === 7 ? "1 week" : `${d} days`);

/**
 * How long this form's submissions are kept (schema §12.8). A shorter time deletes older ones for
 * good at the next nightly run, files and all, so it's asked once more before it's saved.
 */
function Keeping({ days, plan, onChange }: { days: number | undefined; plan?: string; onChange: (days: number | undefined) => void }) {
  const [asking, setAsking] = useState<number | null>(null);
  const plans = plan && isPlan(plan) ? PLANS[plan] : null;
  const history = plans?.historyDays ?? null;
  // On a plan with a history limit, older ones are hidden at that and deleted at 90 days anyway.
  const options = KEEP.filter((d) => history === null || d < HIDDEN_DELETED_AFTER_DAYS);
  const keepSays = history === null ? "As long as the form exists." : `Your plan shows the last ${history} days and deletes them at ${HIDDEN_DELETED_AFTER_DAYS}.`;
  const pick = (v: string) => {
    const next = v === "keep" ? undefined : Number(v);
    if (next !== undefined && (days === undefined || next < days)) return setAsking(next);
    setAsking(null);
    onChange(next);
  };
  return (
    <Group title="Keeping submissions">
      <Setting title="Keep them for" description={days ? `Submissions older than ${forDays(days)} are deleted for good, with their files.` : keepSays}>
        <Select label="Keep submissions for" value={asking !== null ? String(asking) : days ? String(days) : "keep"}
          options={[{ value: "keep", label: history === null ? "As long as the form exists" : "What my plan keeps" }, ...[...new Set([...options, ...(days ? [days] : [])])].sort((a, b) => a - b).map((d) => ({ value: String(d), label: forDays(d) }))]}
          onChange={pick} />
      </Setting>
      {asking !== null && (
        <AskFirst label={`Delete submissions older than ${forDays(asking)}?`} yes="Delete older ones" onYes={() => { onChange(asking); setAsking(null); }} onNo={() => setAsking(null)}>
          Submissions older than {forDays(asking)} will be deleted for good tonight, with their files, including ones you have now. Export any you want to keep first.
        </AskFirst>
      )}
    </Group>
  );
}

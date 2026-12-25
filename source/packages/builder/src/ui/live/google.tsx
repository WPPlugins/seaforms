/** Google Sheets and Google Calendar in Integrations: a row for each submission, and an event. */
import { appName, CALENDAR_MINUTES, calendarDateQuestions, calendarTimeQuestions, calendarWhen } from "@seaforms/core";
import { useEffect, useState } from "react";
import type { Choice, Connection, GoogleOffer, SheetRef } from "../../api.ts";
import { fields } from "../../model.ts";
import { Button, NumberInput, Select, Setting, Toggle } from "../controls.tsx";
import type { BuilderHost } from "../host.ts";
import { WithAnswers } from "../Inspector.tsx";
import { ConnectLink, SendTest, SendWhen, UseHead, useLiveForm, withWhen, withWho, type Integration, type PutUse, type Use } from "./parts.tsx";

const NEW_SHEET = "__new";
const PICK_SHEET = "__pick";

/**
 * Google Sheets on this form: switch it on, then make a sheet named after the form, use one Seaforms
 * can already reach, or (where the host can show Google Picker) choose any other from Drive. A panel
 * that can't links to this form in the app. Rows are only ever added: the sheet is their own copy.
 */
export function SheetRow({ c, g, use: head, offer, pickSheet, appForm, onChange }: { c: Connection; g: Integration | undefined; use: Use; offer: GoogleOffer; pickSheet?: BuilderHost["pickSheet"]; appForm?: string; onChange: PutUse }) {
  const { api, formId, formName, connectHref } = useLiveForm();
  const [choosing, setChoosing] = useState(head.extra && !g);
  const [tabs, setTabs] = useState<Choice[]>([]);
  const [known, setKnown] = useState<Choice[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [chose, setChose] = useState(false);
  const on = !!g || choosing;
  const stale = c.status === "needs_reauth";
  // Someone else's Google account took this over: the sheet saved on the form is out of its reach.
  const needsSheet = !chose && !stale && !!g && !!c.formsNeedingSheet?.includes(formId);
  const canPick = !!(pickSheet && offer.picker);
  useEffect(() => {
    if (!on || stale) return;
    let current = true;
    api.choices(c.id, "sheets").then((list) => { if (current) setKnown(list); }, () => undefined);
    if (canPick) pickSheet!.prepare();
    return () => { current = false; };
  }, [api, c.id, on, stale, canPick]);  // eslint-disable-line react-hooks/exhaustive-deps
  const o = (g?.options ?? {}) as { spreadsheetId?: string; sheetId?: number; name?: string };
  // Its tabs, to choose between: it starts on the first. One Google can't list now just isn't offered a choice.
  const opened = g && !needsSheet && !stale ? o.spreadsheetId : undefined;
  useEffect(() => {
    setTabs([]);
    if (!opened) return;
    let current = true;
    api.choices(c.id, "tabs", opened).then((list) => { if (current) setTabs(list); }, () => undefined);
    return () => { current = false; };
  }, [api, c.id, opened]);
  const tab = String(o.sheetId ?? 0);
  const use = (r: SheetRef) => {
    onChange({ ...(g?.when ? { when: g.when } : {}), id: `sheets_${c.id.slice(-8).toLowerCase()}`, provider: "google-sheets", connectionId: c.id, action: "append_row", mapping: [], options: { spreadsheetId: r.spreadsheetId, sheetId: r.sheetId, name: r.name } });
    setKnown((was) => (was.some((x) => x.value === r.spreadsheetId) ? was : [{ value: r.spreadsheetId, label: r.name }, ...was]));
    setChoosing(false);
    setChose(true);
  };
  const choose = async (v: string) => {
    if (busy) return;
    setProblem("");
    setBusy(true);
    try {
      const picked = v === PICK_SHEET ? await pickSheet!.pick(offer.picker!, c.account) : null;
      if (v === PICK_SHEET && !picked) return;
      const spreadsheetId = picked?.id ?? (v === NEW_SHEET ? undefined : v);
      use(await api.sheet(c.id, { formId, ...(spreadsheetId ? { spreadsheetId } : {}) }));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const options = [
    ...(o.spreadsheetId && !needsSheet && !known.some((x) => x.value === o.spreadsheetId) ? [{ value: o.spreadsheetId, label: o.name ?? "This sheet" }] : []),
    ...known.map((x) => ({ value: x.value, label: x.label })),
    { value: NEW_SHEET, label: `Make a new sheet: ${formName}` },
    ...(canPick ? [{ value: PICK_SHEET, label: "Choose from Google Drive…" }] : []),
  ];
  return (
    <>
      <UseHead use={head} logo="google-sheets" title={appName("google-sheets")} description={withWho(c.account ?? c.name, c)} plan="integration:google-sheets" label="Add a row to Google Sheets for each submission" on={on} onToggle={(next) => { setProblem(""); setChoosing(next); if (!next) onChange(null); }} />
      {on && (
        <div className="sfb-subsettings">
          {stale
            ? <p className="sfb-error">{c.personLeft ? "The person who connected Google no longer has access, so new rows have stopped. Connect your own Google account" : "Google needs connecting again"}{connectHref ? <>{" "}<ConnectLink href={connectHref}>in Connections</ConnectLink></> : " under Settings, Connections in your Seaforms account"}. {c.personLeft ? "Rows wait, and go in once you’ve chosen a sheet." : "New rows wait and go in once it is."}</p>
            : (
              <Setting title="Sheet" description={busy ? "Working…" : needsSheet ? "Choose where this form’s rows go." : g && o.spreadsheetId ? <a className="sfb-link" href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(o.spreadsheetId)}/edit#gid=${o.sheetId ?? 0}`} target="_blank" rel="noopener">Open it in Google Sheets</a> : "Where each submission goes."}>
                <Select label="Which sheet" value={g && !needsSheet ? o.spreadsheetId ?? "" : ""} placeholder="Choose a sheet" options={options} onChange={(v) => void choose(v)} />
              </Setting>
            )}
          {needsSheet && <p className="sfb-group-note">The old sheet stays in the Google Drive of the person who connected it, unless they shared it with you. Make a new sheet or choose one you can open, and the submissions waiting are added to it, once each.</p>}
          {problem && <p className="sfb-error" role="alert">{problem}</p>}
          {g && opened && (tabs.length > 1 || (tabs.length === 1 && tabs[0]!.value !== tab)) && (
            <Setting title="Tab" description={tabs.some((t) => t.value === tab) ? "Which tab of it the rows go in." : "The tab it used is gone, so new rows wait. Choose another."}>
              <Select label="Which tab of the sheet" value={tabs.some((t) => t.value === tab) ? tab : ""} placeholder="Choose a tab" options={tabs.map((t) => ({ value: t.value, label: t.label }))} onChange={(v) => onChange({ ...g, options: { ...g.options, sheetId: Number(v) } })} />
            </Setting>
          )}
          {g && !needsSheet && <SendWhen value={g.when} onChange={(when) => onChange(withWhen(g, when))} />}
          {!canPick && !stale && appForm && <p className="sfb-group-note">To use another sheet from your Drive, <a className="sfb-link" href={appForm} target="_blank" rel="noopener">open this form in Seaforms</a>.</p>}
          <p className="sfb-group-note">This sheet is your own copy. Each submission is added once and never changed, so deleting or erasing it in Seaforms leaves its row there. Test submissions aren’t added.</p>
        </div>
      )}
    </>
  );
}

/** "When it's sent": the event is at the time of the submission. */
const AT_SENT = "__sent";
/** A date question with no time: the event lasts all day. */
const ALL_DAY = "__all_day";

/**
 * Google Calendar on this form: each submission adds one event. Switch it on and pick the calendar;
 * then, if they want, which question says when (the form's first date question to start with, never
 * a booking, which Cal.com already adds; a date with no time is all day; with neither, the time it
 * was sent), how long, the title,
 * and whether the visitor is invited, which has Google email them. The Google connection asks for
 * Calendar's permission only here, the first time: in the Seaforms app this goes straight to Google;
 * a panel links to Connections.
 */
export function CalendarRow({ c, g, use, inApp, onChange }: { c: Connection; g: Integration | undefined; use: Use; inApp: boolean; onChange: PutUse }) {
  const { api, def, formId, formName, connectHref, usable: onPage } = useLiveForm();
  const [choosing, setChoosing] = useState(use.extra && !g);
  const [calendars, setCalendars] = useState<Choice[] | "error" | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const on = !!g || choosing;
  const stale = c.status === "needs_reauth";
  const allowed = !!c.apps?.includes("google-calendar");
  useEffect(() => {
    if (!on || stale || !allowed) return;
    let current = true;
    api.choices(c.id, "calendars").then((list) => { if (current) setCalendars(list); }, () => { if (current) setCalendars("error"); });
    return () => { current = false; };
  }, [api, c.id, on, stale, allowed]);
  // On the page already (or nothing's published): the server can read its answer.
  const usable = (f: { key: string }) => onPage(f.key);
  const dates = calendarDateQuestions(def).filter(usable);
  const times = calendarTimeQuestions(def).filter(usable);
  const emails = [...fields(def)].some((f) => f.type === "email");
  const o = (g?.options ?? {}) as { calendarId?: string; name?: string; timeZone?: string; at?: string; time?: string; minutes?: number; title?: string; invite?: boolean };
  const atQuestion = dates.find((f) => f.key === o.at);
  const allDay = atQuestion?.type === "date" && !times.some((t) => t.key === o.time);
  const set = (patch: Partial<typeof o>) => {
    const next = { ...o, ...patch };
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] === undefined || next[k] === "" || next[k] === false) delete next[k];
    onChange({ ...(g?.when ? { when: g.when } : {}), id: `calendar_${c.id.slice(-8).toLowerCase()}`, provider: "google-calendar", connectionId: c.id, action: "add_event", mapping: [], options: next });
  };
  const choose = (calendarId: string) => {
    // Its name, and its own clock, which a date and a time are on.
    const picked = Array.isArray(calendars) ? calendars.find((x) => x.value === calendarId) : undefined;
    const chosen = { calendarId, name: picked?.label, timeZone: picked?.timeZone };
    if (g) { set(chosen); return; }
    set({ ...chosen, ...calendarWhen(def, usable) });
    setChoosing(false);
  };
  const allow = async () => {
    setBusy(true);
    setSaid(null);
    try { window.location.assign(await api.allowGoogle(c.id, "google-calendar", formId)); } catch (e) {
      setSaid({ ok: false, text: e instanceof Error ? e.message : String(e) });
      setBusy(false);
    }
  };
  const test = async () => {
    const r = await api.testCalendar(c.id, o.calendarId!);
    return r.ok ? { ok: true, text: `Added. Look for “[Test] Seaforms is connected” in ${o.name ?? "the calendar"}, an hour from now. You can delete it.` } : { ok: false, text: `It wasn’t added: ${r.detail ?? "no answer"}` };
  };
  const calendarOptions = [
    ...(o.calendarId && !(Array.isArray(calendars) && calendars.some((x) => x.value === o.calendarId)) ? [{ value: o.calendarId, label: o.name ?? "This calendar" }] : []),
    ...(Array.isArray(calendars) ? calendars.map((x) => ({ value: x.value, label: x.detail ? `${x.label} (${x.detail.toLowerCase()})` : x.label })) : []),
  ];
  return (
    <>
      <UseHead use={use} logo="google-calendar" title={appName("google-calendar")} description={withWho(c.account ?? c.name, c)} plan="integration:google-calendar" label="Add an event to Google Calendar for each submission" on={on} onToggle={(next) => { setSaid(null); setChoosing(next); if (!next) onChange(null); }} />
      {on && (
        <div className="sfb-subsettings">
          {stale ? (
            <p className="sfb-error">Google needs connecting again{connectHref ? <>{" "}<ConnectLink href={connectHref}>in Connections</ConnectLink></> : " under Settings, Connections in your Seaforms account"}. New events wait and are added once it is.</p>
          ) : !allowed ? (
            <>
              <p className="sfb-group-note">Seaforms needs your permission to add events to {c.account ?? "this Google account"}’s calendar. You’ll say yes on Google’s own page{g ? ", and the events waiting are added then" : ""}.</p>
              {inApp
                ? <div><Button kind="primary" busy={busy} onClick={() => void allow()}>{busy ? "Opening Google…" : "Allow Google Calendar"}</Button></div>
                : <p className="sfb-group-note">{connectHref ? <ConnectLink href={connectHref}>Allow it in Connections</ConnectLink> : "Allow it under Settings, Connections in your Seaforms account"}, then come back here.</p>}
            </>
          ) : (
            <>
              <Setting title="Calendar" description={calendars === null ? "Loading…" : calendars === "error" ? "Google didn’t list your calendars. Try again in a moment." : "Where each submission’s event goes."}>
                <Select label="Which calendar" value={o.calendarId ?? ""} placeholder="Choose a calendar" options={calendarOptions} onChange={choose} />
              </Setting>
              {g && (
                <>
                  <Setting title="When" description={atQuestion ? (atQuestion.type === "booking" ? "At the time they booked. Cal.com already adds each booking to your calendar, so this is a second event." : allDay ? "All day, on the date they gave." : "On the date and at the time they gave.") : "When the form is sent."}>
                    <Select label="When the event is" value={atQuestion ? atQuestion.key : AT_SENT}
                      options={[...dates.map((f) => ({ value: f.key, label: f.label || f.key })), { value: AT_SENT, label: "When it’s sent" }]}
                      onChange={(v) => {
                        const q = dates.find((f) => f.key === v);
                        set({ at: q?.key, time: q?.type === "date" ? (times.find((t) => t.key === o.time) ?? times[0])?.key : undefined });
                      }} />
                  </Setting>
                  {atQuestion?.type === "date" && times.length > 0 && (
                    <Setting title="Time" description="A date with no time is an all-day event.">
                      <Select label="Which time question" value={times.some((t) => t.key === o.time) ? o.time! : ALL_DAY}
                        options={[...times.map((f) => ({ value: f.key, label: f.label || f.key })), { value: ALL_DAY, label: "All day" }]}
                        onChange={(v) => set({ time: v === ALL_DAY ? undefined : v })} />
                    </Setting>
                  )}
                  {/* A booking lasts as long as it was booked for. */}
                  {!allDay && atQuestion?.type !== "booking" && (
                    <Setting title="Lasts" description="Minutes.">
                      <NumberInput ariaLabel="How many minutes the event lasts" value={o.minutes ?? CALENDAR_MINUTES} min={5} max={1440} step={5} onChange={(v) => { if (v === undefined || v === CALENDAR_MINUTES) set({ minutes: undefined }); else if (Number.isInteger(v) && v >= 5 && v <= 1440) set({ minutes: v }); }} />
                    </Setting>
                  )}
                  <WithAnswers def={def} label="Title" value={o.title ?? ""} onChange={(title) => set({ title: title.trim() ? title : undefined })}
                    setting={{ description: o.title ? undefined : `Left empty: ${formName}, then their name or email.` }} />
                  {emails && (
                    <Setting title="Invite them" description="Adds the person who filled it in as a guest. Google emails them the invitation from your calendar, and they can see the event.">
                      <Toggle label="Invite the person who filled it in" on={!!o.invite} onChange={(invite) => set({ invite })} />
                    </Setting>
                  )}
                  <SendWhen value={g.when} onChange={(when) => onChange(withWhen(g, when))} />
                  <Setting title="Try it" description="Adds a sample event an hour from now, to see it arrive.">
                    <div className="sfb-actions"><SendTest run={test} busy="Adding…" /></div>
                  </Setting>
                </>
              )}
            </>
          )}
          {said && <p className={said.ok ? "sfb-group-note" : "sfb-error"} role={said.ok ? "status" : "alert"}>{said.text}</p>}
          <p className="sfb-group-note">Each submission adds one event, once, with every answer and a link to it. Changing or deleting a submission in Seaforms leaves the event alone. Test submissions aren’t added. For times people pick themselves, use Cal.com.</p>
        </div>
      )}
    </>
  );
}
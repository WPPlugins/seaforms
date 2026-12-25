/**
 * The booking question (schema §4.5.3): a month of days with free ones marked, and the picked day's
 * times underneath, in the visitor's time zone. Pure, like the rest of the markup: what to show
 * comes in `v.booking`, worked out by the interactive layer.
 *
 * Nothing in it changes size by itself (§11.8). Before the times are known, the month holds six
 * weeks and the times box its full height (`--sf-booking-times`). Once they are, the interactive
 * layer measures what the question needs (`fit`: the most weeks any month offered spans, and the
 * rows of times the busiest day fills) and applies it only where that moves nothing the visitor can
 * see: out of sight, or as they use the question. Every message keeps its line. The picked time is
 * the answer, kept in a hidden input, so it stays picked while the visitor looks at other days.
 *
 * On a step whose only question it is, the picked time is also the way on: it turns into Next (or
 * Send) in place, and pressing it again moves on (`go`).
 */
import { formatLocale, type Field, type FormDefinition } from "@seaforms/core";
import type { ReactNode } from "react";
import type { Part } from "./parts.ts";

export interface BookingView {
  state: "loading" | "ready" | "failed";
  /** The visitor's time zone: the days and times are in it. */
  timeZone: string;
  /** Their today, and the last day offered (today + `daysAhead`), as YYYY-MM-DD. */
  today: string;
  last: string;
  /** The month shown, YYYY-MM. */
  month: string;
  /** The day whose times are shown. */
  day?: string;
  /** Free start times by day. */
  days: Record<string, string[]>;
  /** Made up for a preview (the builder, thumbnails), not from a calendar: drawn as if the script had run. */
  sample?: true;
  /**
   * The size the question takes once measured: the weeks its months need, the rows of times the
   * busiest day fills (up to what `--sf-booking-times` holds), and the columns those rows have.
   */
  fit?: BookingFit;
}

export interface BookingFit { weeks: number; rows: number; cols: number }

type BookingField = Extract<Field, { type: "booking" }>;
const pad = (n: number) => String(n).padStart(2, "0");
const utc = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

export const addDays = (ymd: string, n: number) => new Date(utc(ymd).getTime() + n * 86_400_000).toISOString().slice(0, 10);
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

/** Locales whose week starts on Sunday; everyone else starts on Monday. */
const SUNDAY = /^(en-US|en-CA|en-PH|es-MX|es-US|pt-BR|ja|ko|zh-TW|he|ar-SA)\b/i;
export const weekStart = (locale: string) => (SUNDAY.test(locale) ? 0 : 1);

/** The weeks (rows) a month spans, 4 to 6, with weeks starting on `start`. */
export function weeksIn(month: string, start: number): number {
  const first = utc(`${month}-01`);
  const lead = (first.getUTCDay() - start + 7) % 7;
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return Math.ceil((lead + days) / 7);
}

/** The most weeks any month between two days spans: the month's rows, the same for every month offered. */
export function weeksFor(from: string, to: string, start: number): number {
  let most = 4;
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addMonths(m, 1)) most = Math.max(most, weeksIn(m, start));
  return most;
}

/** The most times any offered day has. */
export function busiestDay(b: Pick<BookingView, "days" | "today" | "last">): number {
  return Math.max(0, ...Object.entries(b.days).filter(([d]) => d >= b.today && d <= b.last).map(([, t]) => t.length));
}

/**
 * The size the question needs (`BookingView.fit`), from what the browser measured of the times list:
 * its columns, a row's height and the gap between rows (px), and `room`, the list's height before it
 * was first measured (what `--sf-booking-times` holds). The busiest day's rows, never more than fit
 * in that room (more scroll); while the times are loading, the whole room.
 */
export function fitFor(b: Pick<BookingView, "state" | "days" | "today" | "last">, m: { cols: number; row: number; gap: number; room: number }, start: number): BookingFit {
  const cols = Math.max(1, m.cols);
  const most = Math.max(1, Math.floor((m.room + m.gap) / (m.row + m.gap) + 0.01));
  const rows = b.state === "ready" ? Math.min(most, Math.max(1, Math.ceil(busiestDay(b) / cols))) : most;
  return { weeks: weeksFor(b.today, b.last, start), rows, cols };
}

/** A month's cells, `weeks` rows of seven: a day (YYYY-MM-DD) or null for a blank. Six weeks until the question is measured. */
export function monthCells(month: string, start: number, weeks = 6): (string | null)[] {
  const first = utc(`${month}-01`);
  const lead = (first.getUTCDay() - start + 7) % 7;
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return Array.from({ length: weeks * 7 }, (_, i) => (i >= lead && i < lead + days ? `${month}-${pad(i - lead + 1)}` : null));
}

export const monthLabel = (month: string, locale: string) =>
  new Intl.DateTimeFormat(formatLocale(locale), { month: "long", year: "numeric", timeZone: "UTC" }).format(utc(`${month}-01`));
export const dayLabel = (ymd: string, locale: string) =>
  new Intl.DateTimeFormat(formatLocale(locale), { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(utc(ymd));
export function weekdays(locale: string, start: number): string[] {
  const f = new Intl.DateTimeFormat(formatLocale(locale), { weekday: "short", timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2026, 10, 1 + ((start + i) % 7)))));   // 1 Nov 2026 is a Sunday
}
/** A start time as the visitor reads it: the wall-clock time in the ISO string's own offset (their zone). */
export function timeLabel(iso: string, locale: string): string {
  const m = /T(\d{2}):(\d{2})/.exec(iso);
  if (!m) return iso;
  return new Intl.DateTimeFormat(formatLocale(locale), { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 0, 1, +m[1]!, +m[2]!)));
}
/**
 * A month as visitors would see it, for previews where no calendar is asked (the builder, the
 * app's thumbnails): weekdays free for four weeks from tomorrow, a few times each, the first free
 * day picked so its times show.
 */
export function sampleBooking(now = new Date()): BookingView {
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  let timeZone = "UTC";
  try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { /* keep UTC */ }
  const sets = [
    ["09:00", "09:30", "10:30", "11:00", "13:30", "14:00", "15:30", "16:00", "16:30"],
    ["09:30", "10:00", "13:00", "14:30", "15:00", "16:30"],
    ["10:00", "11:30", "14:00", "15:30"],
  ];
  const days: Record<string, string[]> = {};
  for (let i = 1; i <= 28; i++) {
    const d = addDays(today, i);
    const wd = utc(d).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    days[d] = sets[i % 3]!.map((t) => `${d}T${t}:00+00:00`);
  }
  const day = Object.keys(days)[0]!;
  return { state: "ready", timeZone, today, last: addDays(today, 42), month: day.slice(0, 7), day, days, sample: true };
}

/** 30 → "30 min", 60 → "1 hr", 90 → "1 hr 30 min". */
export const lengthLabel = (minutes: number): string => [minutes >= 60 ? `${Math.floor(minutes / 60)} hr` : "", minutes % 60 ? `${minutes % 60} min` : ""].filter(Boolean).join(" ");

/** "Australia/Adelaide" → "Adelaide". */
export const zoneLabel = (tz: string) => (tz.split("/").pop() ?? tz).replace(/_/g, " ");

/** A picked time, short, for the line that goes back to it: "Thu 3 Dec · 1:00 pm", on the clock it was picked on. */
export function recapLabel(iso: string, locale: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T/.exec(iso);
  if (!m) return iso;
  // Without the comma some locales put after the weekday ("Thu, 3 Dec"): the line is short.
  const day = new Intl.DateTimeFormat(formatLocale(locale), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).formatToParts(utc(m[1]!))
    .map((p) => (p.type === "literal" ? p.value.replace(/,\s*/g, " ") : p.value)).join("");
  return `${day} · ${timeLabel(iso, locale)}`;
}

/** A booked time, as the thank-you's calendar links need it. `end` defaults to `start` plus the question's length. */
export interface BookedEvent { start: string; end: string; title: string; meetingUrl?: string }

/** 2026-12-04T13:00:00+10:30 → 20261204T023000Z (UTC, as calendars take it). */
const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const utcIso = (iso: string) => new Date(iso).toISOString().replace(/\.\d{3}/, "");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");

/**
 * Links that add a booked time to the visitor's own calendar: Google Calendar and Outlook on the
 * web, and an .ics file (Apple Calendar, and any other). Built in the browser from the booking our
 * server made; nothing is asked of anyone.
 */
export function calendarLinks(e: BookedEvent): { google: string; outlook: string; ics: string } {
  const where = e.meetingUrl ?? "";
  const google = `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: `${stamp(e.start)}/${stamp(e.end)}`, ...(where ? { location: where, details: where } : {}) })}`;
  const outlook = `https://outlook.live.com/calendar/0/action/compose?${new URLSearchParams({ rru: "addevent", subject: e.title, startdt: utcIso(e.start), enddt: utcIso(e.end), ...(where ? { location: where, body: where } : {}) })}`;
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Seaforms//Booking//EN", "BEGIN:VEVENT",
    `UID:${stamp(e.start)}-${encodeURIComponent(e.title).slice(0, 40)}@seaforms.io`, `DTSTAMP:${stamp(e.start)}`,
    `DTSTART:${stamp(e.start)}`, `DTEND:${stamp(e.end)}`, `SUMMARY:${icsText(e.title)}`,
    ...(where ? [`LOCATION:${icsText(where)}`, `URL:${where}`] : []),
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  return { google, outlook, ics: `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}` };
}

interface Ctx {
  def: FormDefinition;
  part: (p: Part) => { "data-sf": Part; className?: string };
  live: boolean;
  booking?: BookingView | undefined;
  picked: string;
  invalid: boolean;
  describedBy: string;
  required: boolean;
  /** The question's element id (`sf-<form>-<key>`). */
  id: string;
  /** The step's only question: the picked time turns into the step's way on, with this label. */
  go?: ReactNode;
}

const nbsp = " ";

export function BookingInput({ f, c }: { f: BookingField; c: Ctx }): ReactNode {
  const locale = c.def.locale;
  const b = c.live || c.booking?.sample ? c.booking : undefined;
  const start = weekStart(locale);
  const fit = b?.fit;
  const cells = b ? monthCells(b.month, start, fit?.weeks) : Array<null>(42).fill(null);
  const times = b?.state === "ready" && b.day ? b.days[b.day] ?? [] : [];
  const free = b ? Object.keys(b.days).filter((d) => d >= b.today && d <= b.last && b.days[d]!.length) : [];
  const note = !b || b.state === "loading" ? "Finding times…"
    : b.state === "failed" ? "Times didn't load."
    : !free.length ? `No times are free in the next ${Math.round((utc(b.last).getTime() - utc(b.today).getTime()) / 86_400_000)} days.`
    : !b.day ? "Pick a day with a dot."
    : nbsp;
  // More times on this day than the measured rows show: the list scrolls, and says so at its edge.
  const more = !!fit && Math.ceil(times.length / fit.cols) > fit.rows;
  const goHint = `${c.id}-go`;
  return (
    <div {...c.part("booking")} data-state={b ? b.state : "waiting"} {...(fit ? { "data-fit": "", style: { ["--sf-booking-weeks" as string]: fit.weeks, ["--sf-booking-rows" as string]: fit.rows } } : {})}>
      <input type="hidden" name={`sf[${f.key}]`} value={c.picked} readOnly />
      <div {...c.part("booking-month")}>
        <span {...c.part("booking-month-name")} aria-live="polite">{b ? monthLabel(b.month, locale) : nbsp}</span>
        <button type="button" {...c.part("booking-nav")} data-dir="prev" aria-label="Previous month" disabled={!b || b.month <= b.today.slice(0, 7)}>‹</button>
        <button type="button" {...c.part("booking-nav")} data-dir="next" aria-label="Next month" disabled={!b || b.month >= b.last.slice(0, 7)}>›</button>
      </div>
      <div {...c.part("booking-weekdays")} aria-hidden="true">
        {weekdays(locale, start).map((d, i) => <span key={i} {...c.part("booking-weekday")}>{d}</span>)}
      </div>
      <div {...c.part("booking-days")} role="radiogroup" aria-label="Day">
        {cells.map((d, i) => {
          if (!d || !b) return <span key={`blank-${i}`} {...c.part("booking-day")} data-state="blank" />;
          const n = b.days[d]?.length ?? 0;
          const today = d === b.today ? { "data-today": "" } : {};
          if (!n || d < b.today || d > b.last) return <span key={d} {...c.part("booking-day")} data-state="none" {...today}>{Number(d.slice(8))}</span>;
          const on = b.day === d;
          return (
            <label key={d} {...c.part("booking-day")} data-state={on ? "selected" : "free"} {...today}>
              <input type="radio" name={`sf-day-${f.key}`} value={d} checked={on} readOnly aria-label={`${dayLabel(d, locale)}, ${n} ${n === 1 ? "time" : "times"} free`} />
              <span aria-hidden="true">{Number(d.slice(8))}</span>
            </label>
          );
        })}
      </div>
      <p {...c.part("booking-zone")}>{b ? `${f.durationMinutes ? `${lengthLabel(f.durationMinutes)} · ` : ""}Times in ${zoneLabel(b.timeZone)} time` : nbsp}</p>
      <div {...c.part("booking-times")}>
        <p {...c.part("booking-day-name")}>
          {b?.day && b.state === "ready"
            ? <><span data-sf-day="">{dayLabel(b.day, locale)}</span><span data-sf-count=""><span data-sf-sep=""> · </span>{`${times.length} ${times.length === 1 ? "time" : "times"} free`}</span></>
            : nbsp}
        </p>
        <div {...c.part("booking-time-list")} role="radiogroup" aria-label={b?.day ? `Times on ${dayLabel(b.day, locale)}` : "Times"} aria-describedby={c.go && c.picked ? `${c.describedBy} ${goHint}` : c.describedBy} {...(c.required ? { "aria-required": true } : {})} {...(more ? { "data-more": "" } : {})}>
          {times.map((iso) => {
            const on = c.picked === iso;
            return (
              <label key={iso} {...c.part("booking-time")} {...(on ? { "data-state": "selected" } : {})}>
                <input type="radio" name={`sf-time-${f.key}`} value={iso} checked={on} readOnly {...(c.invalid ? { "aria-invalid": true as const } : {})} />
                <span data-sf-time="">{timeLabel(iso, locale)}</span>
                {/* The way on, in the picked time's own place: pressing it again (or Enter, or Space) moves on. */}
                {on && c.go !== undefined && <span {...c.part("booking-go")} aria-hidden="true">{c.go}</span>}
              </label>
            );
          })}
        </div>
        {c.go !== undefined && <span id={goHint} hidden>Choose it again to go on.</span>}
        <p {...c.part("booking-note")} aria-live="polite">
          <span data-sf-js="">{note}</span>
          <span data-sf-nojs="">Picking a time needs JavaScript. If it's off in this browser, turn it on to book here.</span>
          {b?.state === "failed" && <>{" "}<button type="button" {...c.part("booking-retry")}>Try again</button></>}
        </p>
      </div>
    </div>
  );
}

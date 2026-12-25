/**
 * Google Calendar's settings on a form (schema §9.4, docs/google-calendar.md), defined once for the
 * builder, the AI tools and the server: which question the event is on, by default.
 */
import { allFields } from "./walk.ts";
import type { FormDefinition } from "./schema.ts";

/** How long an event lasts unless the form says otherwise, in minutes. */
export const CALENDAR_MINUTES = 30;

/** The questions an event can be on: a date (all day, or with a time question's time) or a booking's time. */
export const calendarDateQuestions = (def: Pick<FormDefinition, "steps">) => allFields(def).filter((f) => f.type === "date" || f.type === "booking");
export const calendarTimeQuestions = (def: Pick<FormDefinition, "steps">) => allFields(def).filter((f) => f.type === "time");

/**
 * When the event is, for a form that hasn't said: its first date question, with its first time
 * question if it has one. Never a booking by default: Cal.com already puts a booking in the owner's
 * calendar and invites the visitor, so a second event would be a copy (and go stale when it's moved).
 * With no date question, nothing: the event goes at the time of the submission. `usable` leaves out
 * questions the server can't read yet (the builder: ones not on the published page).
 */
export function calendarWhen(def: Pick<FormDefinition, "steps">, usable: (f: { key: string }) => boolean = () => true): { at?: string; time?: string } {
  const at = calendarDateQuestions(def).find((f) => f.type === "date" && usable(f));
  if (!at) return {};
  const time = calendarTimeQuestions(def).find(usable);
  return { at: at.key, ...(time ? { time: time.key } : {}) };
}

/**
 * Undo and redo, as a pure value: what came before, what's there now, what redo brings back.
 * useEditor keeps one; every change goes through `record`, and nothing here knows what a form is.
 *
 * Two kinds of change share one step instead of making one each:
 *   - typing: changes with the same key within COALESCE_MS of each other (each letter of a label);
 *   - a group: every change with the same group id, however far apart, until something else
 *     happens (one Ask AI reply, all of whose edits are undone together).
 */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
  /** The last change, to tell whether the next one joins its step. */
  last: { key: string; at: number } | null;
}

/** How a change joins the one before: typing (a key) or a group. */
export type Merge = string | { group: string } | undefined;

export const HISTORY_CAP = 200;
export const COALESCE_MS = 1500;

export const begin = <T>(present: T): History<T> => ({ past: [], present, future: [], last: null });

const keyOf = (m: Merge) => (m === undefined ? null : typeof m === "string" ? `type:${m}` : `group:${m.group}`);

/** `next` replaces what's there, as a new step or as part of the last one. */
export function record<T>(h: History<T>, next: T, merge: Merge, now: number): History<T> {
  const key = keyOf(merge);
  const joins = key !== null && h.last?.key === key && (typeof merge === "object" || now - h.last.at < COALESCE_MS);
  return {
    past: joins ? h.past : [...h.past.slice(-HISTORY_CAP + 1), h.present],
    present: next,
    future: [],
    last: key === null ? null : { key, at: now },
  };
}

/**
 * One step back. When this visit has nothing left, `fallback` (what's published, if the form has
 * changed since) is the last step, and redo brings the changes back. Null when there's nothing.
 */
export function undo<T>(h: History<T>, fallback?: () => T | null): History<T> | null {
  const prev = h.past.length ? h.past[h.past.length - 1]! : fallback?.() ?? null;
  if (prev === null) return null;
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future], last: null };
}

export function redo<T>(h: History<T>): History<T> | null {
  if (!h.future.length) return null;
  return { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1), last: null };
}

/** Something else replaced what's there (someone else's version, kept): a step back to ours. */
export const replaced = <T>(h: History<T>, next: T): History<T> => ({ past: [...h.past.slice(-HISTORY_CAP + 1), h.present], present: next, future: [], last: null });

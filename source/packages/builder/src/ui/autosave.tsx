/**
 * Saving as you go, for what the builder keeps on our server: a form's draft and its Integrations.
 * A change saves a moment after the last one, one save at a time, each sending the ETag the last
 * returned (If-Match). Someone else saving meanwhile is caught (412) and offered, never lost:
 * keep theirs, or keep yours over it. Offline, it tries again every few seconds; leaving, it saves
 * on the way out.
 */
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ApiProblem, SignedOut } from "../api.ts";
import { Button } from "./controls.tsx";
import { plain } from "./words.ts";

export type SaveState<B> =
  | { kind: "saved"; at: string }
  | { kind: "pending" }
  | { kind: "saving" }
  /** It can't be saved as it is: what to fix. */
  | { kind: "invalid"; message: string }
  | { kind: "offline" }
  /** The server turned it down. */
  | { kind: "error"; message: string }
  | { kind: "conflict"; theirs: B; etag: string; at: string; by: string | null };

/** What a save answers with. */
export interface Saved { etag: string; updatedAt: string }

export interface AutosaveOptions<T, B, R extends Saved> {
  /** The copy it opened with. */
  first: Saved;
  /** What's there now (it can be ahead of React's state). */
  current: () => T;
  /** What's sent, and compared with what was last saved. */
  body: (value: T) => B;
  /** Why what's there now can't be saved yet, if it can't. */
  problem?: (value: T) => string | null;
  send: (body: B, etag: string) => Promise<R>;
  onSaved?: (saved: R) => void;
  /**
   * Shows someone else's copy in place of this one (Use theirs), answering it as what's there now.
   * Left out where Use theirs opens their copy afresh instead (Integrations, so the server's
   * warnings about it come too): there `resolve("theirs")` does nothing.
   */
  adopt?: (theirs: B) => T;
  onSignedOut: () => void;
}

export interface Autosave<B> {
  state: SaveState<B>;
  /**
   * Something changed: it saves a moment later. A `problem` (a half-typed address) holds it, and
   * saving goes on with what was there before that change until one without a problem.
   */
  changed(problem?: string): void;
  /** Saves now, if anything's waiting; false when it can't be saved as it is. */
  flush(): Promise<boolean>;
  /** After a conflict: keep their copy, or save this one over it. */
  resolve(keep: "mine" | "theirs"): void;
  /** The ETag of what was last saved (or opened). */
  etag(): string;
}

const SAVE_AFTER = 700;
const RETRY_AFTER = 5000;

export function useAutosave<T, B, R extends Saved>(options: AutosaveOptions<T, B, R>): Autosave<B> {
  const o = useRef(options);
  o.current = options;
  const [state, setState] = useState<SaveState<B>>({ kind: "saved", at: options.first.updatedAt });
  // Read by the callbacks below, which stay the same across renders.
  const now = useRef(state);
  const set = useCallback((s: SaveState<B>) => { now.current = s; setState(s); }, []);
  const etag = useRef(options.first.etag);
  const savedAt = useRef(options.first.updatedAt);
  const savedJson = useRef<string | null>(null);
  if (savedJson.current === null) savedJson.current = JSON.stringify(options.body(options.current()));
  const held = useRef<string | null>(null);
  // What was there at the last change that was right: while a later one is held, saving goes on
  // with this, so the changes before it still save.
  const good = useRef<T | null>(null);
  if (good.current === null) good.current = options.current();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inflight = useRef<Promise<void> | null>(null);
  /** Where it stands once nothing's waiting to be sent. */
  const settled = useCallback((): SaveState<B> => (held.current ? { kind: "invalid", message: held.current } : { kind: "saved", at: savedAt.current }), []);

  const flush = useCallback(async (): Promise<boolean> => {
    // Several can be waiting on one save: each looks again once it's done, so only one is sent.
    while (inflight.current) await inflight.current;
    if (now.current.kind === "conflict") return false;
    const { current, body, problem, send, onSaved, onSignedOut } = o.current;
    const value = held.current ? good.current! : current();
    const sent = body(value);
    const json = JSON.stringify(sent);
    if (json === savedJson.current) {
      const s = settled();
      if (now.current.kind !== s.kind) set(s);
      return !held.current;
    }
    const wrong = problem?.(value);
    if (wrong) { set({ kind: "invalid", message: wrong }); return false; }
    set({ kind: "saving" });
    let ok = false;
    inflight.current = send(sent, etag.current).then((r) => {
      etag.current = r.etag;
      savedAt.current = r.updatedAt;
      savedJson.current = json;
      ok = !held.current;
      onSaved?.(r);
      set(held.current || JSON.stringify(o.current.body(o.current.current())) === json ? settled() : { kind: "pending" });
    }, (e: unknown) => {
      if (e instanceof SignedOut) { set({ kind: "pending" }); onSignedOut(); return; }
      if (e instanceof ApiProblem && e.status === 412) {
        const theirs = e.body.current as { etag: string; document: B; updatedAt: string; updatedBy: string | null } | null | undefined;
        if (theirs?.document) { set({ kind: "conflict", theirs: theirs.document, etag: theirs.etag, at: theirs.updatedAt, by: theirs.updatedBy }); return; }
      }
      if (e instanceof ApiProblem && e.code === "network") { set({ kind: "offline" }); return; }
      const first = e instanceof ApiProblem ? e.issues.find((i) => i.severity === "error") : undefined;
      set({ kind: "error", message: plain(first?.message ?? (e instanceof Error ? e.message : String(e))) });
    }).finally(() => { inflight.current = null; });
    await inflight.current;
    return ok;
  }, [set, settled]);

  const changed = useCallback((problem?: string) => {
    held.current = problem ?? null;
    if (now.current.kind === "conflict") return;
    // Held: say what to fix, and let a save already waiting go ahead with the changes before it.
    if (problem) { set({ kind: "invalid", message: problem }); return; }
    const value = o.current.current();
    good.current = value;
    clearTimeout(timer.current);
    // Put back as it was saved: nothing to send (unless a save is on its way, which needs one after it).
    if (!inflight.current && JSON.stringify(o.current.body(value)) === savedJson.current) {
      if (now.current.kind !== "saved") set(settled());
      return;
    }
    // A problem already said stays until the save checks again, so the status doesn't flicker while typing.
    if (now.current.kind !== "saving" && now.current.kind !== "invalid") set({ kind: "pending" });
    timer.current = setTimeout(() => { void flush(); }, SAVE_AFTER);
  }, [flush, set, settled]);

  const resolve = useCallback((keep: "mine" | "theirs") => {
    const s = now.current;
    const { adopt } = o.current;
    if (s.kind !== "conflict" || (keep === "theirs" && !adopt)) return;
    etag.current = s.etag;
    if (keep === "theirs") {
      good.current = adopt!(s.theirs);
      savedJson.current = JSON.stringify(o.current.body(good.current));
      savedAt.current = s.at;
      held.current = null;
      set({ kind: "saved", at: s.at });
    } else {
      set({ kind: "pending" });
      void flush();
    }
  }, [flush, set]);

  // Offline: try again every few seconds.
  useEffect(() => {
    if (state.kind !== "offline") return;
    const t = setInterval(() => { void flush(); }, RETRY_AFTER);
    return () => clearInterval(t);
  }, [state.kind, flush]);

  // Leaving with unsaved changes: save on the way out (the page closing, or this closing).
  useEffect(() => {
    const away = () => { void flush(); };
    addEventListener("pagehide", away);
    return () => { removeEventListener("pagehide", away); clearTimeout(timer.current); void flush(); };
  }, [flush]);

  const tag = useCallback(() => etag.current, []);
  return { state, changed, flush, resolve, etag: tag };
}

/** Someone else saved meanwhile (the banner says who and what): use theirs, or keep yours, saved over theirs. */
export function ConflictBanner({ children, onResolve }: { children: ReactNode; onResolve: (keep: "mine" | "theirs") => void }) {
  return (
    <div className="sfb-note sf:m-2 sf:flex sf:flex-wrap sf:items-center sf:gap-2" role="alert">
      <span className="sf:flex-1">{children}</span>
      <Button onClick={() => onResolve("theirs")}>Use theirs</Button>
      <Button kind="primary" onClick={() => onResolve("mine")}>Keep mine</Button>
    </div>
  );
}

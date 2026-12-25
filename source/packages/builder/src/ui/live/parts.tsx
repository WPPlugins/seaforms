/**
 * What every row in Integrations shares (Live.tsx): a connected app's heading and switch, each use of
 * a connection with its own settings, the rule for when something is sent, the question asked before
 * anything is taken away, a fold for what few forms need, and Send a test.
 */
import { type Capability, type Condition, type FormDefinition, type LiveConfig } from "@seaforms/core";
import { createContext, Fragment, type ReactNode, useContext, useEffect, useId, useRef, useState } from "react";
import type { Connection, SeaformsApi } from "../../api.ts";
import { comparable, type fields, type Frozen } from "../../model.ts";
import { ConditionEditor } from "../ConditionEditor.tsx";
import { Button, Setting, Toggle } from "../controls.tsx";
import { Gate, PlanTag } from "../plan.tsx";

export type Integration = NonNullable<LiveConfig["integrations"]>[number];
export type Field = ReturnType<typeof fields> extends Iterable<infer F> ? F : never;
/** Saves a use of an app, or takes it off (null). */
export type PutUse = (next: Integration | null, /** Why it can't be saved yet, if it can't. */ ready?: string) => void;

/** The form these settings are for, and what of it is on the page: the server checks them against that. */
export interface LiveFormValue { api: SeaformsApi; formId: string; formName: string; def: FormDefinition; frozen: Frozen; /** The app's Connections page for this site, when the host knows it. */ connectHref?: string }
export const LiveForm = createContext<LiveFormValue | null>(null);
export function useLiveForm() {
  const v = useContext(LiveForm)!;
  return { ...v, /** Whether a question is on the page already (or nothing's published). */ usable: (key: string) => !v.frozen.keys.size || v.frozen.keys.has(key) };
}

/** What a connection's row says under its name, with who connected it. */
export const withWho = (what: string, c: Connection | undefined) => (c?.connectedBy ? `${what}, connected by ${c.connectedBy.name || c.connectedBy.email}` : what);
export const toLocal = (iso?: string) => { if (!iso) return ""; const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

/** The app's Connections page, in a new tab: the builder stays as it was, and shows what's new when you come back. */
export function ConnectLink({ href, children }: { href: string; children: ReactNode }) {
  return <a className="sfb-link" href={href} target="_blank" rel="noopener">{children}</a>;
}
/** What a list from the app says while it isn't there yet: loading, no answer, or (`empty`) nothing in it. */
export const listSays = (list: unknown, nice: string, empty?: string): string | undefined =>
  list === null ? "Loading…" : list === "error" ? `${nice} didn’t answer. Open this tab again in a moment.` : empty && Array.isArray(list) && !list.length ? empty : undefined;

/** An app's connection in Needs you: what waits for it. */
export function NeedsConnecting({ nice, waiting }: { nice: string; waiting: string }) {
  return <p className="sfb-error">{nice} needs connecting again in Settings, Connections. New {waiting} wait, and go in once it is.</p>;
}

/** Send a test, the same for every integration: the button, then what happened beside it. */
export function SendTest({ run, busy = "Sending…" }: { run: () => Promise<{ ok: boolean; text: string }>; busy?: string }) {
  const [testing, setTesting] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const go = async () => {
    setTesting(true);
    setSaid(null);
    try { setSaid(await run()); } catch (e) { setSaid({ ok: false, text: e instanceof Error ? e.message : String(e) }); } finally { setTesting(false); }
  };
  return (
    <>
      <Button busy={testing} onClick={() => void go()}>{testing ? busy : "Send a test"}</Button>
      {said && <span role="status" className={said.ok ? "sfb-muted" : "sfb-error"}>{said.text}</span>}
    </>
  );
}

/** A sample submission sent to one of the form's targets through the real delivery, in words: `ok` when it arrived. */
export const targetTest = (api: SeaformsApi, formId: string, targetId: string, ok: string) => async () => {
  const r = await api.testTarget(formId, targetId);
  return r.outcome === "ok" ? { ok: true, text: ok } : { ok: false, text: `It didn’t arrive${r.response?.body ? `: ${r.response.body}` : r.skipped ? ` (${r.skipped.replace(/_/g, " ")})` : ""}.` };
};

/**
 * Asked once more before something goes that can't be put back with one press: what happens, then yes
 * or Cancel.
 */
export function AskFirst({ label, children, yes, onYes, onNo }: { label: string; children: ReactNode; yes: string; onYes: () => void; onNo: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const why = useId();
  // Starts on Cancel, and goes back to what was pressed once it's answered.
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>(".sfb-quiet")?.focus();
    return () => { if (was?.isConnected) was.focus(); };
  }, []);
  return (
    <div className="sfb-owner" role="alertdialog" aria-label={label} aria-describedby={why} ref={box} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onNo(); } }}>
      <p className="sfb-group-note" id={why}>{children}</p>
      <div className="sfb-group-foot sfb-actions">
        <Button kind="danger" onClick={onYes}>{yes}</Button>
        <Button kind="quiet" onClick={onNo}>Cancel</Button>
      </div>
    </div>
  );
}

/** What few forms need, opened from its heading. `set`: something in it has been changed, so it starts open, and its heading says so once it's closed. */
export function Fold({ title, set, children }: { title: string; set?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(!!set);
  return (
    <div className="sfb-section sfb-fold" data-open={open || undefined}>
      <button type="button" className="sfb-group-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><span className="sfb-caret" aria-hidden="true" />{title}{set && !open && <span className="sfb-faint">Changed</span>}</button>
      {open && <div className="sfb-fold-body">{children}</div>}
    </div>
  );
}

/** The rule for when an alert, an email or an app's copy is sent: the same one everywhere it can be set. */
export function SendWhen({ value, onChange, title = "Only send when", description, empty = "Every submission" }: { value: Condition | undefined; onChange: (c: Condition | undefined) => void; title?: string; description?: ReactNode; empty?: string }) {
  const { def } = useLiveForm();
  return (
    <Setting title={title} description={description} wide>
      <ConditionEditor def={def} reads={comparable(def, "end")} value={value} empty={empty} says="Sent when" onChange={onChange} />
    </Setting>
  );
}
/** A use of an app with its rule changed, or taken off. */
export const withWhen = <T extends { when?: Condition | undefined }>(g: T, when: Condition | undefined): T => {
  const { when: _, ...rest } = g;
  return (when ? { ...rest, when } : rest) as T;
};

/** One of several of a kind on this form (a connection's uses, the thank-you emails): whether it's one beside the first, how many there are, and taking them all off. */
export interface Use { extra: boolean; count: number; offAll: () => void }

/**
 * Several of a kind, each with its own settings: the first from its switch, any more from
 * "Another…". Each is told from the rest by its id, so changing one never touches another.
 */
export function Uses<T extends { id: string }>({ uses, another, make, put, offAll, children }: {
  uses: T[];
  /** The button that adds one more; none, and there's no more to add. */
  another?: string;
  /** One more, ready as it is. Left out for an app that has to be set up first: it's added once it is. */
  make?: () => T;
  /** Saves one, in its own place: `was` is the id it had (null for a new one), `next` null to take it off. `ready`: why it can't be saved yet. */
  put: (was: string | null, next: T | null, ready?: string) => void;
  offAll: () => void;
  children: (g: T | undefined, use: Use, onChange: (next: T | null, ready?: string) => void) => ReactNode;
}) {
  // The one being added, by its number: an app that adds itself as it opens (a newsletter, once its
  // list is in) is added once, and not at all when it was taken away before it was.
  const [adding, setAdding] = useState(0);
  const asked = useRef(0), open = useRef(0);
  const add = (n: number) => { open.current = n; setAdding(n); };
  // The first keeps its place on screen as it's switched on; taking it off puts the next there afresh.
  const gone = useRef(0);
  const list: (T | undefined)[] = uses.length ? uses : [undefined];
  const foot = (remove: () => void) => <div className="sfb-group-foot sfb-owner-foot"><button type="button" className="sfb-link sfb-link-danger" onClick={remove}>Remove this one</button></div>;
  return (
    <>
      {list.map((g, i) => (
        <Fragment key={i === 0 ? `first-${gone.current}` : g!.id}>
          {children(g, { extra: i > 0, count: uses.length, offAll }, (next, ready) => put(g?.id ?? null, next, ready))}
          {uses.length > 1 && foot(() => { if (i === 0) gone.current++; put(g!.id, null); })}
        </Fragment>
      ))}
      {adding > 0 && (
        <Fragment key={`adding-${adding}`}>
          {children(undefined, { extra: true, count: uses.length, offAll }, (next, ready) => { if (next && open.current === adding) { add(0); put(null, next, ready); } })}
          {foot(() => add(0))}
        </Fragment>
      )}
      {another && uses.length > 0 && !adding && <div className="sfb-group-foot"><button type="button" className="sfb-link" onClick={() => { if (make) put(null, make()); else add(++asked.current); }}>+ {another}</button></div>}
    </>
  );
}

/** The heading of one of `Uses`: what it is, its plan tag and the switch. Switching off more than one asks first. */
export function UseHead({ use, logo, title, description, plan, label, on, onToggle, again = `${title}, again` }: { use: Use; logo?: string; title: string; description?: ReactNode; plan?: Capability; label: string; on: boolean; onToggle: (on: boolean) => void; /** What one beside the first is called. */ again?: string }) {
  const [asking, setAsking] = useState(false);
  if (use.extra) return <Setting {...(logo ? { logo } : {})} title={again} description="As well as the one above, with its own settings.">{null}</Setting>;
  const toggle = <Toggle label={label} on={on} onChange={(next) => { if (!next && use.count > 1) setAsking(true); else { setAsking(false); onToggle(next); } }} />;
  return (
    <>
      <Setting {...(logo ? { logo } : {})} title={title} description={description} {...(plan ? { tag: <PlanTag c={plan} /> } : {})}>{plan ? <Gate c={plan}>{toggle}</Gate> : toggle}</Setting>
      {asking && use.count > 1 && (
        <AskFirst label={`Switch off all ${use.count}?`} yes={`Switch off all ${use.count}`} onYes={() => { setAsking(false); use.offAll(); }} onNo={() => setAsking(false)}>
          This form has {use.count} of these, each with its own settings. Switching it off removes all {use.count}. To stop only one, use Remove this one under it.
        </AskFirst>
      )}
    </>
  );
}

/** A date and time in the person's own time zone, or none. */
export function DateTime({ label, value, onChange }: { label: string; value: string | undefined; onChange: (iso: string | undefined) => void }) {
  return <input className="sfb-input" type="datetime-local" aria-label={label} value={toLocal(value)} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : undefined)} />;
}

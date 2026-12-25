/** What takes money or a time in Integrations: the Stripe account, discount codes, and the calendar a booking goes in. */
import { appName, formatLocale, type BookingProvider, type Condition, type Coupon, type LiveConfig } from "@seaforms/core";
import { useState, type ReactNode } from "react";
import type { Choice, Connection } from "../../api.ts";
import { comparable, fields } from "../../model.ts";
import { ConditionEditor, firstRow } from "../ConditionEditor.tsx";
import { Button, IconButton, NumberInput, Segmented, Select, Setting, Text, Toggle, TrashIcon } from "../controls.tsx";
import { Grip, Reorder, useRow } from "../drag.tsx";
import { AskFirst, DateTime, useLiveForm, withWho } from "./parts.tsx";

/** Why a list of codes can't be saved yet, in words, or true when it can. */
export function couponProblem(list: Coupon[]): true | string {
  const seen = new Set<string>();
  for (const c of list) {
    if (!c.code) return "Give each code some letters or numbers.";
    if (seen.has(c.code)) return `${c.code} is listed twice.`;
    seen.add(c.code);
    if (!(c.value > 0)) return `Say how much ${c.code} takes off.`;
    if (c.kind === "percent" && c.value > 100) return `${c.code} can’t take off more than 100%.`;
  }
  return true;
}

/** A local date (yyyy-mm-dd) for a date input, from the moment a code stops working. */
const toDay = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function CouponRow({ c, currency, locale, onChange, onRemove }: { c: Coupon; currency: string; locale: string; onChange: (next: Coupon) => void; onRemove: () => void }) {
  const without = (k: "expiresAt" | "maxUses" | "minSubtotal") => { const { [k]: _, ...rest } = c; return rest as Coupon; };
  const money = (n: number) => new Intl.NumberFormat(formatLocale(locale), { style: "currency", currency }).format(n);
  const name = c.code || "New code";
  return (
    <div className="sfb-owner" role="group" aria-label={name}>
      <Setting title="Code" description="What they type. Capitals or not, it’s the same code.">
        <Text ariaLabel="Code" mono value={c.code} placeholder="EARLY10" maxLength={40} autoFocus={!c.code} onChange={(v) => onChange({ ...c, code: v.toUpperCase().replace(/\s+/g, "") })} />
      </Setting>
      <Setting title="Takes off" description={c.kind === "percent" ? "A share of the order, before any charges are added." : `An amount in ${currency}, never more than the order.`}>
        <div className="sfb-amount">
          <Segmented label={`${name}: percent or amount`} value={c.kind} onChange={(kind) => onChange({ ...c, kind, value: kind === "percent" ? Math.min(100, c.value) : c.value })}
            options={[{ value: "percent", label: "%" }, { value: "fixed", label: currency }]} />
          <NumberInput ariaLabel={`${name}: how much off`} min={0} max={c.kind === "percent" ? 100 : undefined} step={c.kind === "percent" ? 1 : 0.5} value={c.value}
            onChange={(n) => onChange({ ...c, value: n ?? 0 })} />
        </div>
      </Setting>
      <Setting title="Last day" description={c.expiresAt ? `Works until the end of ${new Date(c.expiresAt).toLocaleDateString(formatLocale(locale), { day: "numeric", month: "long", year: "numeric" })}.` : "Empty: it keeps working."}>
        <input className="sfb-input" type="date" aria-label={`${name}: last day`} value={toDay(c.expiresAt)}
          onChange={(e) => onChange(e.target.value ? { ...c, expiresAt: new Date(`${e.target.value}T23:59:59`).toISOString() } : without("expiresAt"))} />
      </Setting>
      <Setting title="Uses" description={c.maxUses ? `The first ${c.maxUses} ${c.maxUses === 1 ? "order" : "orders"} can use it.` : "Empty: no limit."}>
        <NumberInput ariaLabel={`${name}: how many uses`} min={1} step={1} placeholder="No limit" value={c.maxUses}
          onChange={(n) => onChange(n && n >= 1 ? { ...c, maxUses: Math.round(n) } : without("maxUses"))} />
      </Setting>
      <Setting title="Smallest order" description={c.minSubtotal ? `Only on orders of ${money(c.minSubtotal)} or more.` : "Empty: any order."}>
        <NumberInput ariaLabel={`${name}: smallest order`} min={0} placeholder="Any" value={c.minSubtotal}
          onChange={(n) => onChange(n && n > 0 ? { ...c, minSubtotal: n } : without("minSubtotal"))} />
      </Setting>
      <div className="sfb-group-foot sfb-owner-foot"><button type="button" className="sfb-link sfb-link-danger" onClick={onRemove}>Delete this code</button></div>
    </div>
  );
}

type Payments = NonNullable<LiveConfig["payments"]>;
const NONE = "__none";

/** The Stripe account payments go into, and whether they're tests. */
export function PaidInto({ stripes, payments, onChange }: { stripes: Connection[]; payments: Payments | undefined; onChange: (next: Payments | undefined) => void }) {
  const chosen = stripes.find((c) => c.id === payments?.connectionId);
  // Connected in Stripe's own test mode: it only ever takes test payments, so there's nothing to switch.
  const onlyTests = !!chosen?.testMode;
  const setTest = (on: boolean) => { const { testMode: _, ...rest } = payments!; onChange(on ? { ...rest, testMode: true } : rest); };
  return (
    <>
      <Setting title="Paid into" description={chosen?.account ? withWho(chosen.account, chosen) : "Pick the account."}>
        <Select label="Stripe account" value={chosen ? chosen.id : ""} placeholder="Choose an account"
          options={[...(payments ? [{ value: NONE, label: "None (takes no payments)" }] : []), ...stripes.map((c) => ({ value: c.id, label: c.name }))]}
          onChange={(connectionId) => onChange(connectionId === NONE ? undefined : { ...payments, provider: "stripe", connectionId })} />
      </Setting>
      {payments && (
        <Setting title="Test mode" description={onlyTests ? "This Stripe account is in test mode." : payments.testMode ? "Payments are tests." : undefined}>
          <Toggle label="Test mode" on={onlyTests || !!payments.testMode} disabled={onlyTests} onChange={setTest} />
        </Setting>
      )}
    </>
  );
}

type Booking = NonNullable<LiveConfig["booking"]>;
type Route = NonNullable<Booking["routes"]>[number];
const eventOptions = (types: Choice[], current?: string) => [
  ...types.map((t) => ({ value: t.value, label: t.detail ? `${t.label} (${t.detail})` : t.label })),
  ...(current && !types.some((t) => t.value === current) ? [{ value: current, label: "An event type that’s gone", disabled: true }] : []),
];

/**
 * The calendar a booking goes in, its event type, and a different one for some answers. `auto`: what
 * the server books in by itself while none is chosen.
 */
export function BookInto({ cals, live, auto, pick, setPick, types, missing, onChange }: {
  cals: Connection[]; live: Booking | undefined; auto: { connectionId: string; eventType?: string } | undefined;
  /** A calendar picked but not saved yet: it needs an event type too. */ pick: string | null; setPick: (id: string | null) => void;
  types: Choice[] | null | "error"; missing: boolean; onChange: (next: Booking | undefined) => void;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const shown = live ?? auto;
  const picked = cals.find((c) => c.id === (pick ?? shown?.connectionId));
  const name = picked ? appName(picked.provider) : "the calendar";
  const list = Array.isArray(types) ? types : [];
  const routes = live?.routes ?? [];
  const go = (id: string) => {
    setAsking(null);
    if (id === NONE) { setPick(null); onChange(undefined); } else setPick(id === live?.connectionId ? null : id);
  };
  // With one calendar the server finds it by itself; with more, taking this one off leaves nothing to book in.
  const none = cals.length === 1 ? "Worked out for you" : "None";
  const byItself = !live && !!auto && !pick;
  return (
    <>
      {missing && !pick && <p className="sfb-group-note sfb-error" role="alert">Choose which event this form books. Until you do, visitors can’t pick a time.</p>}
      <Setting title="Calendar" description={byItself ? `Seaforms books in ${picked?.account ?? name} because it’s your only calendar and event type. If you add another, you’ll choose here.` : picked?.account ? withWho(picked.account, picked) : "Pick the calendar account."}>
        <Select label="Calendar account" value={byItself ? NONE : picked ? picked.id : ""} placeholder="Choose an account"
          options={[...(live || byItself ? [{ value: NONE, label: none }] : []), ...cals.map((c) => ({ value: c.id, label: c.name === appName(c.provider) ? c.name : `${c.name} (${appName(c.provider)})` }))]}
          onChange={(id) => (routes.length && id !== live?.connectionId ? setAsking(id) : go(id))} />
      </Setting>
      {asking && (
        <AskFirst label="Change the calendar?" yes="Change it" onYes={() => go(asking)} onNo={() => setAsking(null)}>
          {routes.length === 1 ? "One rule under" : `${routes.length} rules under`} Different calls for different people {routes.length === 1 ? "books" : "book"} in this calendar, so changing it removes {routes.length === 1 ? "it" : "them"}.
        </AskFirst>
      )}
      {picked && (
        <Setting title="Event type" description={types === null ? "Loading your event types…" : types === "error" ? `${name} didn’t answer. Open this tab again in a moment.` : list.length ? (pick ? "Choose one to start booking with this account." : "How long a booking is and whose calendar it goes in.") : `This ${name} account has no event types yet. Make one in ${name}.`}>
          <Select label="Event type" value={!pick && shown?.eventType && list.some((t) => t.value === shown.eventType) ? shown.eventType : ""} placeholder="Choose an event type" options={eventOptions(list)}
            onChange={(eventType) => { onChange({ provider: picked.provider as BookingProvider, connectionId: picked.id, eventType, ...(live?.connectionId === picked.id && live.routes ? { routes: live.routes } : {}) }); setPick(null); }} />
        </Setting>
      )}
      {picked?.provider === "calendly" && <p className="sfb-group-note">On Calendly’s free plan, Calendly lets Seaforms book 5 times a day; its paid plans have no such limit. Event types that take a payment in Calendly can’t be booked from a form.</p>}
      {picked && !pick && shown?.eventType && Array.isArray(types) && (
        <Routes routes={routes} types={list} onChange={(next) => {
          const { routes: _, ...rest } = live ?? { provider: picked.provider as BookingProvider, connectionId: picked.id, eventType: shown.eventType! };
          onChange(next.length ? { ...rest, routes: next } : rest);
        }} />
      )}
    </>
  );
}

/** Another event type for some answers, in order: the first that fits is the one booked. */
function Routes({ routes, types, onChange }: { routes: Route[]; types: Choice[]; onChange: (next: Route[]) => void }) {
  const { def } = useLiveForm();
  // Read while they choose a time, so only from what's asked before it.
  const at = [...fields(def)].find((f) => f.type === "booking");
  const reads = at ? comparable(def, { shows: at.key }) : comparable(def, "end");
  const first = firstRow(reads);
  const move = (from: number, to: number) => { const next = [...routes]; next.splice(to, 0, ...next.splice(from, 1)); onChange(next); };
  if (!routes.length && (types.length < 2 || !first)) return null;
  return (
    <div className="sfb-owner" role="group" aria-label="Different calls for different people">
      <Setting title="Different calls for different people" description="Like a longer call for a bigger job. The first that fits is booked, and everyone else gets the one above." wide>
        <div className="sfb-stack">
          <Reorder<{ index: number; name: string }> accepts={() => true} label={(h) => `Moving ${h.name}`} ghost={(h) => <span className="sfb-item-text">{h.name}</span>}
            onDrop={(h, over, place) => { let to = over.index + (place === "after" ? 1 : 0); if (h.index < to) to--; if (to !== h.index) move(h.index, to); }}>
            {routes.map((r, i) => (
              <RouteRow key={i} index={i} name={`rule ${i + 1}`} onMove={(delta) => { const to = Math.max(0, Math.min(routes.length - 1, i + delta)); if (to !== i) move(i, to); return `route:${to}`; }} onRemove={() => onChange(routes.filter((_, n) => n !== i))}>
                <ConditionEditor def={def} reads={reads} value={r.when} needed says="Booked when" onChange={(when) => { if (when) onChange(routes.map((x, n) => (n === i ? { ...r, when } : x))); }} />
                <p className="sfb-said">Books</p>
                <Select label={`Rule ${i + 1} books`} value={r.eventType} options={eventOptions(types, r.eventType)} onChange={(eventType) => onChange(routes.map((x, n) => (n === i ? { ...r, eventType } : x)))} />
              </RouteRow>
            ))}
          </Reorder>
          {first && types.length > 0 && <div><button type="button" className="sfb-link" onClick={() => onChange([...routes, { when: first as Condition, eventType: types[0]!.value }])}>+ Add a rule</button></div>}
        </div>
      </Setting>
    </div>
  );
}

function RouteRow({ index, name, onMove, onRemove, children }: { index: number; name: string; onMove: (delta: -1 | 1) => string; onRemove: () => void; children: ReactNode }) {
  const { bind, handle } = useRow(`route:${index}`, { index, name }, { byGrip: true });
  return (
    <div className="sfb-option sfb-route" role="group" aria-label={`Rule ${index + 1}`} {...bind}>
      <Grip id={`route:${index}`} handle={handle} label={name} onMove={onMove} />
      <div className="sfb-stack">{children}</div>
      <IconButton label={`Remove ${name}`} tone="danger" onClick={onRemove}><TrashIcon /></IconButton>
    </div>
  );
}

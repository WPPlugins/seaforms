/**
 * What the site's plan includes, asked one way across the builder: `usePlan().has("calculations")`,
 * from core's `can` (the same tables the server's publish check and the pricing page read).
 *
 * Features above the plan stay usable, so an owner can try them in the preview. They wear a small
 * plan tag, and trying one opens an upgrade window once: what it does, which plan has it, the plan
 * they're on, and a way to Billing. Update page then says the same.
 */
import { can, capabilities, CAPABILITY_WORDS as WHAT, capabilityName, featuresFirstOn, integrationsFirstOn, isPlan, planFor, planLimits, PLANS, type Capability, type Plan } from "@seaforms/core";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useBuilderRoot } from "./aui/portal.tsx";
import { Button } from "./controls.tsx";

interface PlanState { id: Plan | null; billing?: string; open?: (url: string) => void; ask: (c: Capability | Capability[]) => void; seen: Set<Capability>; payments: boolean }
const Ctx = createContext<PlanState>({ id: null, ask: () => undefined, seen: new Set(), payments: true });

/**
 * The site's plan for everything inside: its tags, gates and the upgrade window. Without a plan,
 * everything is offered. `billing` is the app's Billing page; `open` opens it the host's way (a panel
 * inside a site builder), else a link opens a new tab.
 */
export function PlanProvider({ plan, billing, open, payments = true, children }: { plan?: string; billing?: string; open?: (url: string) => void;
  /** Whether payment questions are offered: the server can connect owners' own Stripe accounts (`stripe` on its connections list). */ payments?: boolean; children: ReactNode }) {
  const [asking, setAsking] = useState<Capability[] | null>(null);
  const seen = useRef(new Set<Capability>());
  const id = plan && isPlan(plan) ? plan : null;
  const ask = useCallback((c: Capability | Capability[]) => setAsking(Array.isArray(c) ? c : [c]), []);
  const value = useMemo(() => ({ id, ask, seen: seen.current, payments, ...(billing ? { billing } : {}), ...(open ? { open } : {}) }), [id, ask, billing, open, payments]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {asking && id && <Upgrade plan={id} wants={asking} onClose={() => setAsking(null)} />}
    </Ctx.Provider>
  );
}

export function usePlan() {
  const p = useContext(Ctx);
  return {
    id: p.id,
    /** Whether the site's plan includes it (no plan known: yes). */
    has: (c: Capability) => !p.id || can(p.id, c),
    /** The plan that first has it. */
    needs: planFor,
    /** Everything the plan includes, beyond integrations. */
    capabilities: p.id ? capabilities(p.id) : null,
    /** Opens the upgrade window for something the plan doesn't have. */
    ask: p.ask,
    /** Where the plan is changed (the app's Billing), when the host knows it. */
    billing: p.billing,
    /** Whether a payment question is offered (until the server can connect Stripe accounts, it isn't). */
    payments: p.payments,
    /** The first time someone tries something above their plan, say so once (they can keep going). */
    tried: (c: Capability) => { if (p.id && !can(p.id, c) && !p.seen.has(c)) { p.seen.add(c); p.ask(c); } },
  };
}

/** The app's Billing with `plan` picked and scrolled to (apps/app's ?plan=). */
export const upgradeHref = (billing: string, plan: Plan) => `${billing}?${new URLSearchParams({ plan })}`;

/**
 * "Upgrade to Pro": to Billing with that plan picked, opened the host's way. Inside the editor it
 * reads Billing from the plan above; elsewhere (the forms list) the caller passes `billing` and `open`.
 * Nothing when there's no way to Billing.
 */
export function UpgradeLink({ to, className = "sfb-button sfb-primary", billing, open }: { to: Plan; className?: string; billing?: string; open?: (url: string) => void }) {
  const p = useContext(Ctx);
  const base = billing ?? p.billing;
  const opens = open ?? p.open;
  if (!base) return null;
  const href = upgradeHref(base, to);
  return <a className={className} href={href} target="_blank" rel="noopener" onClick={opens ? (e) => { e.preventDefault(); opens(href); } : undefined}>Upgrade to {PLANS[to].name}</a>;
}

/** A small plan tag ("Pro") on something above the site's plan; it opens the upgrade window. */
export function PlanTag({ c }: { c: Capability }) {
  const plan = usePlan();
  if (plan.has(c)) return null;
  const need = PLANS[plan.needs(c)].name;
  return (
    <button type="button" className="sfb-plan-tag" data-tip={`${capabilityName(c)} come${capabilityName(c).endsWith("s") ? "" : "s"} with ${need}`} aria-label={`${capabilityName(c)}: ${need} feature. See what ${need} adds`}
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); plan.ask(c); }}>{need}</button>
  );
}

/** The same tag inside something that's already a button (a menu item, an option): the button opens the window. */
export function PlanBadge({ c }: { c: Capability }) {
  const plan = usePlan();
  if (plan.has(c)) return null;
  return <span className="sfb-plan-tag" aria-label={`(${PLANS[plan.needs(c)].name})`}>{PLANS[plan.needs(c)].name}</span>;
}

/**
 * Something above the site's plan, dimmed with its tag. It still works: the first time someone
 * uses it, the upgrade window says it needs a plan to go on the page.
 */
export function Gate({ c, children }: { c: Capability; children: ReactNode }) {
  const plan = usePlan();
  if (plan.has(c)) return <>{children}</>;
  return <div className="sfb-gated" onClickCapture={(e) => { if (!(e.target as HTMLElement).closest(".sfb-plan-tag")) plan.tried(c); }}>{children}</div>;
}

const money = (n: number) => `$${n}`;

/** The upgrade window: what they tried, the plan that has it, what else it adds, and the way to Billing. */
function Upgrade({ plan, wants, onClose }: { plan: Plan; wants: Capability[]; onClose: () => void }) {
  const need = wants.map(planFor).reduce((a, b) => (PLANS[b].monthly > PLANS[a].monthly ? b : a));
  const target = PLANS[need];
  const first = WHAT[wants[0]!];
  const others = [...featuresFirstOn(need).filter((f) => !wants.includes(f)).map((f) => WHAT[f]?.name).filter(Boolean) as string[], ...integrationsFirstOn(need).filter((n) => !wants.map(capabilityName).includes(n))];
  const box = useRef<HTMLDivElement>(null);
  const keys = useBuilderRoot();
  useEffect(() => {
    if (!keys) return;
    const was = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("a, button")?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    keys.addEventListener("keydown", key);
    return () => { keys.removeEventListener("keydown", key); was?.focus?.(); };
  }, [onClose, keys]);
  const onlyBadge = wants.length === 1 && wants[0] === "no-badge";
  const title = wants.length > 1 ? `This form needs ${target.name}` : `${first?.name ?? capabilityName(wants[0]!)} ${first?.name.endsWith("s") ? "come" : "comes"} with ${target.name}`;
  return (
    <div className="sfb-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sfb-upgrade" role="dialog" aria-modal="true" aria-labelledby="sfb-upgrade-title" ref={box}>
        <span className="sfb-plan-tag sfb-plan-tag-lg" aria-hidden="true">{target.name}</span>
        <h2 id="sfb-upgrade-title">{title}</h2>
        {wants.length > 1
          ? <ul className="sfb-upgrade-list">{wants.map((c) => <li key={c}><b>{capabilityName(c)}</b>{WHAT[c] ? `: ${WHAT[c]!.what}` : ""}</li>)}</ul>
          : first && <p className="sfb-upgrade-what">{first.what}</p>}
        <p className="sfb-upgrade-price">You’re on {PLANS[plan].name}. {target.name} is <b>{money(target.monthly)} a month</b>, or {money(target.yearly)} a month paid yearly.</p>
        {(() => {
          // Only what changes: a limit that's the same on both plans isn't an addition.
          const now = new Set(planLimits(plan));
          const also = [...others, ...planLimits(need).filter((l) => !now.has(l))];
          return also.length ? <p className="sfb-upgrade-also">Also in {target.name}: {also.join(" · ")}.</p> : null;
        })()}
        <p className="sfb-muted">{onlyBadge ? "Until then, the badge stays on your forms." : `You can keep building with it and see it in the preview. The form needs ${target.name} to go on the page.`}</p>
        <div className="sfb-upgrade-actions">
          <UpgradeLink to={need} />
          <Button onClick={onClose}>{onlyBadge ? "Not now" : "Keep building"}</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * A form's CRM (schema §9.4): HubSpot or Pipedrive, defined once for the builder, the AI tools, the
 * checker and delivery. Each submission finds the person by their email and adds them, or brings
 * them up to date, with the answers mapped to their fields (destinations.ts: `mapping`, a field's id
 * at the CRM and its source). What else it does is in `options`, kept small:
 *
 * - `create`: also a deal (HubSpot and Pipedrive) or a lead (Pipedrive), linked to the person, with
 *   `pipeline` and `stage` for a deal. Its title is their name (or email) and the form's name.
 * - `subscription` (HubSpot): the subscription type a tick subscribes them to.
 * - `account`: the CRM account those ids (pipeline, stage, subscription) were chosen in, stamped by the
 *   server as they're saved (api mgmt/live.ts), never taken from what's sent (account-choices.ts,
 *   one rule for every app whose picks hold only in its own account). Ids are small numbers
 *   that mean something else in another account, so once someone else's account takes the connection
 *   over, nothing is sent until they're chosen again there, or checked there (the builder's Use these).
 *
 * Who's marked subscribed to marketing is the integration's `when`, the one opt-in every kind uses
 * (opt-in.ts): a CRM keeps everyone who sends the form, and marks subscribed only those whose own
 * tick on a box that's really their choice lets them in, decided when they send it. No `when`:
 * nobody is, and what the CRM already says about them is left alone.
 *
 * Every answer and the link to the submission go in a note on the person (and the deal or lead).
 */
import { appName, isCrmApp, type CrmApp } from "./apps.ts";
import type { Issue } from "./check.ts";
import { autoMapping, type Column } from "./destinations.ts";
import { newsletterOptIn } from "./opt-in.ts";
import type { Field, FormDefinition, LiveConfig } from "./schema.ts";
import { fieldsByKey } from "./walk.ts";

export type CrmCreate = "deal" | "lead";
/** What each CRM can add beside the person. */
export const CRM_CREATES: Record<CrmApp, readonly CrmCreate[]> = { hubspot: ["deal"], pipedrive: ["lead", "deal"] };
/** The person's email field at each CRM: what finds them, so a form must send it. */
export const CRM_EMAIL: Record<CrmApp, string> = { hubspot: "email", pipedrive: "email" };
/** The action a CRM's integration is saved with. */
export const CRM_ACTION: Record<CrmApp, string> = { hubspot: "add_contact", pipedrive: "add_person" };

export interface CrmOptions { create?: CrmCreate; pipeline?: string; stage?: string; subscription?: string; account?: string }

/** A CRM integration's options as we read them; anything else in them is ignored. */
export function crmOptions(o: Record<string, unknown>): CrmOptions {
  const str = (v: unknown) => (typeof v === "string" && v.trim() && v.length <= 200 ? v : undefined);
  const create = o.create === "deal" || o.create === "lead" ? o.create : undefined;
  return {
    ...(create ? { create } : {}),
    ...(str(o.pipeline) ? { pipeline: str(o.pipeline)! } : {}), ...(str(o.stage) ? { stage: str(o.stage)! } : {}),
    ...(str(o.subscription) ? { subscription: str(o.subscription)! } : {}),
    ...(str(o.account) ? { account: str(o.account)! } : {}),
  };
}

/**
 * Which of the integration's chosen ids the connection's account has now, read from its lists:
 * the first that's missing, or null when every one is there. `stages` are the chosen pipeline's.
 */
export function missingCrmChoice(o: CrmOptions, has: { pipelines?: string[]; stages?: string[]; subscriptions?: string[] }): "pipeline" | "stage" | "subscription" | null {
  if (o.pipeline && !has.pipelines?.includes(o.pipeline)) return "pipeline";
  if (o.stage && !has.stages?.includes(o.stage)) return "stage";
  if (o.subscription && !has.subscriptions?.includes(o.subscription)) return "subscription";
  return null;
}

type Integration = NonNullable<LiveConfig["integrations"]>[number];

/** What's wrong with one CRM integration, or nothing. One rule for the checker and delivery. */
export function crmProblem(g: Pick<Integration, "provider" | "mapping" | "options" | "when">, def: Pick<FormDefinition, "steps">): { path: string; message: string; severity: "error" | "warning" } | null {
  if (!isCrmApp(g.provider)) return null;
  const nice = appName(g.provider);
  const o = crmOptions(g.options);
  const email = g.mapping.find((m) => m.target === CRM_EMAIL[g.provider as CrmApp]);
  if (!email || !("field" in email.source) || fieldsByKey(def).get(email.source.field)?.type !== "email") return { path: "mapping", severity: "error", message: `${nice} finds each person by their email: choose the form's email question for it.` };
  if (o.create && !CRM_CREATES[g.provider].includes(o.create)) return { path: "options.create", severity: "error", message: `${nice} can't add a ${o.create} here.` };
  if (o.create === "deal" && (!o.pipeline || !o.stage)) return { path: "options.stage", severity: "error", message: `Choose the pipeline and stage for each new deal.` };
  // Whether the opt-in itself is someone's choice is the checker's one rule for every kind (opt-in.ts optInIssues).
  if (g.when && g.provider === "hubspot" && !o.subscription) return { path: "options.subscription", severity: "warning", message: `Choose which HubSpot subscription a tick subscribes them to. Until then nobody is marked subscribed.` };
  return null;
}

/** What the checker says about the form's CRMs. */
export function crmIssues(live: Pick<LiveConfig, "integrations">, def: Pick<FormDefinition, "steps">): Issue[] {
  const out: Issue[] = [];
  live.integrations?.forEach((g, i) => {
    const p = crmProblem(g, def);
    if (p) out.push({ code: "live_reference", severity: p.severity, path: `integrations[${i}].${p.path}`, message: p.message });
  });
  return out;
}

/**
 * A CRM switched on for a form, from what it asks and the CRM's own fields: each question in the field
 * of its name, or the one it's clearly for (autoMapping), and its question about hearing from you as
 * the opt-in (`when`; never a required, terms or privacy box), with nothing else added. One for the
 * builder and the AI tools. `usable`: what the server can check against, as a question only in the
 * draft can't be mapped or be the opt-in yet.
 */
export function crmIntegration(c: { id: string; provider: CrmApp }, def: Pick<FormDefinition, "steps">, fields: Column[], usable: (f: Field) => boolean = () => true): Integration {
  const byKey = fieldsByKey(def);
  const consent = newsletterOptIn(def, usable);
  return {
    id: `${c.provider}_${c.id.slice(-8).toLowerCase()}`, provider: c.provider, connectionId: c.id, action: CRM_ACTION[c.provider],
    ...(consent ? { when: { field: consent.key, op: "eq" as const, value: true } } : {}),
    mapping: autoMapping(def, fields).filter((m) => !("field" in m.source) || (byKey.has(m.source.field) && usable(byKey.get(m.source.field)!))),
    options: {},
  };
}

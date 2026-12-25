// The plans (docs/app.md §6), defined once. The site's pricing page, the server's plan checks
// (check.ts) and the app's Billing all read this, so a number changed here changes everywhere.
// Which plan a workspace is on is its `accounts.plan`, written only by the app's `syncPlan` from
// the workspace's billing sources (below: a Stripe subscription, or a plan grant). Every site of
// the workspace follows it.

/**
 * The plans we sell, in order: the ladder every "upgrade to" prompt, the pricing page, Billing and
 * the AI's guide read. A plan only ever given through a deal goes in LIFETIME_PLAN_IDS instead, so
 * it can never be offered as an upgrade or listed anywhere public.
 */
export const PLAN_IDS = ["free", "starter", "pro", "agency"] as const;
export type Plan = (typeof PLAN_IDS)[number];
/** The sold plans that cost something: what Checkout and Stripe's prices are made for. */
export type PaidPlan = Exclude<Plan, "free">;
/**
 * Plans that are never sold on our pricing page, only given through a lifetime deal (AppSumo, a
 * Stripe one-off): each has its own allowances and borrows a sold plan's `tier` for features.
 * None yet (owner, 3 Dec 2026): the place is here so adding one breaks no upgrade prompt.
 */
export const LIFETIME_PLAN_IDS = [] as const satisfies readonly string[];
export type LifetimePlan = (typeof LIFETIME_PLAN_IDS)[number];
/** Every plan a workspace can be on: the sold ladder, then the lifetime-only plans. */
export type AnyPlan = Plan | LifetimePlan;
export const ALL_PLAN_IDS: readonly AnyPlan[] = [...PLAN_IDS, ...LIFETIME_PLAN_IDS];

export interface PlanInfo {
  id: AnyPlan;
  name: string;
  /** The sold plan whose features this one has (`can`); a sold plan is its own. */
  tier: Plan;
  /** US dollars a month, billed monthly. */
  monthly: number;
  /** US dollars a month, billed yearly (so a year costs 12 times this). */
  yearly: number;
  /** Sites the workspace can have forms on. `null` is unlimited. */
  sites: number | null;
  /**
   * Submissions a month. A soft limit for now (docs/app.md §6): over it, forms keep working and
   * the owner is emailed at 80% and 100%. Partial submissions, spam and tests don't count.
   */
  submissionsPerMonth: number;
  /** How long submissions are kept. `null` is for as long as the workspace exists. */
  historyDays: number | null;
  /** File uploads kept, in bytes. */
  storageBytes: number;
  /**
   * AI messages: each message the person sends our AI (Ask AI in the builder) is one, and so is
   * describing a form for a draft. A month on paid plans, in all on Free (`aiMessagesPer`).
   */
  aiMessages: number;
  /** Whether `aiMessages` is the plan's in all ("ever") or each calendar month. */
  aiMessagesPer: "ever" | "month";
  /** A small "Made with Seaforms" badge beside the form's buttons, linking to us. */
  badge: boolean;
  /**
   * "Powered by Seaforms" at the foot of our own pages (thank-you, error, closed) and of the emails
   * visitors get. Starter removes the badge but keeps this (owner, 21 Nov; #64).
   */
  poweredBy: boolean;
  /** Agency: client logins (members who see only their sites) and white-label emails and app. */
  clientLogins: boolean;
  whiteLabel: boolean;
  /** Agency: any form saved as one of the workspace's own templates, to start new forms from on any site. */
  templates: boolean;
}

const MB = 1024 * 1024;
const GB = 1024 * MB;

/**
 * Submissions older than a plan's history are hidden, and deleted once they're this old (schema
 * §12.8). Upgrading before then brings them back.
 */
export const HIDDEN_DELETED_AFTER_DAYS = 90;

/**
 * When a paid plan ends, the workspace keeps everything as it was for this long: nothing hidden or
 * deleted (owner, 24 Nov). Its owners are emailed when the plan ends and again
 * HISTORY_REMINDER_DAYS before the end (when the end will hide something), and picking a paid plan
 * in that time keeps it all. Then Free's history applies.
 */
export const HISTORY_GRACE_DAYS = 30;
export const HISTORY_REMINDER_DAYS = 7;

export const PLANS: Record<AnyPlan, PlanInfo> = {
  free: { id: "free", tier: "free", name: "Free", monthly: 0, yearly: 0, sites: 1, submissionsPerMonth: 100, historyDays: 30, storageBytes: 100 * MB, aiMessages: 3, aiMessagesPer: "ever", badge: true, poweredBy: true, clientLogins: false, whiteLabel: false, templates: false },
  starter: { id: "starter", tier: "starter", name: "Starter", monthly: 12, yearly: 9, sites: 1, submissionsPerMonth: 1_000, historyDays: null, storageBytes: 5 * GB, aiMessages: 20, aiMessagesPer: "month", badge: false, poweredBy: true, clientLogins: false, whiteLabel: false, templates: false },
  pro: { id: "pro", tier: "pro", name: "Pro", monthly: 19, yearly: 15, sites: 3, submissionsPerMonth: 5_000, historyDays: null, storageBytes: 20 * GB, aiMessages: 60, aiMessagesPer: "month", badge: false, poweredBy: false, clientLogins: false, whiteLabel: false, templates: false },
  agency: { id: "agency", tier: "agency", name: "Agency", monthly: 79, yearly: 63, sites: null, submissionsPerMonth: 25_000, historyDays: null, storageBytes: 100 * GB, aiMessages: 200, aiMessagesPer: "month", badge: false, poweredBy: false, clientLogins: true, whiteLabel: true, templates: true },
};

/**
 * AI messages a workspace can send in any hour, whatever its plan, so a runaway tab or script can't
 * spend a month's in minutes.
 */
export const AI_MESSAGES_PER_HOUR = 60;

const PLAN_RANK: Record<Plan, number> = { free: 0, starter: 1, pro: 2, agency: 3 };
const rankOf = (plan: AnyPlan) => PLAN_RANK[PLANS[plan].tier];

/** Any plan a workspace can be on (sold or lifetime-only). An id the code no longer has isn't one: read it as Free. */
export const isPlan = (value: unknown): value is AnyPlan => typeof value === "string" && (ALL_PLAN_IDS as readonly string[]).includes(value);
/** One of the plans we sell (PLAN_IDS): the only ones offered as an upgrade or listed. */
export const isSoldPlan = (value: unknown): value is Plan => typeof value === "string" && (PLAN_IDS as readonly string[]).includes(value);
/** The sold plans that cost something, in order: Starter, Pro, Agency. */
export const PAID_PLAN_IDS = PLAN_IDS.filter((p): p is PaidPlan => PLANS[p].monthly > 0);
export const isPaidPlan = (value: unknown): value is PaidPlan => (PAID_PLAN_IDS as readonly unknown[]).includes(value);

/** Whether a site on `plan` may use something that needs `needed`. */
export const planIncludes = (plan: AnyPlan, needed: Plan): boolean => rankOf(plan) >= PLAN_RANK[needed];

/** The higher of two sold plans. */
export const higherPlan = (a: Plan, b: Plan): Plan => (PLAN_RANK[a] >= PLAN_RANK[b] ? a : b);

/** The next sold plan up, for "upgrade to" prompts; `null` on Agency (or a plan with Agency's features). */
export const nextPlan = (plan: AnyPlan): Plan | null => PLAN_IDS[rankOf(plan) + 1] ?? null;

/**
 * Whether plan `a` gives at least as much as `b` on everything: features and every allowance. Two
 * plans can each give more than the other (more sites on one, more submissions on the other).
 */
export function covers(a: AnyPlan, b: AnyPlan): boolean {
  const x = PLANS[a], y = PLANS[b];
  const atLeast = (m: number | null, n: number | null) => m === null || (n !== null && m >= n);
  return rankOf(a) >= rankOf(b)
    && atLeast(x.sites, y.sites) && x.submissionsPerMonth >= y.submissionsPerMonth && atLeast(x.historyDays, y.historyDays)
    && x.storageBytes >= y.storageBytes && x.aiMessages >= y.aiMessages && (x.aiMessagesPer === y.aiMessagesPer || x.aiMessagesPer === "month")
    && (!x.badge || y.badge) && (!x.poweredBy || y.poweredBy)
    && (x.clientLogins || !y.clientLogins) && (x.whiteLabel || !y.whiteLabel) && (x.templates || !y.templates);
}

// ── Where a plan comes from: billing sources ─────────────────────────────────
// A plan (what a workspace gets) is apart from how it's paid. A billing source is one way: its
// provider and its interval, in any combination, with its status, dates and the provider's own id.
// Free is no source at all. A Stripe monthly or yearly plan is a row in `subscriptions` (Better
// Auth's Stripe plugin keeps it); every other source is a row in `plan_grants`. Adding a provider
// or an interval fails the build until every switch below has a place for it.

/** Who the plan is paid to or given by. `seaforms`: given by us by hand (our own site, a comp). */
export const BILLING_PROVIDERS = ["stripe", "appsumo", "seaforms"] as const;
export type BillingProvider = (typeof BILLING_PROVIDERS)[number];
export const BILLING_INTERVALS = ["monthly", "yearly", "lifetime"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];
/** `past_due`: a renewal failed and is being retried; the plan is still there. */
export const BILLING_STATUSES = ["running", "past_due", "stopped"] as const;
export type BillingStatus = (typeof BILLING_STATUSES)[number];

export interface BillingSource {
  provider: BillingProvider;
  interval: BillingInterval;
  /** The plan it gives, as stored: an id the code no longer has gives nothing. */
  plan: string;
  status: BillingStatus;
  /** The provider's own id: a Stripe subscription, an AppSumo licence key; null for one Seaforms gave. */
  ref: string | null;
  startedAt: string | null;
  /** When it next renews (a subscription that will). */
  renewsAt: string | null;
  /** When it ends: a subscription set to cancel, a grant given until a date. Null: it doesn't. */
  endsAt: string | null;
}

const unreachable = (x: never): never => { throw new Error(`Not handled: ${String(x)}`); };

/** Whether a source gives its plan now: not stopped, and not past its end. */
export const sourceRunning = (s: Pick<BillingSource, "status" | "endsAt">, now = new Date()): boolean =>
  s.status !== "stopped" && (s.endsAt === null || s.endsAt > now.toISOString());

/** Where the person manages a source: Stripe's billing page, their AppSumo account, or by contacting us. Null: nothing to manage. */
export type ManagedAt = "stripe-portal" | "appsumo" | "contact" | null;
export function managedAt(s: Pick<BillingSource, "provider" | "interval">): ManagedAt {
  switch (s.provider) {
    case "stripe":
      switch (s.interval) {
        case "monthly": case "yearly": return "stripe-portal";
        case "lifetime": return null;   // paid once: nothing renews, the receipt is in their email
        default: return unreachable(s.interval);
      }
    case "appsumo": return "appsumo";
    case "seaforms": return "contact";
    default: return unreachable(s.provider);
  }
}

/** "Billed yearly by card", "Paid once through AppSumo", "Given by Seaforms". */
export function billingLabel(s: Pick<BillingSource, "provider" | "interval">): string {
  const paid = (how: string) => {
    switch (s.interval) {
      case "monthly": return `Billed monthly ${how}`;
      case "yearly": return `Billed yearly ${how}`;
      case "lifetime": return `Paid once ${how}`;
      default: return unreachable(s.interval);
    }
  };
  switch (s.provider) {
    case "stripe": return paid("by card");
    case "appsumo": return paid("through AppSumo");
    case "seaforms": return "Given by Seaforms";
    default: return unreachable(s.provider);
  }
}

/**
 * The plan a workspace is on: the best of its running sources, else Free. Best is the higher
 * features; between two with the same, the one that covers the other; then one that renews over a
 * lifetime, so Billing's Manage points at what they pay for. `via` is the source it came from.
 */
export function effectivePlan(sources: readonly BillingSource[], now = new Date()): { plan: AnyPlan; via: BillingSource | null } {
  let best: { plan: AnyPlan; via: BillingSource } | null = null;
  for (const s of sources) {
    if (!sourceRunning(s, now) || !isPlan(s.plan)) continue;
    const p: AnyPlan = s.plan;
    if (!best) { best = { plan: p, via: s }; continue; }
    const a = rankOf(p), b = rankOf(best.plan);
    const better = a !== b ? a > b
      : covers(p, best.plan) !== covers(best.plan, p) ? covers(p, best.plan)
      : s.interval !== "lifetime" && best.via.interval === "lifetime";
    if (better) best = { plan: p, via: s };
  }
  return best ?? { plan: "free", via: null };
}

// ── What each plan includes ───────────────────────────────────────────────────
// Form features (derived from the form, schema §4.9) and the plan that first includes each.
export const FEATURE_PLAN = {
  steps: "free", logic: "free", checks: "free", priced: "free", payment: "free", coupons: "free",
  files: "starter",
  calculations: "pro", summary: "pro", conversational: "pro", "save-resume": "pro", booking: "pro",
} as const satisfies Record<string, Plan>;

/** Form features as their flags (schema §4.9). */
export type FormFeature = keyof typeof FEATURE_PLAN;

/** Gates on the live config, checked when it's saved (schema §13.2): what a site keeps or runs on the server. */
export const LIVE_PLAN = { partials: "pro" } as const satisfies Record<string, Plan>;

// Integrations by the plan that first includes them (schema §13.2). Free has one newsletter tool.
export const NEWSLETTER_PROVIDERS: ReadonlySet<string> = new Set(["mailchimp", "klaviyo", "kit", "convertkit", "beehiiv", "brevo", "mailerlite", "buttondown", "loops", "resend-audiences"]);
export const STARTER_PROVIDERS: ReadonlySet<string> = new Set(["google-sheets", "google-calendar", "notion", "airtable", "webhook", "zapier", "make", "n8n"]);
export const PRO_PROVIDERS: ReadonlySet<string> = new Set(["hubspot", "salesforce", "pipedrive", "attio", "close", "zoho", "copper", "monday"]);
/** Newsletter tools on Free; every plan above has them all. */
export const FREE_NEWSLETTERS = 1;

// ── Capabilities: what a plan lets a form do, read from the tables above ─────
/**
 * Something a plan may or may not include: a form feature (FEATURE_PLAN), hiding the badge, or an
 * integration by provider ("integration:webhook"). One question everywhere: `can(plan, c)`.
 */
export type Capability = FormFeature | keyof typeof LIVE_PLAN | "no-badge" | `integration:${string}`;

/** The first plan with the workspace's own templates (Agency): what "Upgrade to …" names for them. */
export const TEMPLATES_PLAN: Plan = PLAN_IDS.find((p) => PLANS[p].templates) ?? "agency";

/** The plan that first includes a capability. */
export function planFor(c: Capability): Plan {
  if (c === "no-badge") return PLAN_IDS.find((p) => !PLANS[p].badge) ?? "starter";
  if (c.startsWith("integration:")) {
    const id = c.slice("integration:".length);
    return PRO_PROVIDERS.has(id) ? "pro" : STARTER_PROVIDERS.has(id) ? "starter" : "free";
  }
  if (c in LIVE_PLAN) return LIVE_PLAN[c as keyof typeof LIVE_PLAN];
  return FEATURE_PLAN[c as FormFeature];
}

/** Whether a plan includes a capability. */
export const can = (plan: AnyPlan, c: Capability): boolean => planIncludes(plan, planFor(c));

/**
 * Whether this plan keeps the badge on a form's published page, so taking it off needs a higher one
 * (schema §13.4). Never on WordPress: WordPress.org allows no credit link the owner didn't choose, so
 * there it's anyone's to turn on and off. Publishing and the builder's Settings both ask this.
 */
export const badgeNeedsPlan = (plan: AnyPlan, platform?: string): boolean => platform !== "wordpress" && !can(plan, "no-badge");

/** Everything a plan includes, beyond integrations (each provider is asked with `can`). */
export function capabilities(plan: AnyPlan): Capability[] {
  return [...(Object.keys(FEATURE_PLAN) as FormFeature[]), "no-badge" as const].filter((c) => can(plan, c));
}

/** The form features a plan is the first to include, in the map's order. */
export const featuresFirstOn = (plan: Plan): FormFeature[] => (Object.keys(FEATURE_PLAN) as FormFeature[]).filter((f) => FEATURE_PLAN[f] === plan);

/** What each capability above Free is called and gives, in the owner's words: the builder's upgrade window, the pricing page and the AI. */
export const CAPABILITY_WORDS: Partial<Record<Capability, { name: string; what: string }>> = {
  calculations: { name: "Calculations", what: "Work out prices and numbers from the answers, with GST or tax, a minimum charge and extra lines in the total." },
  summary: { name: "Price summary", what: "An itemised running total of what they’re paying for, beside the form or on its own step." },
  conversational: { name: "One question at a time", what: "The same form as a friendly, one-question-at-a-time chat, keyboard first." },
  "save-resume": { name: "Save and finish later", what: "Visitors can leave part way and pick up where they stopped." },
  booking: { name: "Booking", what: "Visitors pick a time from your Cal.com or Calendly calendar inside the form, booked when they send it." },
  files: { name: "File uploads", what: "Photos, PDFs and documents, attached to each submission." },
  partials: { name: "Partial submissions", what: "The answers of visitors who stop part way are kept, so you can follow up." },
  "no-badge": { name: "Hiding the badge", what: "Switch off the small “Made with Seaforms” link on your forms (or keep it on to help spread the word)." },
  "integration:webhook": { name: "Webhooks", what: "Send each submission to your own tools, or to Zapier, Make or n8n." },
  "integration:google-sheets": { name: "Google Sheets", what: "Each submission adds a row to your own spreadsheet." },
  "integration:google-calendar": { name: "Google Calendar", what: "Each submission adds an event to your calendar, on the day they asked for." },
  "integration:notion": { name: "Notion", what: "Each submission adds a page to your Notion database, with each answer in its property." },
  "integration:airtable": { name: "Airtable", what: "Each submission adds a record to your Airtable table, with uploads as attachments." },
  "integration:hubspot": { name: "HubSpot", what: "Each person who fills in a form becomes a HubSpot contact, or their contact is brought up to date, with a deal if you like." },
  "integration:pipedrive": { name: "Pipedrive", what: "Each person who fills in a form becomes a Pipedrive person, or theirs is brought up to date, with a lead or a deal if you like." },
};

/** The apps a plan is the first to include, by name, in the map's order: the upgrade window's "Also in". */
export const integrationsFirstOn = (plan: Plan): string[] =>
  (Object.keys(CAPABILITY_WORDS) as Capability[]).filter((c) => c.startsWith("integration:") && planFor(c) === plan).map(capabilityName);
export const capabilityName = (c: Capability) => CAPABILITY_WORDS[c]?.name ?? (c.startsWith("integration:") ? c.slice(12) : c);

/** "Pro and up (`summary`)": how the specification marks a gated feature, rewritten from the map by `plansInText`. */
export const planMark = (c: FormFeature | keyof typeof LIVE_PLAN) => `${PLANS[planFor(c)].name} and up (\`${c}\`)`;

/** The table of which plan first includes each form feature, from the map: in the specification (§4.9, §13.2) and the AI's guide. */
export function planTable(): string {
  const rows = PLAN_IDS.map((p) => {
    const first = featuresFirstOn(p).map((f) => `\`${f}\`${CAPABILITY_WORDS[f] ? ` (${CAPABILITY_WORDS[f]!.name})` : ""}`);
    return `| ${PLANS[p].name} | ${first.length ? first.join(", ") : `nothing more: everything in ${PLANS[PLAN_IDS[PLAN_RANK[p] - 1]!].name}`} |`;
  });
  return [
    `Each plan has everything in the plans before it: ${PLAN_IDS.map((p) => PLANS[p].name).join(", then ")}. These are the only form features a plan decides; nothing else in a form depends on the plan.`,
    "",
    "| Plan | Form features it is the first to include |",
    "| --- | --- |",
    ...rows,
  ].join("\n");
}

const MARK = /\b(?:Free|Starter|Pro|Agency) and up \(`([a-z-]+)`\)/g;
/**
 * The specification with its plan table and marks drawn from the map: the text between
 * `<!-- plans -->` and `<!-- /plans -->` becomes `planTable()`, and each "Pro and up (`flag`)"
 * names the flag's plan. `docs/schema.md` is kept in step (a test), and the AI's guide is built from it.
 */
export function plansInText(md: string): string {
  return md
    .replace(/<!-- plans -->[\s\S]*?<!-- \/plans -->/g, `<!-- plans -->\n${planTable()}\n<!-- /plans -->`)
    .replace(MARK, (_m, c: string) => {
      if (!(c in FEATURE_PLAN) && !(c in LIVE_PLAN)) throw new Error(`docs/schema.md marks \`${c}\`, which isn't a gated feature`);
      return planMark(c as FormFeature);
    });
}

/** "1,000 submissions / month" and the like, for the pricing page and Billing. */
export function planLimits(plan: AnyPlan): string[] {
  const p = PLANS[plan];
  const n = (x: number) => x.toLocaleString("en-US");
  return [
    p.sites === null ? "Unlimited sites" : `${p.sites} ${p.sites === 1 ? "site" : "sites"}`,
    `${n(p.submissionsPerMonth)} submissions / month`,
    p.historyDays === null ? "Unlimited history" : `${p.historyDays}-day history`,
  ];
}

// ── The plan cards: what each plan adds, in the owner's words ───────────────
// One list for the pricing page's cards and the app's Billing. Only what's built goes in
// `includes`; what's on the way goes in `soon`, shown apart and marked "Soon".
export interface PlanCard {
  blurb: string;
  /** "Everything in <plan>, plus": the plan below, whose list this one adds to. */
  everythingIn?: Plan;
  includes: string[];
  soon?: string[];
}
/** The form features (and live gates) a plan is first to include, by name, for its card. */
const cardFeatures = (plan: Plan) => [...featuresFirstOn(plan), ...(Object.keys(LIVE_PLAN) as (keyof typeof LIVE_PLAN)[]).filter((g) => LIVE_PLAN[g] === plan && CAPABILITY_WORDS[g])].map(capabilityName);
export const PLAN_CARDS: Record<Plan, PlanCard> = {
  free: {
    blurb: "Everything you need to launch a real form.",
    includes: ["Unlimited forms and steps", "Conditional logic", "Spam protection", "Email alerts", "1 newsletter integration", "Stripe payments, no fees", `${PLANS.free.aiMessages} AI messages`, "Make forms from Claude Code (MCP)"],
  },
  starter: {
    blurb: "For your own site, with no badge on your forms.",
    everythingIn: "free",
    includes: ["No badge on your forms", "All newsletter tools", "Webhooks for Make, n8n and paid Zapier plans", "Google Sheets, Google Calendar, Notion and Airtable", ...cardFeatures("starter"), `${PLANS.starter.aiMessages} AI messages / month`],
  },
  pro: {
    blurb: "For forms that sell, quote and book.",
    everythingIn: "starter",
    includes: [...cardFeatures("pro"), "CRMs: HubSpot and Pipedrive", "Priority email support"],
  },
  agency: {
    blurb: "Every client site, one login.",
    everythingIn: "pro",
    includes: ["Client logins for each site", "Clients see only their own leads", "Shared templates"],
    soon: ["White-label emails and dashboard"],
  },
};

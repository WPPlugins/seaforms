/**
 * The apps a form can send to, by the names people know them by, defined once: the app, the
 * builder, the MCP tools and the server's emails all say these.
 */
export const APP_NAMES: Readonly<Record<string, string>> = {
  google: "Google",
  "google-sheets": "Google Sheets",
  "google-calendar": "Google Calendar",
  notion: "Notion",
  airtable: "Airtable",
  hubspot: "HubSpot",
  pipedrive: "Pipedrive",
  mailchimp: "Mailchimp",
  kit: "Kit",
  klaviyo: "Klaviyo",
  slack: "Slack",
  discord: "Discord",
  teams: "Microsoft Teams",
  webhook: "Webhook",
  zapier: "Zapier",
  "cal-com": "Cal.com",
  calendly: "Calendly",
  stripe: "Stripe",
  webflow: "Webflow",
};

/** An app's name ("Google Sheets"), or its provider id when it has none here. */
export const appName = (provider: string): string => APP_NAMES[provider] ?? provider;

/**
 * The calendars a booking question can take its times from and book in (schema §9.13), in the
 * order they're offered. The question itself names none: which one is the form's live config.
 */
export const BOOKING_PROVIDERS = ["cal-com", "calendly"] as const;
export type BookingProvider = (typeof BOOKING_PROVIDERS)[number];
export const isBookingProvider = (p: unknown): p is BookingProvider => (BOOKING_PROVIDERS as readonly unknown[]).includes(p);

/** The tables a form adds a row, page or record to (schema §9.4): connected by signing in on their page or with a pasted token. */
export const TABLE_APPS = ["notion", "airtable"] as const;
export type TableApp = (typeof TABLE_APPS)[number];
/** The CRMs a form adds or updates a person in (schema §9.4), connected the same way. Later CRMs go here. */
export const CRM_APPS = ["hubspot", "pipedrive"] as const;
export type CrmApp = (typeof CRM_APPS)[number];
export const isCrmApp = (p: unknown): p is CrmApp => (CRM_APPS as readonly unknown[]).includes(p);
/** The apps a table or CRM is written through, each with its own driver on the server (apps.ts `Driver`). */
export const DRIVER_APPS = [...TABLE_APPS, ...CRM_APPS] as const;
export type DriverApp = (typeof DRIVER_APPS)[number];
export const isDriverApp = (p: unknown): p is DriverApp => (DRIVER_APPS as readonly unknown[]).includes(p);
/** The newsletters connected by signing in or with a pasted key the way the apps above are (#210), and delivered as newsletters. */
export const NEWSLETTER_APPS = ["klaviyo"] as const;
/**
 * The apps a connection signs in to on the app's own page or takes a pasted token for, all connected
 * one way (the server's apps-api.ts, apps-connect.ts and apps.ts): the tables, the CRMs and Klaviyo.
 */
export const ACCOUNT_APPS = [...DRIVER_APPS, ...NEWSLETTER_APPS] as const;
export type AccountApp = (typeof ACCOUNT_APPS)[number];
export const isAccountApp = (p: unknown): p is AccountApp => (ACCOUNT_APPS as readonly unknown[]).includes(p);

/**
 * A key or token someone pastes to connect an app, described once: the app's Connections screen
 * and the server's errors and checks read it. A provider connected with a pasted key adds a row
 * here (docs/integrations.md §3).
 */
export interface PastedKey {
  /** What it's called, in a sentence: "API key", "personal access token". */
  key: string;
  /** What its field shows before anything is typed. */
  placeholder: string;
  /** What one key opens. A new key for a connection must open the same one: "Mailchimp account". */
  account: string;
  /** Where it's made, for when one doesn't work. */
  where: string;
  /** What its forms reach through it, for someone connecting their own in its place: "databases", "HubSpot account". */
  reaches?: string;
}
export const PASTED_KEYS: Readonly<Record<string, PastedKey>> = {
  mailchimp: { key: "API key", placeholder: "…-us21", account: "Mailchimp account", where: "Copy it again from Mailchimp: Profile → Extras → API keys." },
  kit: { key: "API key", placeholder: "kit_…", account: "Kit account", where: "Copy it again from Kit: Settings → Developer → API keys (a V4 key)." },
  "cal-com": { key: "API key", placeholder: "cal_live_…", account: "Cal.com account", where: "Copy it again from Cal.com: Settings → Developer → API keys." },
  calendly: {
    key: "personal access token", placeholder: "eyJ…", account: "Calendly account",
    where: "Make a new one in Calendly (Integrations & apps → API and webhooks → Personal access tokens) with the scopes users:read, event_types:read and scheduled_events:write.",
  },
  notion: {
    key: "connection secret", placeholder: "ntn_…", account: "Notion connection",
    where: "Make one in Notion: Settings → Connections → Develop or manage connections → New connection (internal), then copy its secret. Share your database with it too (••• → Connections).",
    reaches: "databases",
  },
  airtable: { key: "personal access token", placeholder: "pat…", account: "Airtable account", where: "Make one at airtable.com/create/tokens with the scopes data.records:write and schema.bases:read, and give it your base.", reaches: "bases" },
  hubspot: {
    key: "service key", placeholder: "pat-…", account: "HubSpot account", reaches: "HubSpot account",
    where: "Make one in HubSpot (Development → Keys → Service keys) with the scopes crm.objects.contacts.read, crm.objects.contacts.write, crm.schemas.contacts.read, crm.objects.deals.read and crm.objects.deals.write, and communication_preferences.read and communication_preferences.write to mark people subscribed. Then copy it.",
  },
  klaviyo: {
    key: "private API key", placeholder: "pk_…", account: "Klaviyo account", reaches: "lists",
    where: "Make one in Klaviyo: Settings → Account → API keys → Create Private API Key, as a Custom Key with Accounts: Read, Lists: Full, Profiles: Full and Subscriptions: Full.",
  },
  pipedrive: { key: "API token", placeholder: "40 letters and numbers", account: "Pipedrive company", reaches: "Pipedrive company", where: "Copy your personal API token from Pipedrive: your account menu → Personal preferences → API." },
};
/** How a provider's pasted key is described, or undefined when it isn't connected with one. */
export const pastedKey = (provider: string): PastedKey | undefined => PASTED_KEYS[provider];

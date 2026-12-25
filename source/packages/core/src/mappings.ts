/**
 * What each app can be sent (schema §9.4), so the checker refuses what would never arrive, in words
 * the owner can act on, instead of it being left out without one. The apps' own rules stay where
 * they're applied (destinations.ts, newsletters.ts, crm.ts): this only says what they take.
 */
import { appName, isDriverApp } from "./apps.ts";
import { CRM_ACTION } from "./crm.ts";
import { propertyOf } from "./newsletters.ts";
import type { LiveConfig } from "./schema.ts";

type Integration = NonNullable<LiveConfig["integrations"]>[number];

/** The one thing Seaforms does at each app, whatever else is asked for. A webhook has no choice to get wrong: it's sent the event. */
export const INTEGRATION_ACTION: Readonly<Record<string, string>> = {
  mailchimp: "subscribe", kit: "subscribe", klaviyo: "subscribe", "google-sheets": "append_row", "google-calendar": "add_event",
  notion: "add_page", airtable: "add_record", ...CRM_ACTION,
};

/** What a newsletter takes about a person. Klaviyo also keeps any answer as a property. */
const PERSON_TARGETS: Readonly<Record<string, readonly string[]>> = {
  mailchimp: ["email", "first_name", "last_name"], kit: ["email", "first_name"], klaviyo: ["email", "first_name", "last_name", "phone_number"],
};

const list = (xs: readonly string[]) => xs.join(", ").replace(/, ([^,]*)$/, " and $1");

/** Why an app would never be sent what a mapping names, or null when it is (or when Seaforms doesn't send to that app). */
export function unsentMapping(provider: string, m: Integration["mapping"][number]): string | null {
  const app = appName(provider);
  if (provider === "google-sheets") return "Google Sheets takes no mapping: every answer goes in the column of its name. Leave the mapping empty.";
  if (provider === "google-calendar") return "Google Calendar takes no mapping: every answer goes in the event's description. Leave the mapping empty.";
  const targets = PERSON_TARGETS[provider];
  if (!targets && !isDriverApp(provider)) return null;
  if (targets && !targets.includes(m.target) && !(provider === "klaviyo" && propertyOf(m.target) !== null)) return `${app} has nowhere to put "${m.target}". It takes ${list(targets)}${provider === "klaviyo" ? ", or property:<name>" : ""}.`;
  const s = m.source;
  if ("field" in s) return null;
  if (targets ? "const" in s : !("const" in s)) return null;
  const what = "const" in s ? "fixed words" : "meta" in s ? `"${s.meta}"` : "variable" in s ? "a calculation" : "pricing" in s ? "a price" : "text with answers in it";
  return `${app} can't be sent ${what} for "${m.target}". It takes ${targets ? "a question's answer or fixed words" : "a question's answer, a detail of the submission (when it came, its link, the page it was sent from), a calculation, a price, or words of your own with answers in them"}.`;
}

/**
 * Who a Slack alert calls, as Slack writes it: everyone in the channel (`channel`), those online
 * (`here`), or one person by their member ID (`U…`, from their Slack profile). Null for anything else,
 * which Slack would show as plain words and tell nobody.
 */
export function slackMention(who: string): string | null {
  const w = who.trim().replace(/^@/, "");
  if (w === "channel" || w === "here") return `<!${w}>`;
  return /^[UW][A-Z0-9]{5,20}$/.test(w) ? `<@${w}>` : null;
}

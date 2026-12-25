/**
 * What an integration's options pick inside the app's own account, defined once for every app whose
 * picks hold only in the account they were chosen in: a CRM's pipeline, stage and subscription
 * (crm.ts), and Klaviyo's list (newsletters.ts). Ids mean something else, or someone else's list, in
 * another account, so once someone else's account takes the connection over, nothing is sent through
 * them until they're chosen again there, or checked there (the builder's Use these).
 *
 * `options.account` is the account they were chosen in, stamped by the server as the live config is
 * saved (api mgmt/live.ts `stampAccounts`), never taken from what's sent.
 */

/** The options each app picks in its own account, by provider. An app of that kind adds itself here. */
const PICKS: Readonly<Record<string, readonly string[]>> = {
  hubspot: ["pipeline", "stage", "subscription"],
  pipedrive: ["pipeline", "stage", "subscription"],
  klaviyo: ["list"],
};

/** What each app's picks are called, for the owner: "pipeline, stage or subscription", "list". */
const WORDS: Readonly<Record<string, string>> = { hubspot: "pipeline, stage or subscription", pipedrive: "pipeline, stage or subscription", klaviyo: "list" };

type Picking = { provider: string; options: Record<string, unknown> };
const id = (v: unknown) => (typeof v === "string" && v.trim() && v.length <= 200 ? v : undefined);

/** Whether this app's options pick anything in its own account. */
export const picksInAccount = (provider: string): boolean => provider in PICKS;
/** What its picks are called, for a warning or a button. */
export const accountPicksWords = (provider: string): string => WORDS[provider] ?? "choices";
/** The ids picked, in order, to tell whether they changed. */
export const accountPicks = (g: Picking): string => JSON.stringify((PICKS[g.provider] ?? []).map((k) => id(g.options[k]) ?? null));
/** Whether anything is picked in the app's own account, so the account it was picked in matters. */
export const pickedInAccount = (g: Picking): boolean => (PICKS[g.provider] ?? []).some((k) => !!id(g.options[k]));
/** The account the picks were made in, as stamped. */
export const pickedAccount = (g: Picking): string | undefined => id(g.options.account);
/** Whether its picks were made in another account than `account`, the connection's now: nothing is sent until they're chosen again. */
export const pickedElsewhere = (g: Picking, account: string | null | undefined): boolean => pickedInAccount(g) && pickedAccount(g) !== (account ?? undefined);

/**
 * Where the server's warning goes when an integration's picks were made in another account than the
 * connection's now (api mgmt/live.ts): the builder finds it there to offer choosing them again.
 */
export const accountPath = (i: number): string => `integrations[${i}].options`;

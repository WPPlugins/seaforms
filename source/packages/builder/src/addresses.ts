/**
 * Keeping a site's addresses current. Its forms only take submissions from the site's own addresses,
 * and a builder site gains them after Seaforms first sees it: a new Framer project has none until its
 * first publish, and any site can get a custom domain or www later (#239). Every address comes from
 * the site builder or the site's owner, never from a visitor.
 */
import type { SeaformsApi, Site } from "./api.ts";

/** The addresses in `found` that `site` doesn't have yet. */
export function newAddresses(site: Pick<Site, "domains">, found: string[]): string[] {
  return [...new Set(found.filter((d) => !site.domains.includes(d)))];
}

/**
 * Adds whatever addresses in `found` the site doesn't have. The server adds them to its list as it is
 * then (`addDomains`), so a change someone made meanwhile, in the app or another panel, is never lost.
 * Given the site as the builder last saw it, nothing is asked of the server when nothing's new to that
 * copy. Resolves with the site as it is now, or null when there was nothing to add. Not for a host
 * that finds sites only by id: there, a new address is asked about when the panel opens, never added
 * quietly.
 */
export async function keepAddresses(api: Pick<SeaformsApi, "updateSite">, site: Site | string, found: string[]): Promise<Site | null> {
  const add = typeof site === "string" ? [...new Set(found)] : newAddresses(site, found);
  if (!add.length) return null;
  return api.updateSite(typeof site === "string" ? site : site.id, { addDomains: add });
}

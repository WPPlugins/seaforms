import { usesCount, type Uses } from "../references.ts";

/**
 * The builder's words for where forms go. In a site builder's editor that's the page on the canvas;
 * in WordPress's admin it's the whole site (a form is stored once, and every page using it shows it).
 * In the Seaforms app ("live") it's publishing: the site builder puts the new version on its pages.
 */
export type Where = "page" | "site" | "live";

export function words(where: Where = "page") {
  if (where === "live") {
    return {
      here: "Published",
      notHere: "Not published yet",
      changes: (n: number) => `${n} ${n === 1 ? "change" : "changes"} not published`,
      improved: "An improved version is ready",
      improvedTitle: "Seaforms has improved how forms are drawn. Open the form in your site builder and press Update page to bring it up to date: same questions, nothing else changes.",
      on: "Published",
      updating: "Publishing…",
      update: "Publish",
      add: "Publish",
      placeHint: "Publish it here, then put it on a page from Seaforms in your site builder.",
    };
  }
  const w = where;
  return {
    here: `On this ${w}`,
    notHere: `Not on this ${w} yet`,
    changes: (n: number) => `${n} ${n === 1 ? "change" : "changes"} not on the ${w}`,
    improved: `An improved version is ready for the ${w}`,
    improvedTitle: `Seaforms has improved how forms are drawn. Update ${w} to bring this one up to date: same questions, nothing else changes.`,
    on: `On the ${w}`,
    updating: `Updating the ${w}…`,
    update: `Update ${w}`,
    add: `Add to ${w}`,
    placeHint: where === "site" ? "Put it on any page with the Seaforms block or its shortcode." : "It goes into the box you select on the page.",
  };
}

/** A checker's message as people read it. Messages no longer carry the spec's section numbers; this goes once useEditor and Live stop calling it (#181). */
export const plain = (message: string) => message.replace(/\s*\(§[\d.]+(?:,\s*§?[\d.]+)*\)/g, "");

/** What still uses something gone or changed: "2 rules and the charge “Rush fee”". Rules are counted; the rest are named, because they're elsewhere. */
export function usesWord(u: Uses): string {
  const parts = [...(u.rules ? [`${u.rules} ${u.rules === 1 ? "rule" : "rules"}`] : []), ...u.named.slice(0, 2)];
  if (u.named.length > 2) parts.push(`${u.named.length - 2} more`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "";
}

/**
 * What an edit says when something still used what it took away or changed: those things stay as
 * they were, marked in red, for the owner to change ("Deleted. 1 rule and the charge “Rush fee”
 * used it and are marked in red. Undo brings it back."). Null when nothing did.
 */
export function leftToChange(done: string, u: Uses, how = "used it"): string | null {
  const n = usesCount(u);
  if (!n) return null;
  const w = usesWord(u);
  return `${done}. ${w.charAt(0).toUpperCase()}${w.slice(1)} ${how} and ${n === 1 ? "is" : "are"} marked in red. Undo brings it back.`;
}

/** What deleting a question says, when anything still used it. */
export const deletedWith = (r: { uses: Uses }) => leftToChange("Deleted", r.uses);

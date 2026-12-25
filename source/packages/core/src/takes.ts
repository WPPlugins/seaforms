/**
 * What a form takes from visitors besides their answers: a payment, a booked time, files. The
 * app's cards show it as icons, read from the form itself, so a card can never say a form takes
 * something it doesn't. They're the same three as its features (§4.9: `payment`, `booking`,
 * `files`), in the order the form asks for them. The server's Forms cards and saved templates
 * (api.md FormOverview) and the MCP tools' template list read it too: one definition everywhere.
 *
 * It reads only the steps and their blocks, so a draft as the server stores it works as it is.
 */
import type { Field, FormDefinition } from "./schema.ts";
import { allFields } from "./walk.ts";

export type Takes = "payment" | "booking" | "files";
const TAKES = new Map<string, Takes>([["payment", "payment"], ["booking", "booking"], ["file", "files"]]);

export function formTakes(def: Pick<FormDefinition, "steps">): Takes[] {
  const out = new Set<Takes>();
  for (const f of allFields(def)) {
    const t = TAKES.get(f.type);
    if (t) out.add(t);
  }
  return [...out];
}

/**
 * Whether a field is a question: something the visitor answers. A hidden field is never asked, and
 * a payment is paying, not answering. The site's template pages, the app's Forms cards, saved
 * templates, the MCP tools and the builder all count questions with this.
 */
const isQuestion = (f: Field): boolean => f.type !== "hidden" && f.type !== "payment";

/** How many questions the form asks, groups' questions included, whether or not they always show. */
export const questionCount = (def: Pick<FormDefinition, "steps">): number => allFields(def).filter(isQuestion).length;

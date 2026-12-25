/**
 * What a file question takes (§4.4, §17): how big one file may be, and which kinds. Written once, so
 * the builder, the checker, the page's hint, the engine and the server all say and allow the same.
 */
import type { Field } from "./schema.ts";

type FileField = Extract<Field, { type: "file" }>;

/** The biggest file any form takes, in MB. Files go through the API Worker; more waits for signed upload links (docs/api.md §11). */
export const FILE_LIMIT_MB = 25;
export const MB = 1024 * 1024;

/** The biggest file this question takes, in MB: its own limit, never more than Seaforms takes. */
export const fileLimitMB = (f: Pick<FileField, "maxSizeMB">): number => Math.min(f.maxSizeMB, FILE_LIMIT_MB);

/** Whether an `accept` entry can match a file at all: ".pdf", "image/*" or "application/pdf". */
export const isFileRule = (entry: string): boolean => /^(\.[^\s/*]+|[^\s/*]+\/(\*|[^\s/*]+))$/.test(entry.trim());

/** Whether a file is one of the kinds in `accept`: ".pdf" (by name), "image/*" (by type family) or "application/pdf" (exact type). */
export function acceptsFile(accept: string[], f: { name: string; type: string }): boolean {
  const name = f.name.toLowerCase();
  const type = f.type.toLowerCase();
  return accept.some((a) => {
    const rule = a.trim().toLowerCase();
    if (rule.startsWith(".")) return name.endsWith(rule);
    if (rule.endsWith("/*")) return type.startsWith(rule.slice(0, -1));
    return type === rule;
  });
}

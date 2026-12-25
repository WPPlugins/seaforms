/**
 * A published form as a file in a site's code: `<slug>.seaforms.json`, the revision's definition as
 * two-space JSON with a newline at the end, and `<slug>.seaforms.d.ts` beside it for its answers'
 * types (`answerTypes`). The app's download, `npx seaforms pull` and the MCP server's get_form_code
 * all write it through here, so the bytes are the same whichever made them and pulling again
 * leaves git alone.
 */
export const FORM_FILE_SUFFIX = ".seaforms.json";
export const TYPES_FILE_SUFFIX = ".seaforms.d.ts";

export interface FormFile {
  /** The file's name: the form's slug and `.seaforms.json`. */
  file: string;
  /** What's in it. */
  text: string;
  /** The name of its types' file, beside it. */
  typesFile: string;
}

/** A form's slug: its file name in a site's code, safe on every file system. */
export const FORM_SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** A slug made from a form's name: "Integration requests" gives integration-requests. */
export function formSlug(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "form";
}

export function formFile(definition: unknown, slug: string): FormFile {
  return { file: `${slug}${FORM_FILE_SUFFIX}`, text: `${JSON.stringify(definition, null, 2)}\n`, typesFile: `${slug}${TYPES_FILE_SUFFIX}` };
}

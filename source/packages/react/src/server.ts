/**
 * @seaforms/react/server: for code that runs while your site builds, never in a browser.
 *
 *   import { Form } from "@seaforms/react";
 *   import { getForm } from "@seaforms/react/server";
 *
 *   const quote = await getForm("frm_7f3kq2m4xa", { apiKey: process.env.SEAFORMS_API_KEY });
 *   <Form schema={quote} />
 *
 * getForm fetches a form's latest published revision with an API key and returns exactly what its
 * file would hold, so whoever edits the form can publish it and the next build has it, with no
 * file to download. The form is still in the page's HTML: nothing is fetched while a visitor's
 * page loads.
 */
import type { FormDefinition } from "@seaforms/core";
import { fetchForm, type GetFormOptions } from "./get-form.ts";

export { SeaformsError, type GetFormFetchInit, type GetFormOptions, type SeaformsErrorCode } from "./get-form.ts";

/**
 * The form `formId`'s latest published revision, exactly as its file holds it, for
 * `<Form schema={…} />`. Throws a SeaformsError, worded for a build log, when it can't be had.
 */
export function getForm<T = FormDefinition>(formId: string, options: GetFormOptions): Promise<T> {
  return fetchForm<T>(formId, options);
}

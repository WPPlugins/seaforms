/**
 * @seaforms/builder: the form builder that runs inside every site builder's panel.
 *
 *   import { Builder, SeaformsApi, panelTokens } from "@seaforms/builder";
 *   import "@seaforms/builder/builder.css";
 *   const api = new SeaformsApi({ base, clientId: "seaforms-webflow", store: panelTokens() });
 *   useEffect(() => api.signOutOnClose(), [api]);
 *   <Builder host={webflowHost} api={api} skin="webflow" templates={…} />
 *
 * The host gives it the site, what's on the page and the site's look, and puts forms on the page.
 * Everything else (editing, logic, saving, publishing) is shared.
 */
export { Builder, FormEditor, type BuilderProps, type FormEditorProps, type Skin, type Template } from "./ui/Builder.tsx";
export type { EditorTab } from "./ui/Editor.tsx";
export type { BuilderHost, EditorHost, Look, PlacedForm, SiteNotice } from "./ui/host.ts";
export { WEBFLOW_REMOVE, webflowSiteSteps } from "./ui/siteScript.ts";
export { keepAddresses } from "./addresses.ts";
export { ApiProblem, SeaformsApi, SignedOut, heldSignIn, panelTokens, type TokenStore, type Tokens } from "./api.ts";
export * from "./model.ts";
export { problems, publishable, saveable, type Problem } from "./problems.ts";
export { changesBetween } from "./changes.ts";
export { KINDS, CONTENT_KINDS, kindOf } from "./catalog.ts";

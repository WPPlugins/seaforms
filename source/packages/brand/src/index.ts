/**
 * Product identity in one place: rename here and every surface follows.
 * The workspace packages keep their @seaforms/* names; visitors never see them.
 */
export const brand = {
  name: "Seaforms",
  domain: "seaforms.io",
  /** Where accounts are made and signed into (an emailed code, or Google). */
  app: "https://app.seaforms.io",
  /** The developer docs: the React package, the CLI, webhooks, the API and the MCP connector. */
  developers: "https://developer.seaforms.io",
  tagline: "Forms that belong to the page",
  twitter: "@seaforms",
  company: "nineteen78 Pty. Ltd.",
  companyUrl: "https://nineteen78.co",
  email: "hello@seaforms.io",
  address: ["Suite 101, 78 Gawler Place", "Adelaide SA 5000, Australia"],
} as const;

export * from "./wordmark.ts";
export { codeThemeDark, codeThemeLight, type CodeTheme } from "./code-theme.ts";

/**
 * The Seaforms app on Zapier (apps/zapier, docs/zapier.md): the one place its link lives. While it's
 * private this is its invite link; once Zapier lists the app it becomes
 * https://zapier.com/apps/seaforms/integrations, which is what `zapierListed` reads.
 */
export const zapierApp = "https://zapier.com/developer/public-invite/251204/9222e8f4d3df699029f86ffce0687f3b/" as string | null;
export const zapierListed = zapierApp?.startsWith("https://zapier.com/apps/") ?? false;
/** Where someone manages the Zaps they made. */
export const zapierZaps = "https://zapier.com/app/zaps";

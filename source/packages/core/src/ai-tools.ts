/**
 * AI tools (the MCP server, docs/mcp.md): what a connected tool can be allowed to do, and how long
 * a connection lasts. One list for both Workers: the app's authorization server and consent page,
 * and the API's tools and sweep.
 */

/** A tool's scopes: the API's own (api.md §7.4), cut to what the tools need (docs/mcp.md §5.1). */
export const AI_TOOL_SCOPES = ["account:read", "forms:read", "forms:write", "submissions:read"] as const;
export type AiToolScope = (typeof AI_TOOL_SCOPES)[number];

/** A connection works for 90 days from its consent at most; then the tool connects again (§5.4). */
export const AI_TOOL_GRANT_DAYS = 90;

/**
 * What the Seaforms app on Zapier asks for, and all it can have (docs/zapier.md): the sites and forms
 * for its dropdowns, and each new submission. It's held to exactly these when it signs in.
 */
export const ZAPIER_SCOPES = ["account:read", "forms:read", "submissions:read"] as const satisfies readonly AiToolScope[];

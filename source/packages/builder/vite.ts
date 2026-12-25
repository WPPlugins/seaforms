// Vite settings every app that bundles the builder uses (the Framer plugin, the Webflow app, the
// WordPress plugin, the web app and the harness): `import { noAssistantCloud } from "@seaforms/builder/vite"`.
import type { Plugin } from "vite";

/**
 * assistant-ui (Ask AI's chat) imports its hosted-cloud client, `assistant-cloud`, from its local
 * runtime, so a bundler keeps it even though we never give it a cloud: a client for
 * assistant-ui's hosted backend with run telemetry and engagement events, taking a user id and an API key.
 * Framer's review read that as analytics sending people's details off (8 Dec 2026). Ask AI talks only
 * to our server, so the package is swapped for a module whose every export refuses to run: nothing of
 * it ships, and if assistant-ui ever reached for it, Ask AI would fail loudly instead of calling out.
 * Each name assistant-ui imports is listed; a new one in an upgrade fails the build (a missing export),
 * so the list can't silently fall behind. The hosts' build checks grep the bundle for the cloud's host.
 */
const CLOUD_EXPORTS = [
  "AssistantCloud",
  "readAnonymousRefreshToken",
  "CloudAPIError",
  "CloudMessagePersistence",
  "CloudRunReporter",
  "CloudEngagementReporter",
  "createFormattedPersistence",
  "createRunTelemetryToolCall",
  "deriveRunOutcome",
  "describeRunError",
  "extractRunTelemetryModelId",
  "normalizeRunTelemetryUsage",
  "truncateRunTelemetryText",
  "extractAISDKRunTelemetry",
];
const STUB = "\0seaforms:no-assistant-cloud";
const stub = [
  `function unavailable() { throw new Error("Seaforms doesn't use assistant-ui's cloud: Ask AI talks only to the Seaforms server."); }`,
  ...CLOUD_EXPORTS.map((name) => `export const ${name} = unavailable;`),
].join("\n");

export function noAssistantCloud(): Plugin {
  const resolveId = (id: string) => (id === "assistant-cloud" || id.startsWith("assistant-cloud/") ? STUB : null);
  const load = (id: string) => (id === STUB ? stub : null);
  return {
    name: "seaforms-no-assistant-cloud",
    enforce: "pre",
    resolveId,
    load,
    // The dev server pre-bundles assistant-ui on its own, outside the plugins above, so the same swap
    // goes there too: the harness and its Ask AI tests run what ships.
    config: () => ({ optimizeDeps: { rolldownOptions: { plugins: [{ name: "seaforms-no-assistant-cloud", resolveId, load }] } } }),
  };
}

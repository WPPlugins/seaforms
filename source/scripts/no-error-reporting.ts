/**
 * Error reporting stays out of everything customers' sites, visitors' browsers and the builder panels
 * load (docs/sentry.md). One list, imported by every check that holds that line:
 *
 * - the import boundary, run as a script (`node scripts/no-error-reporting.ts`, in CI's `verify`
 *   before any build): the SDK may be imported only from the three files that set reporting up,
 *   and only apps/api and apps/app may depend on it;
 * - the build checks, which fail a build that carries it: the Framer plugin
 *   (apps/framer-plugin/scripts/check-build.ts), the Webflow app and its live-site script
 *   (apps/webflow-app/scripts/check.ts), the WordPress plugin's build and both its zips
 *   (apps/wordpress-plugin/scripts/build.ts, zip.ts), and @seaforms/react's packed tarball
 *   (packages/react/scripts/pack-check.ts).
 *
 * Phase 2 (a panel reporting its own crashes) is the owner's call, off for now: if it's ever allowed,
 * that host's check is relaxed on purpose, in the same pull request.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** What a build carrying the error-report SDK, or sending to its service, says somewhere in it. */
export const ERROR_REPORTING = ["@sentry", "sentry.io", "ingest.sentry", "sentry-cdn.com"];

/**
 * Every service that reports on people to someone else: error reporting above, analytics and session
 * recording, and assistant-ui's hosted cloud (its client is swapped out by the builder's
 * noAssistantCloud, after Framer's review read it as analytics with people's details, 8 Dec 2026).
 */
export const THIRD_PARTY_REPORTING = [
  ...ERROR_REPORTING,
  "assistant-api.com", "google-analytics.com", "googletagmanager.com", "segment.io", "segment.com", "posthog.com",
  "mixpanel.com", "amplitude.com", "heapanalytics.com", "hotjar.com", "fullstory.com", "logrocket.com", "clarity.ms", "datadoghq.com",
];

/** Every file under a folder (none when it isn't there). */
export const filesUnder = (dir: string): string[] => {
  let names: string[];
  try { names = readdirSync(dir); } catch { return []; }
  return names.flatMap((f) => (statSync(join(dir, f)).isDirectory() ? filesUnder(join(dir, f)) : [join(dir, f)]));
};

/** "<file> mentions <what>" for each file (or named text) that mentions one of `patterns`. */
export function mentions(files: (string | { name: string; text: string })[], patterns: string[] = ERROR_REPORTING, from = root): string[] {
  return files.flatMap((f) => {
    const { name, text } = typeof f === "string" ? { name: relative(from, f), text: readFileSync(f, "utf8") } : f;
    return patterns.filter((p) => text.includes(p)).map((p) => `${name} mentions ${p}`);
  });
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The only files that may import the SDK: each one sets reporting up for its own Worker or app. */
// (and the app's build config, for the source-map upload plugin, which never goes in what's built).
const ALLOWED = [/^apps\/api\/src\//, /^apps\/app\/worker\//, /^apps\/app\/src\/lib\/error-reports\.ts$/, /^apps\/app\/vite\.config\.ts$/];
/** The only packages that may depend on it. */
const MAY_DEPEND = new Set(["apps/api/package.json", "apps/app/package.json"]);
const SOURCE = /\.(?:[cm]?[jt]sx?|astro|vue|svelte|php)$/;
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']@sentry\//;

/** Every import of the SDK, or dependency on it, outside the files allowed. */
export function boundaryProblems(files: string[]): string[] {
  return files.flatMap((f) => {
    const text = readFileSync(join(root, f), "utf8");
    if (f.endsWith("package.json")) {
      const pkg = JSON.parse(text) as Record<string, Record<string, string> | undefined>;
      const deps = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap((k) => Object.keys(pkg[k] ?? {}));
      return deps.some((d) => d.startsWith("@sentry/")) && !MAY_DEPEND.has(f) ? [`${f} depends on the error-report SDK`] : [];
    }
    if (!SOURCE.test(f) || !IMPORT.test(text)) return [];
    return ALLOWED.some((a) => a.test(f)) ? [] : [`${f} imports the error-report SDK`];
  });
}

if (import.meta.main) {
  // Every file in the repository, tracked or new, that isn't ignored.
  const listed = (await import("node:child_process")).execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
  const files = listed.split("\n").filter((f) => f && (SOURCE.test(f) || f.endsWith("package.json")) && !f.includes("node_modules/"));
  const problems = boundaryProblems(files.filter((f) => { try { return statSync(join(root, f)).isFile(); } catch { return false; } }));
  if (problems.length) {
    console.error(`The error-report SDK may only be imported by apps/api/src, apps/app/worker and apps/app/src/lib/error-reports.ts (docs/sentry.md):\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  console.log(`Checked ${files.length} files: the error-report SDK is imported only where reporting is set up.`);
}

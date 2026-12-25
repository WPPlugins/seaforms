/**
 * Builds what the plugin ships into `build/`:
 *
 *   wake.js     wakes the forms on a page (our form inside, on WordPress's own React: scripts/wp-react.ts)
 *   editor.js   the block in the page editor, on WordPress's own React through `wp.element`
 *   admin.js    the Seaforms admin page; it and editor.js open the builder (src/site.ts)
 *   admin.css   the admin page and the editor's builder layer
 *   draw.js     draws a form's page HTML from the definition the builder hands over, with this
 *               plugin's own renderer (React's server renderer and its own React inside: WordPress
 *               ships neither the renderer nor anything it could share)
 *   builder/    the builder itself (vite.config.ts): builder.js, an ES module, and its chunks, on
 *               WordPress's own React too
 *
 * Everything the plugin runs is here: nothing is loaded from our servers.
 */
import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { mentions, THIRD_PARTY_REPORTING } from "../../../scripts/no-error-reporting.ts";
import { wpReactEsbuild } from "./wp-react.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const common = { bundle: true, minify: true, format: "iife", target: "es2020", platform: "browser", legalComments: "none", logLevel: "warning", metafile: true } as const;
const outputs = await Promise.all([
  build({ ...common, entryPoints: [join(root, "src/wake.ts")], outfile: join(root, "build/wake.js"), jsx: "automatic", plugins: [wpReactEsbuild()], define: { "process.env.NODE_ENV": '"production"' } }),
  build({ ...common, entryPoints: [join(root, "src/editor.tsx")], outfile: join(root, "build/editor.js"), jsx: "transform", jsxFactory: "el", jsxFragment: "Fragment" }),
  build({ ...common, entryPoints: [join(root, "src/admin.ts")], outfile: join(root, "build/admin.js") }),
  build({ ...common, entryPoints: [join(root, "src/draw.ts")], outfile: join(root, "build/draw.js"), jsx: "automatic", loader: { ".css": "text" }, define: { "process.env.NODE_ENV": '"production"' } }),
  build({ ...common, entryPoints: [join(root, "src/admin.css")], outfile: join(root, "build/admin.css") }),
]);
for (const out of outputs) for (const [file, o] of Object.entries(out.metafile.outputs)) console.log(`${file.replace(/^.*?build\//, "build/")}: ${(o.bytes / 1024).toFixed(0)} KB`);

execFileSync("pnpm", ["exec", "vite", "build"], { cwd: root, stdio: "inherit" });
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
const builder = files(join(root, "build/builder"));
console.log(`build/builder/: ${builder.length} files, ${(builder.reduce((n, f) => n + statSync(f).size, 0) / 1024).toFixed(0)} KB (builder.js ${(statSync(join(root, "build/builder/builder.js")).size / 1024).toFixed(0)} KB)`);

// No chunk may import builder.js back. The page asks for it as builder.js?ver=…, and the browser keys a
// module by the address it asked for, so a chunk's `import "../builder.js"` would be another address:
// the builder loaded a second time, two Reacts, and Ask AI (a lazy chunk) blank on opening, as it was in
// the Webflow app (7 Dec 2026). Shared code goes in chunks beside it, which every import reaches by the
// same address even when the site answers builder.js from somewhere else (a redirect to a CDN).
// Nothing that reports to a third party (WordPress.org guideline 8, docs/sentry.md): the builder, the
// wake script and everything else the plugin ships.
const reporting = mentions(files(join(root, "build")), THIRD_PARTY_REPORTING, root);
if (reporting.length) {
  console.error(`The plugin would report to a third party, which WordPress.org refuses and we never do:\n- ${reporting.join("\n- ")}`);
  process.exit(1);
}

// React comes from WordPress (scripts/wp-react.ts): none in anything that runs on WordPress's React. A
// React DOM inside would be a second React on the page, and WordPress.org's Plugin Check refuses it.
// (draw.js only draws HTML as a string: React's server renderer, which WordPress doesn't ship.)
const ownReact = [join(root, "build/wake.js"), ...builder.filter((f) => f.endsWith(".js"))].filter((f) => /__reactFiber\$|react\.transitional\.element|["'`]react\.element["'`]/.test(readFileSync(f, "utf8")));
if (ownReact.length) {
  console.error(`${ownReact.map((f) => relative(root, f)).join(", ")} carr${ownReact.length === 1 ? "ies" : "y"} React of its own: it must come from WordPress (scripts/wp-react.ts)`);
  process.exit(1);
}

const back = builder.filter((f) => f.endsWith(".js") && !f.endsWith("/builder.js") && /["'][^"']*\/builder\.js["']/.test(readFileSync(f, "utf8")));
if (back.length) {
  console.error(`${back.map((f) => relative(root, f)).join(", ")} import${back.length === 1 ? "s" : ""} builder.js back: it would load the builder twice (see scripts/build.ts)`);
  process.exit(1);
}

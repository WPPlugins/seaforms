import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { AtRule, Plugin as PostcssPlugin } from "postcss";
import { defineConfig } from "vite";
import { noAssistantCloud } from "@seaforms/builder/vite";
import { wpReactVite } from "./scripts/wp-react.ts";

/**
 * The builder's own rules, each raised by one ID (`#seaforms-builder`, the box it's drawn in), so they
 * outrank wp-admin's styles for bare elements (`input[type="text"]`, `.wp-core-ui select:focus`),
 * which are unlayered like them and would otherwise win on weight. All by the same amount, so their
 * order among themselves is unchanged. Tailwind's layers are left as they are (src/builder/builder.css
 * lets them show through wp-admin's rules), and so is anything already written for the box.
 */
const BOX = "#seaforms-builder";
const raise = (): PostcssPlugin => ({
  postcssPlugin: "seaforms-raise",
  OnceExit(css) {
    css.walkRules((rule) => {
      for (let p = rule.parent; p && p.type !== "root"; p = p.parent) {
        if (p.type === "atrule" && /^(layer|keyframes|-webkit-keyframes)$/i.test((p as AtRule).name)) return;
      }
      rule.selectors = rule.selectors.map((s) => {
        if (s.includes(BOX)) return s;
        // Nothing of the builder's styles the page itself; one that did would now style nothing.
        if (/^\s*(:root|:host|html|body)\b/.test(s)) throw new Error(`The builder's CSS styles the page (${s}): it can't be raised inside wp-admin.`);
        return `${BOX} ${s}`;
      });
    });
  },
});

/**
 * The builder as the plugin ships it: build/builder/builder.js, an ES module (src/builder/index.tsx)
 * that the admin page and the page editor load from the plugin's own folder when it's opened, and its
 * chunks beside it (Ask AI loads on first use). Relative addresses throughout, since the plugin's
 * folder is wherever the site keeps it. Its styles are inside the module (`?inline`); Tailwind builds
 * the builder's `sf:` utilities (packages/builder/src/ui/tailwind.css). React is WordPress's own, from the
 * `react`, `react-dom` and `react-jsx-runtime` scripts the page loads first (scripts/wp-react.ts).
 * Run by scripts/build.ts.
 */
export default defineConfig({
  base: "./",
  plugins: [wpReactVite(), react(), tailwindcss(), noAssistantCloud()],
  css: { postcss: { plugins: [raise()] } },
  logLevel: "warn",
  build: {
    outDir: "build/builder",
    emptyOutDir: true,
    copyPublicDir: false,
    target: "es2022",
    modulePreload: { polyfill: false },
    // The builder is one app, loaded only when it opens: its size is reported, never a reason to cut it.
    chunkSizeWarningLimit: 4096,
    rollupOptions: {
      input: "src/builder/index.tsx",
      preserveEntrySignatures: "exports-only",
      output: { format: "es", entryFileNames: "builder.js", chunkFileNames: "chunks/[name]-[hash].js", assetFileNames: "assets/[name]-[hash][extname]" },
    },
  },
});

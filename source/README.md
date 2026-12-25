# Seaforms for WordPress: the source

The scripts in `build/` are minified. This folder is their readable source, as it was when this copy
of the plugin was built, and the build that makes them (WordPress.org's guideline 4).

| Built file | Made from |
| --- | --- |
| `build/wake.js` | `apps/wordpress-plugin/src/wake.ts`, with `packages/react` (the form), on WordPress's own React |
| `build/draw.js` | `apps/wordpress-plugin/src/draw.ts`, with `packages/react`, `packages/core` and React's server renderer |
| `build/editor.js` | `apps/wordpress-plugin/src/editor.tsx`, on WordPress's own React (`wp.element`) |
| `build/admin.js`, `build/admin.css` | `apps/wordpress-plugin/src/admin.ts`, `src/admin.css`, `src/site.ts`, `src/measure.ts` |
| `build/builder/` | `apps/wordpress-plugin/src/builder/` with `packages/builder` (the builder app), `packages/core` (and the templates in `packages/core/fixtures/templates`), `packages/react`, `packages/brand` and the libraries in their `package.json`, on WordPress's own React |

`apps/wordpress-plugin/scripts/build.ts` runs esbuild for the first five and Vite
(`apps/wordpress-plugin/vite.config.ts`) for the builder.

## Building it

Node.js 22 or later and pnpm 9:

```sh
cd source
pnpm install --frozen-lockfile
pnpm --filter @seaforms/wordpress-plugin build
```

The plugin's files are then in `apps/wordpress-plugin/build/`, the same as this copy's `build/`
(`pnpm-lock.yaml` holds the exact versions it was built with).

## React comes from WordPress

`build/wake.js` and `build/builder/` carry no React: they run on the one WordPress registers (its
`react`, `react-dom` and `react-jsx-runtime` scripts, which the plugin names as their dependencies,
so WordPress 6.6 or later), through the globals those set (`apps/wordpress-plugin/scripts/wp-react.ts`).
They use only what both React 18.3.1 (WordPress 6.6 to 7.2) and React 19 offer, and the build fails on
anything else. `build/draw.js` draws a form's HTML as a string in wp-admin with React's server renderer,
which WordPress doesn't ship, so it carries that renderer and the React it needs; it never renders
into the page.

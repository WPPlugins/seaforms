/**
 * React from WordPress, never our own copy: the page script (build/wake.js) and the builder
 * (build/builder/) take React from the scripts WordPress registers (`react`, `react-dom`,
 * `react-jsx-runtime`, which the plugin's PHP names as their dependencies), through the globals they
 * set, as WordPress's own dependency extraction does. WordPress.org's Plugin Check refuses a plugin
 * that bundles React (`inlined_react_dom`), and two copies on one page would be twice the download.
 *
 * WordPress registers React 18.3.1 from 6.6 (the first with `react-jsx-runtime`) to 7.2 and its trunk,
 * and will move to React 19. So each module offers only the names both React 18.3.1 and React 19 have:
 * code that imports anything else (`use`, `useActionState`, `render`) fails the build here rather than
 * on someone's site, today or after WordPress's upgrade.
 *
 * build/draw.js is the exception: it draws a form's HTML as a string (react-dom/server, which WordPress
 * doesn't ship) with its own React, touching nothing on the page. What it draws is what React 18 and
 * React 19 both draw for every form (attributes in another order, nothing else), so whichever React
 * WordPress loads wakes it without a change.
 */
import type { Plugin as EsbuildPlugin } from "esbuild";
import type { Plugin as VitePlugin } from "vite";

const REACT = [
  "Children", "Component", "Fragment", "Profiler", "PureComponent", "StrictMode", "Suspense", "cloneElement", "createContext",
  "createElement", "createRef", "forwardRef", "isValidElement", "lazy", "memo", "startTransition", "useCallback", "useContext",
  "useDebugValue", "useDeferredValue", "useEffect", "useId", "useImperativeHandle", "useInsertionEffect", "useLayoutEffect", "useMemo",
  "useReducer", "useRef", "useState", "useSyncExternalStore", "useTransition", "version",
];

/** Each module the code imports, the global WordPress's script sets for it, and what it may take from it. */
export const WP_REACT: Record<string, { global: string; names: string[] }> = {
  react: { global: "React", names: REACT },
  "react-dom": { global: "ReactDOM", names: ["createPortal", "flushSync", "unstable_batchedUpdates", "version"] },
  "react-dom/client": { global: "ReactDOM", names: ["createRoot", "hydrateRoot"] },
  "react/jsx-runtime": { global: "ReactJSXRuntime", names: ["Fragment", "jsx", "jsxs"] },
};

/** The module in place of one of them: WordPress's global, by name. */
export function shim(id: string): string {
  const m = WP_REACT[id]!;
  return `const m = window.${m.global};\nexport default m;\nexport const { ${m.names.join(", ")} } = m;\n`;
}

const FILTER = /^(react|react-dom|react-dom\/client|react\/jsx-runtime)$/;
/** Anything else from React (its server renderer, a development runtime) has no WordPress script. */
const OTHER = /^(react|react-dom)\//;

/** For esbuild (the page script). */
export const wpReactEsbuild = (): EsbuildPlugin => ({
  name: "seaforms-wp-react",
  setup(b) {
    b.onResolve({ filter: FILTER }, (a) => ({ path: a.path, namespace: "wp-react" }));
    b.onResolve({ filter: OTHER }, (a) => ({ errors: [{ text: `${a.path} isn't one WordPress registers: it would bundle React (scripts/wp-react.ts)` }] }));
    b.onLoad({ filter: /.*/, namespace: "wp-react" }, (a) => ({ contents: shim(a.path), loader: "js" }));
  },
});

/** For Vite (the builder, an ES module). */
export const wpReactVite = (): VitePlugin => ({
  name: "seaforms-wp-react",
  enforce: "pre",
  apply: "build",
  resolveId(id) {
    if (FILTER.test(id)) return `\0wp-react:${id}`;
    if (OTHER.test(id)) this.error(`${id} isn't one WordPress registers: it would bundle React (scripts/wp-react.ts)`);
    return null;
  },
  load(id) {
    return id.startsWith("\0wp-react:") ? shim(id.slice("\0wp-react:".length)) : null;
  },
});

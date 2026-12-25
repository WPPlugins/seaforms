// Vite's raw imports: the form's theme, as text, for the preview's shadow root.
declare module "*.css?raw" {
  const css: string;
  export default css;
}
// Vite's glob imports (the templates offered for a new form).
interface ImportMeta {
  glob<T = unknown>(pattern: string, options: { eager: true; import: "default" }): Record<string, T>;
}

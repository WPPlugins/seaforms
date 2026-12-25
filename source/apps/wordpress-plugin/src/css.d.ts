/** Stylesheets imported as text (scripts/build.ts loads .css files as text for build/draw.js). */
declare module "*.css" {
  const text: string;
  export default text;
}

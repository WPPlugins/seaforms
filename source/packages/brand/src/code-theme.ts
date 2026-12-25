/**
 * Seaforms' code colours, as TextMate themes: one for dark surfaces (the developer docs, the
 * marketing site, the app's dark theme) and one for light (the app's light theme). Shiki reads them
 * as they are, and so does Expressive Code. Every colour is from DESIGN.md's palette: sky for
 * keywords (the logo's sea), its lighter partner for functions and attributes, leaf-green strings,
 * star-amber numbers, types and components, poppy tags. No bold or italic anywhere, so a block
 * drawn plain first and coloured a moment later keeps every character where it was.
 */

type Rule = { scope: string[]; settings: { foreground: string } };
export interface CodeTheme {
  name: string;
  type: "dark" | "light";
  colors: Record<string, string>;
  fg: string;
  bg: string;
  tokenColors: Rule[];
}

interface Palette {
  bg: string; fg: string; keyword: string; fn: string; string: string; number: string;
  type: string; tag: string; attr: string; prop: string; punct: string; comment: string;
  added: string; removed: string;
}

function theme(name: string, type: "dark" | "light", p: Palette): CodeTheme {
  const rule = (foreground: string, ...scope: string[]): Rule => ({ scope, settings: { foreground } });
  return {
    name,
    type,
    fg: p.fg,
    bg: p.bg,
    colors: { "editor.background": p.bg, "editor.foreground": p.fg },
    tokenColors: [
      rule(p.fg, "source", "variable", "variable.other", "meta.embedded", "string.unquoted.argument.shell"),
      rule(p.comment, "comment", "punctuation.definition.comment", "string.comment"),
      rule(p.punct, "punctuation", "meta.brace", "keyword.operator", "keyword.operator.assignment", "keyword.operator.type.annotation", "punctuation.separator", "punctuation.terminator", "punctuation.accessor", "meta.tag.metadata.frontmatter.astro", "punctuation.definition.tag"),
      rule(p.keyword, "keyword", "keyword.control", "keyword.operator.new", "keyword.operator.expression", "keyword.operator.logical.python", "keyword.operator.word", "storage", "storage.type", "storage.modifier", "variable.language", "constant.language", "support.type.primitive", "keyword.type"),
      rule(p.string, "string", "string.quoted", "string.template", "punctuation.definition.string", "markup.inline.raw", "string.regexp"),
      rule(p.number, "constant.numeric", "constant.character", "constant.other", "support.constant", "variable.other.constant", "keyword.other.unit"),
      rule(p.type, "entity.name.type", "entity.name.class", "support.type", "support.class", "entity.other.inherited-class", "support.class.component", "entity.name.tag.tsx support.class.component", "entity.name.namespace"),
      rule(p.fn, "entity.name.function", "support.function", "meta.function-call entity.name.function", "variable.function", "entity.name.command", "support.function.builtin.shell", "entity.name.function.call.shell"),
      rule(p.tag, "entity.name.tag", "meta.tag.sgml", "punctuation.definition.tag.begin.html"),
      rule(p.attr, "entity.other.attribute-name", "entity.other.attribute-name.class.css", "entity.other.attribute-name.id.css", "constant.other.option", "variable.parameter.option"),
      rule(p.prop, "support.type.property-name", "support.type.property-name.json", "meta.object-literal.key", "variable.other.property", "variable.other.object.property", "entity.name.tag.yaml", "support.type.property-name.css", "keyword.other.definition.ini", "variable.other.env", "variable.other.assignment.shell"),
      // A terminal session: the prompt in sky, the command plain, what it printed quiet.
      rule(p.keyword, "punctuation.separator.prompt.shell-session"),
      rule(p.punct, "meta.output.shell-session"),
      rule(p.attr, "variable.other.normal.shell", "punctuation.definition.variable.shell"),
      // HTTP and .env files: names like properties, values like strings.
      rule(p.prop, "entity.name.tag.http", "const.language.http", "variable.key.dotenv"),
      rule(p.punct, "keyword.other.http"),
      rule(p.string, "string.other.http", "property.value.dotenv"),
      rule(p.added, "markup.inserted", "punctuation.definition.inserted"),
      rule(p.removed, "markup.deleted", "punctuation.definition.deleted", "invalid"),
      rule(p.keyword, "markup.heading", "entity.name.section"),
    ],
  };
}

/** On ink (#111113): the docs, the marketing site, the app in dark. */
export const codeThemeDark = theme("seaforms-dark", "dark", {
  bg: "#111113", fg: "#d4d4d8",
  keyword: "#38bdf8", fn: "#7dd3fc", string: "#34d399", number: "#fbbf24", type: "#fbbf24",
  tag: "#f87171", attr: "#7dd3fc", prop: "#fafafa", punct: "#a1a1aa", comment: "#8b8b95",
  added: "#34d399", removed: "#f87171",
});

/** On the app's light surfaces (#f1f1f3 and white): each colour at least 4.5:1 there. */
export const codeThemeLight = theme("seaforms-light", "light", {
  bg: "#f1f1f3", fg: "#18181b",
  keyword: "#0369a1", fn: "#0e7490", string: "#157438", number: "#955a06", type: "#955a06",
  tag: "#b91c1c", attr: "#0e7490", prop: "#09090b", punct: "#52525b", comment: "#62626b",
  added: "#157438", removed: "#b91c1c",
});

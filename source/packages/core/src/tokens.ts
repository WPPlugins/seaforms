/**
 * Text tokens (§8) and rich text (§4.8) for everything the server writes: notification and
 * confirmation emails, Slack cards, integration templates and the webhook `labels`.
 *
 * A token's value is always inserted as plain text and escaped for its destination; it's never
 * read as markup or as a link (§8). Formatting uses the form's locale, which is fine here:
 * this is display text, not logic, so it doesn't have to match the browser to the cent.
 */
import { currencyDecimals, OTHER_VALUE } from "./keys.ts";
import { currencyOf } from "./money.ts";
import { formatLocale } from "./region.ts";
import type { Answers, AnswerValue, Evaluation, FileRef, PaymentRef } from "./engine.ts";
import type { Field, FormDefinition } from "./schema.ts";
import { allFields } from "./walk.ts";

/** `{key}`, `{key|fallback}`, and `{{` / `}}` for literal braces. Same grammar as the publish checker. */
export const TOKEN_RE = /\{\{|\}\}|\{([a-z][a-z0-9_]*)(?:\|([^{}]*))?\}/g;

/** Money in minor units, formatted for people: 8250 AUD in en-AU is "$82.50". */
export function formatMoney(minor: number, currency: string, locale: string): string {
  const dp = currencyDecimals(currency);
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: dp, maximumFractionDigits: dp }).format(minor / 10 ** dp);
  } catch {
    return `${(minor / 10 ** dp).toFixed(dp)} ${currency}`;
  }
}

function formatNumber(n: number, locale: string): string {
  try { return new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(n); } catch { return String(n); }
}

/** A local date (YYYY-MM-DD) in the locale's medium style: "20 Nov 2026" in en-AU. */
function formatDate(day: string, locale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  } catch {
    return day;
  }
}

/**
 * A booked time as the visitor saw it: the wall-clock day and time in the ISO string's own offset,
 * which is the time zone the times were shown in. "Thursday 20 November, 9:30 am".
 */
export function formatSlot(iso: string, of: string): string {
  const locale = formatLocale(of);
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!m) return iso;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!));
  const day = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(d);
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(d);
  return `${day}, ${time}`;
}

/** A booked time on the business's clock, naming the zone: for records the owner reads later, wherever the visitor was. */
export function formatSlotIn(iso: string, of: string, timeZone: string): string {
  const locale = formatLocale(of);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const at = (zone: string) => {
    const day = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: zone }).format(d);
    const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: zone }).format(d);
    return `${day}, ${time}`;
  };
  try { return at(timeZone); } catch { return at("UTC"); }   // a form's zone is free text in the schema
}

/** How one answer reads to a person (§8): option labels, dates in the locale, money with its currency. */
export function formatAnswer(f: Field, v: AnswerValue, answers: Answers, def: FormDefinition): string {
  const locale = def.locale;
  switch (f.type) {
    case "choice": {
      const label = (value: string) =>
        value === OTHER_VALUE && f.other
          ? (typeof answers[`${f.key}__other`] === "string" && (answers[`${f.key}__other`] as string).trim()) || f.other.label
          : f.options.find((o) => o.value === value)?.label ?? value;
      return Array.isArray(v) ? (v as string[]).map(label).join(", ") : label(String(v));
    }
    case "checkbox": case "consent": return v === true ? "Yes" : "No";
    case "number": case "quantity": case "rating": return typeof v === "number" ? formatNumber(v, locale) : String(v);
    case "date": return typeof v === "string" ? formatDate(v, locale) : String(v);
    case "file": return Array.isArray(v) ? (v as FileRef[]).map((x) => x.name).join(", ") : "";
    case "payment": { const p = v as PaymentRef; return formatMoney(p.amount, p.currency, locale); }
    case "booking": return formatSlot(typeof v === "string" ? v : (v as { start: string }).start, locale);
    default: return typeof v === "string" ? v : String(v);
  }
}

/** A name's first word: "Sam Taylor" → "Sam". */
export const firstWord = (s: string): string => s.trim().split(/\s+/)[0] ?? "";

/**
 * Every token's value for one evaluated submission, already formatted. Keys that are
 * unanswered or ineffective are absent, so `{key|fallback}` falls back (§8).
 */
export function tokenValues(def: FormDefinition, e: Evaluation): Record<string, string> {
  const out: Record<string, string> = {};
  const answers = e.effective;
  for (const f of allFields(def)) {
    const v = answers[f.key];
    if (v === undefined) continue;
    out[f.key] = formatAnswer(f, v, answers, def);
    // `{name__first}`: a text answer's first word, for a greeting ("Thanks, Sam.").
    if (f.type === "text" && typeof v === "string") { const first = firstWord(v); if (first) out[`${f.key}__first`] = first; }
    const other = answers[`${f.key}__other`];
    if (typeof other === "string") out[`${f.key}__other`] = other;
  }
  for (const v of def.variables ?? []) {
    const raw = e.variables[v.name];
    if (raw === undefined) continue;
    const n = Number(raw);
    out[v.name] = v.format === "money"
      ? formatMoney(Math.round(n * 10 ** currencyDecimals(currencyOf(def))), currencyOf(def), def.locale)
      : v.format === "percent" ? `${formatNumber(n, def.locale)}%` : formatNumber(n, def.locale);
  }
  const p = e.pricing;
  if (p) {
    const money = (minor: number) => formatMoney(minor, p.currency, def.locale);
    out.subtotal = money(p.subtotal);
    out.total = money(p.total);
    if (p.tax !== undefined) out.tax = money(p.tax);
    if (p.deposit !== undefined) out.deposit = money(p.deposit);
    if (p.balance !== undefined) out.balance = money(p.balance);
  }
  return out;
}

/**
 * Display text per answer for the inbox and events (`labels`): only where it reads differently
 * from the stored value, so `{ budget: "$10k–$25k" }` but not `{ name: "Maya Chen" }`.
 */
export function answerLabels(def: FormDefinition, answers: Answers): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of allFields(def)) {
    const v = answers[f.key];
    if (v === undefined) continue;
    const text = formatAnswer(f, v, answers, def);
    if (typeof v === "string" ? text !== v : true) out[f.key] = text;
  }
  return out;
}

const same = (s: string) => s;

/**
 * Fill `{tokens}` in text. `escape` makes each value (or fallback) safe for its destination (§9.4);
 * `escapeLiteral` does the same for the author's own text around the tokens. Each piece is escaped once.
 */
export function fillTokens(text: string, values: Record<string, string>, escape: (s: string) => string = same, escapeLiteral: (s: string) => string = same): string {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(TOKEN_RE)) {
    out += escapeLiteral(text.slice(last, m.index));
    if (m[0] === "{{") out += escapeLiteral("{");
    else if (m[0] === "}}") out += escapeLiteral("}");
    else {
      const v = values[m[1]!];
      const filled = v !== undefined && v !== "" ? v : m[2] ?? "";
      // An empty token takes the comma or space before it, when punctuation or the end comes next:
      // "Thanks, {name}." reads "Thanks." without a name, not "Thanks, ." (§8).
      if (filled === "" && /^(?:$|[.!?,;:)])/.test(text.slice(m.index + m[0].length))) out = out.replace(/[ ,\u00a0]+$/, "");
      out += escape(filled);
    }
    last = m.index + m[0].length;
  }
  return out + escapeLiteral(text.slice(last));
}

// ── Escaping per destination (§9.4) ──────────────────────────────────────────
export const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Slack mrkdwn: `&`, `<` and `>` escaped, which also neutralises `<!channel>`-style mentions. */
export const escapeSlack = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A spreadsheet cell: anything a spreadsheet would run as a formula is prefixed with `'`. */
export const escapeCell = (s: string): string => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

// ── Rich text (§4.8) ─────────────────────────────────────────────────────────
const SAFE_LINK = /^(https:\/\/|mailto:|tel:)/i;

type Inline = { kind: "text"; text: string } | { kind: "strong" | "em"; children: Inline[] } | { kind: "link"; href: string; children: Inline[] } | { kind: "br" };

/** Parse one paragraph's inline markup: links, **bold**, *italic*, line breaks. Tokens stay inside text runs. */
function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const flush = () => { if (text) out.push({ kind: "text", text }); text = ""; };
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const link = /^\[([^\]]*)\]\(([^)\s]*)\)/.exec(rest);
    if (link) { flush(); out.push({ kind: "link", href: link[2]!, children: parseInline(link[1]!) }); i += link[0].length; continue; }
    const strong = /^\*\*(.+?)\*\*/s.exec(rest);
    if (strong) { flush(); out.push({ kind: "strong", children: parseInline(strong[1]!) }); i += strong[0].length; continue; }
    const em = /^\*([^*]+?)\*/s.exec(rest);
    if (em) { flush(); out.push({ kind: "em", children: parseInline(em[1]!) }); i += em[0].length; continue; }
    if (src[i] === "\n") { flush(); out.push({ kind: "br" }); i++; continue; }
    text += src[i];
    i++;
  }
  flush();
  return out;
}

const paragraphs = (src: string) => src.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

/** Rich text as safe HTML for emails: values escaped, only https, mailto and tel links (§4.8). */
export function richTextToHtml(src: string, values: Record<string, string>): string {
  const render = (nodes: Inline[]): string => nodes.map((n) => {
    switch (n.kind) {
      case "text": return fillTokens(n.text, values, escapeHtml, escapeHtml);
      case "br": return "<br>";
      case "strong": return `<strong>${render(n.children)}</strong>`;
      case "em": return `<em>${render(n.children)}</em>`;
      case "link": return SAFE_LINK.test(n.href) ? `<a href="${escapeHtml(n.href)}">${render(n.children)}</a>` : render(n.children);
    }
  }).join("");
  return paragraphs(src).map((p) => `<p>${render(parseInline(p))}</p>`).join("\n");
}

/** Rich text as plain text (the email's text part, Slack, integrations): markup dropped, links as "text (url)". */
export function richTextToPlain(src: string, values: Record<string, string>): string {
  const render = (nodes: Inline[]): string => nodes.map((n) => {
    switch (n.kind) {
      case "text": return fillTokens(n.text, values);
      case "br": return "\n";
      case "strong": case "em": return render(n.children);
      case "link": { const label = render(n.children); return SAFE_LINK.test(n.href) && label !== n.href ? `${label} (${n.href.replace(/^mailto:|^tel:/i, "")})` : label; }
    }
  }).join("");
  return paragraphs(src).map((p) => render(parseInline(p))).join("\n\n");
}

/**
 * Calculations without writing code (#3): a formula as rows ("Bedrooms × 40, + price of Extras"),
 * rounded and kept between a least and a most, turned into the engine's expression text (schema
 * §6.6) and back. Rows are worked out top to bottom, so the text brackets each step:
 * `round(max(100, min(900, ((bedrooms * 40) + price(extras)))), 0)`. Anything written by hand that
 * rows can't show is left as text.
 */
import { parseExpr, type ExprNode } from "@seaforms/core";

export type Op = "+" | "-" | "*" | "/";
export type Source =
  | { kind: "answer"; key: string }   // a number, quantity or rating answer, or another calculation
  | { kind: "price"; key: string }    // what a question adds to the price
  | { kind: "count"; key: string }    // how many were picked, the quantity, or the files
  | { kind: "number"; value: number };
export interface Formula { first: Source; rest: { op: Op; src: Source }[]; round?: number; least?: number; most?: number }

const num = (n: number) => (Number.isFinite(n) ? String(Number(n.toFixed(10))) : "0");
const src = (s: Source) => (s.kind === "number" ? num(s.value) : s.kind === "answer" ? s.key : `${s.kind}(${s.key})`);

/** The expression text for a formula. */
export function toExpr(f: Formula): string {
  let x = src(f.first);
  for (const r of f.rest) x = `(${x} ${r.op} ${src(r.src)})`;
  if (f.rest.length) x = x.slice(1, -1);
  if (f.most !== undefined) x = `min(${num(f.most)}, ${x})`;
  if (f.least !== undefined) x = `max(${num(f.least)}, ${x})`;
  if (f.round !== undefined) x = `round(${x}, ${f.round})`;
  return x;
}

const asSource = (n: ExprNode): Source | null => {
  if (n.kind === "num") return { kind: "number", value: Number(n.value) };
  if (n.kind === "neg" && n.arg.kind === "num") return { kind: "number", value: -Number(n.arg.value) };
  if (n.kind === "ref") return { kind: "answer", key: n.key };
  if (n.kind === "call" && (n.fn === "price" || n.fn === "count") && n.args.length === 1 && n.args[0]!.kind === "ref") return { kind: n.fn, key: n.args[0]!.key };
  return null;
};
const constant = (n: ExprNode): number | null => (n.kind === "num" ? Number(n.value) : n.kind === "neg" && n.arg.kind === "num" ? -Number(n.arg.value) : null);

/** The rows for an expression, or null when it was written some other way. */
export function fromExpr(text: string): Formula | null {
  let n: ExprNode;
  try { n = parseExpr(text); } catch { return null; }
  const out: Partial<Formula> = {};
  if (n.kind === "call" && n.fn === "round" && n.args.length === 2) {
    const dp = constant(n.args[1]!);
    if (dp === null || !Number.isInteger(dp) || dp < 0 || dp > 4) return null;
    out.round = dp; n = n.args[0]!;
  }
  if (n.kind === "call" && n.fn === "max" && n.args.length === 2 && constant(n.args[0]!) !== null) { out.least = constant(n.args[0]!)!; n = n.args[1]!; }
  if (n.kind === "call" && n.fn === "min" && n.args.length === 2 && constant(n.args[0]!) !== null) { out.most = constant(n.args[0]!)!; n = n.args[1]!; }
  const rest: Formula["rest"] = [];
  while (n.kind === "bin") {
    const right = asSource(n.right);
    if (!right) return null;
    rest.unshift({ op: n.op, src: right });
    n = n.left;
  }
  const first = asSource(n);
  if (!first) return null;
  return { first, rest, ...out };
}

/** Prints an expression tree back to text, with only the brackets it needs. */
export function printExpr(n: ExprNode, parent = 0): string {
  switch (n.kind) {
    case "num": return n.value;
    case "ref": return n.key;
    case "str": return `"${n.value}"`;
    case "neg": return `-${printExpr(n.arg, 3)}`;
    case "call": return `${n.fn}(${n.args.map((a) => printExpr(a)).join(", ")})`;
    case "bin": {
      const own = n.op === "+" || n.op === "-" ? 1 : 2;
      // The right side of - and / keeps its brackets: a - (b + c) isn't a - b + c.
      const text = `${printExpr(n.left, own)} ${n.op} ${printExpr(n.right, own + (n.op === "-" || n.op === "/" ? 0.5 : 0))}`;
      return own < parent ? `(${text})` : text;
    }
  }
}

/** An expression with each node passed through `swap` (bottom up); the text unchanged when nothing was. Unreadable text is left alone. */
function rewrite(text: string, swap: (x: ExprNode) => ExprNode | null): string {
  let n: ExprNode;
  try { n = parseExpr(text); } catch { return text; }
  let changed = false;
  const walk = (x: ExprNode): ExprNode => {
    const inner = x.kind === "neg" ? { ...x, arg: walk(x.arg) } : x.kind === "bin" ? { ...x, left: walk(x.left), right: walk(x.right) } : x.kind === "call" ? { ...x, args: x.args.map(walk) } : x;
    const out = swap(inner);
    if (out) { changed = true; return out; }
    return inner;
  };
  const out = walk(n);
  return changed ? printExpr(out) : text;
}

/** The same expression reading `to` wherever it read `from` (a question renamed). */
export const renameInExpr = (text: string, from: string, to: string): string =>
  rewrite(text, (x) => (x.kind === "ref" && x.key === from ? { ...x, key: to } : null));

/** The same expression with `selected(key, "from")` reading `"to"` (an answer's value renamed). */
export const renameOptionInExpr = (text: string, key: string, from: string, to: string): string =>
  rewrite(text, (x) => (x.kind === "call" && x.fn === "selected" && x.args[0]?.kind === "ref" && x.args[0].key === key && x.args[1]?.kind === "str" && x.args[1].value === from
    ? { ...x, args: [x.args[0], { kind: "str", value: to }] } : null));

/**
 * The expression language (§6.6): numbers only, parsed (never eval'd).
 *
 *   expr  = term { ("+" | "-") term }
 *   term  = unary { ("*" | "/") unary }
 *   unary = [ "-" ] atom
 *   atom  = number | key | call | "(" expr ")"
 *
 * This module parses and inspects expressions. Evaluation (fixed-point, §7.7) lives in the engine.
 */

export type ExprNode =
  | { kind: "num"; value: string }                       // kept as written, for exact fixed-point later
  | { kind: "ref"; key: string }                         // a bare key: numeric field or variable
  | { kind: "str"; value: string }                       // only as selected()'s second argument
  | { kind: "neg"; arg: ExprNode }
  | { kind: "bin"; op: "+" | "-" | "*" | "/"; left: ExprNode; right: ExprNode }
  | { kind: "call"; fn: FnName; args: ExprNode[] };

export type FnName = keyof typeof FUNCTIONS;

/**
 * Each function's argument shape: "n" a number expression, "k" a bare key (read by the
 * function, not as a number), "s" a string literal, "c" a condition-like number (≠ 0 is true).
 * A trailing "…" means "any number of the previous kind, at least one".
 */
export const FUNCTIONS = {
  round: ["n", "n?"], floor: ["n"], ceil: ["n"], abs: ["n"],
  min: ["n", "…"], max: ["n", "…"], sum: ["n", "…"],
  price: ["k"], count: ["k"], selected: ["k", "s"], answered: ["k"], days: ["k"],
  if: ["c", "n", "n"],
} as const;

export class ExprError extends Error {
  readonly at: number;
  constructor(message: string, at: number) {
    super(message);
    this.name = "ExprError";
    this.at = at;
  }
}

type Tok = { t: "num" | "id" | "str" | "op" | "(" | ")" | "," | "end"; v: string; at: number };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === " " || c === "\t" || c === "\n") { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+(\.\d+)?|\.\d+)/.exec(src.slice(i));
      if (!m) throw new ExprError(`Bad number`, i);
      out.push({ t: "num", v: m[0], at: i }); i += m[0].length; continue;
    }
    if (/[a-z_]/.test(c)) {
      const m = /^[a-z][a-z0-9_]*/.exec(src.slice(i));
      if (!m) throw new ExprError(`Names start with a letter`, i);
      out.push({ t: "id", v: m[0], at: i }); i += m[0].length; continue;
    }
    if (c === '"') {
      const end = src.indexOf('"', i + 1);
      if (end < 0) throw new ExprError(`Unclosed string`, i);
      out.push({ t: "str", v: src.slice(i + 1, end), at: i }); i = end + 1; continue;
    }
    if ("+-*/".includes(c)) { out.push({ t: "op", v: c, at: i }); i++; continue; }
    if (c === "(" || c === ")" || c === ",") { out.push({ t: c, v: c, at: i }); i++; continue; }
    throw new ExprError(`Unexpected "${c}"`, i);
  }
  out.push({ t: "end", v: "", at: src.length });
  return out;
}

export const MAX_EXPR_LENGTH = 500;
export const MAX_EXPR_DEPTH = 16;

export function parseExpr(src: string): ExprNode {
  if (src.length > MAX_EXPR_LENGTH) throw new ExprError(`Longer than ${MAX_EXPR_LENGTH} characters`, MAX_EXPR_LENGTH);
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p]!;
  const next = () => toks[p++]!;
  const expect = (t: Tok["t"]) => {
    const tok = next();
    if (tok.t !== t) throw new ExprError(tok.t === "end" ? `Expected "${t}" before the end` : `Expected "${t}"`, tok.at);
    return tok;
  };

  function expr(depth: number): ExprNode {
    if (depth > MAX_EXPR_DEPTH) throw new ExprError(`Nested deeper than ${MAX_EXPR_DEPTH}`, peek().at);
    let left = term(depth);
    while (peek().t === "op" && (peek().v === "+" || peek().v === "-")) {
      const op = next().v as "+" | "-";
      left = { kind: "bin", op, left, right: term(depth) };
    }
    return left;
  }
  function term(depth: number): ExprNode {
    let left = unary(depth);
    while (peek().t === "op" && (peek().v === "*" || peek().v === "/")) {
      const op = next().v as "*" | "/";
      left = { kind: "bin", op, left, right: unary(depth) };
    }
    return left;
  }
  function unary(depth: number): ExprNode {
    if (peek().t === "op" && peek().v === "-") { next(); return { kind: "neg", arg: atom(depth) }; }
    return atom(depth);
  }
  function atom(depth: number): ExprNode {
    const tok = next();
    if (tok.t === "num") return { kind: "num", value: tok.v };
    if (tok.t === "str") return { kind: "str", value: tok.v };
    if (tok.t === "(") { const e = expr(depth + 1); expect(")"); return e; }
    if (tok.t === "id") {
      if (peek().t !== "(") return { kind: "ref", key: tok.v };
      if (!(tok.v in FUNCTIONS)) throw new ExprError(`Unknown function "${tok.v}"`, tok.at);
      next();
      const args: ExprNode[] = [];
      if (peek().t !== ")") {
        do { args.push(expr(depth + 1)); } while (peek().t === "," && next());
      }
      expect(")");
      const call: ExprNode = { kind: "call", fn: tok.v as FnName, args };
      checkArity(call, tok.at);
      return call;
    }
    throw new ExprError(tok.t === "end" ? "Ends too early" : `Unexpected "${tok.v}"`, tok.at);
  }

  const result = expr(0);
  if (peek().t !== "end") throw new ExprError(`Unexpected "${peek().v}"`, peek().at);
  noLooseText(result);
  return result;
}

/** Text is only allowed as selected()'s option value; anywhere else it's a mistake. */
function noLooseText(n: ExprNode): void {
  if (n.kind === "str") throw new ExprError(`Text isn't allowed here`, 0);
  if (n.kind === "neg") noLooseText(n.arg);
  if (n.kind === "bin") { noLooseText(n.left); noLooseText(n.right); }
  if (n.kind === "call") n.args.forEach((a, i) => { if (!(a.kind === "str" && (FUNCTIONS[n.fn] as readonly string[])[i] === "s")) noLooseText(a); });
}

function checkArity(call: Extract<ExprNode, { kind: "call" }>, at: number) {
  const shape = FUNCTIONS[call.fn] as readonly string[];
  const variadic = shape.includes("…");
  const required = shape.filter((s) => !s.endsWith("?") && s !== "…").length;
  const maxArgs = variadic ? Infinity : shape.length;
  if (call.args.length < required || call.args.length > maxArgs) {
    throw new ExprError(`${call.fn}() takes ${variadic ? `at least ${required}` : required === maxArgs ? required : `${required} to ${maxArgs}`} argument${maxArgs === 1 ? "" : "s"}`, at);
  }
  call.args.forEach((arg, i) => {
    const kind = shape[Math.min(i, shape.length - 1)] === "…" ? shape[0] : shape[i];
    if (kind === "k" && arg.kind !== "ref") throw new ExprError(`${call.fn}() needs a question name`, at);
    if (kind === "s" && arg.kind !== "str") throw new ExprError(`${call.fn}() needs an option value in quotes`, at);
    if (kind !== "s" && arg.kind === "str") throw new ExprError(`Text isn't allowed here`, at);
  });
}

/** Keys an expression reads: `bare` as numbers, `viaFunction` through price/count/selected/answered/days. */
export function exprRefs(node: ExprNode): { bare: Set<string>; viaFunction: Set<string>; options: { key: string; value: string }[] } {
  const bare = new Set<string>();
  const viaFunction = new Set<string>();
  const options: { key: string; value: string }[] = [];
  const walk = (n: ExprNode): void => {
    switch (n.kind) {
      case "ref": bare.add(n.key); return;
      case "neg": walk(n.arg); return;
      case "bin": walk(n.left); walk(n.right); return;
      case "call": {
        const shape = FUNCTIONS[n.fn] as readonly string[];
        n.args.forEach((a, i) => {
          if (shape[i] === "k" && a.kind === "ref") viaFunction.add(a.key);
          else walk(a);
        });
        if (n.fn === "selected" && n.args[0]?.kind === "ref" && n.args[1]?.kind === "str") options.push({ key: n.args[0].key, value: n.args[1].value });
        return;
      }
      default: return;
    }
  };
  walk(node);
  return { bare, viaFunction, options };
}

/** True when a division's right side could be a literal zero, e.g. "x / 0" (a cheap static check; §14.2 covers the rest). */
export function hasLiteralZeroDivisor(node: ExprNode): boolean {
  if (node.kind === "bin") {
    if (node.op === "/" && node.right.kind === "num" && Number(node.right.value) === 0) return true;
    return hasLiteralZeroDivisor(node.left) || hasLiteralZeroDivisor(node.right);
  }
  if (node.kind === "neg") return hasLiteralZeroDivisor(node.arg);
  if (node.kind === "call") return node.args.some(hasLiteralZeroDivisor);
  return false;
}

/**
 * Stripe.js, loaded from Stripe (it must be: card details never touch the site or our server), only
 * when a visitor reaches a payment. Just the few calls the form makes, typed here so the package
 * needs no Stripe dependency. Payments are direct charges on the owner's own account, so Stripe.js
 * is opened on that account (`stripeAccount`), with the Payment Element in deferred mode: it shows
 * before any payment exists, and checkout creates the payment when they press Pay (schema §11.5).
 */
export const STRIPE_JS = "https://js.stripe.com/v3/";

export interface StripeElement {
  mount(el: HTMLElement): void;
  destroy(): void;
  on(event: "ready" | "loaderror" | "change" | "focus", cb: (e: { error?: { message?: string } }) => void): void;
  /** Puts the keyboard in the first field (https://docs.stripe.com/js/element/other_methods/focus); does nothing on iOS 13+. */
  focus(): void;
}
export interface StripeElements {
  create(type: "payment", options?: Record<string, unknown>): StripeElement;
  update(options: Record<string, unknown>): void;
  submit(): Promise<{ error?: StripeError }>;
}
export interface StripeError { type?: string; code?: string; message?: string }
export interface StripeClient {
  elements(options: Record<string, unknown>): StripeElements;
  confirmPayment(options: { elements: StripeElements; clientSecret: string; confirmParams: { return_url: string; payment_method_data?: { billing_details: { email: string } } }; redirect: "if_required" }):
    Promise<{ error?: StripeError; paymentIntent?: { id: string; status: string } }>;
}
export type StripeFactory = (key: string, options?: { stripeAccount?: string; locale?: string }) => StripeClient;

let loading: Promise<StripeFactory> | null = null;

/** Stripe.js, from the page if it's there already, else from Stripe, once per page. */
export function loadStripeJs(): Promise<StripeFactory> {
  const w = window as unknown as { Stripe?: StripeFactory };
  if (w.Stripe) return Promise.resolve(w.Stripe);
  loading ??= new Promise<StripeFactory>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = STRIPE_JS;
    s.async = true;
    const fail = () => { loading = null; s.remove(); reject(new Error("Stripe.js didn't load")); };
    const timer = setTimeout(fail, 20_000);
    s.onload = () => { clearTimeout(timer); if (w.Stripe) resolve(w.Stripe); else fail(); };
    s.onerror = () => { clearTimeout(timer); fail(); };
    document.head.append(s);
  });
  return loading;
}

/**
 * Stripe's fields dressed like the site's own (CLAUDE.md: "styled from the site's inputs"): one of
 * the form's own text boxes gives the font, size, colours, padding, corners and border; a label
 * gives the label style; the send button gives the accent (Stripe's focus ring and selected tab);
 * an error line gives the error colour. Stripe draws its fields in its own frame, so they're told,
 * not styled by the page's CSS. The site's Google Fonts are passed along so the frame can use them.
 */
export function appearanceFrom(form: HTMLFormElement): { appearance: Record<string, unknown>; fonts: { cssSrc: string }[] } {
  const $ = (sel: string) => form.querySelector<HTMLElement>(sel);
  const style = (el: HTMLElement | null) => (el ? getComputedStyle(el) : null);
  const inputEl = $("[data-sf=input]:not([type=file])") ?? $("[data-sf=coupon-input]") ?? $("[data-sf=textarea]");
  const input = inputEl ? restingBox(inputEl, form) : { ...pick(getComputedStyle(form)), height: 0 };
  const label = style($("[data-sf=label]"));
  const button = style($("[data-sf=button-submit]"));
  const error = style($("[data-sf=error]"));
  const page = getComputedStyle(form);
  // Stripe takes hex, rgb() and hsl() only, so the site's colours (often oklab() or oklch() today, or
  // see-through) are turned into plain rgb, laid over what's behind them.
  const back = backdrop(form);
  const bg = solid(input.backgroundColor) ? rgb(input.backgroundColor, back) : back;
  const variables: Record<string, string> = {
    fontFamily: input.fontFamily || page.fontFamily,
    fontSizeBase: input.fontSize || "16px",
    colorText: rgb(input.color || page.color, bg),
    colorBackground: bg,
    borderRadius: input.borderTopLeftRadius || "6px",
    spacingUnit: "4px",
  };
  if (button && solid(button.backgroundColor)) variables.colorPrimary = rgb(button.backgroundColor, back);
  if (error?.color) variables.colorDanger = rgb(error.color, bg);
  const border = input.borderTopWidth !== "0px" ? `${input.borderTopWidth} ${input.borderTopStyle} ${rgba(input.borderTopColor)}` : "none";
  const shadow = input.boxShadow === "none" ? "none" : input.boxShadow.replace(COLOR, (c) => rgba(c));
  const rules: Record<string, Record<string, string>> = {
    ".Input": { border, boxShadow: shadow, ...boxOf(input) },
    ".Tab": { border, boxShadow: "none" },
    ".Block": { border, boxShadow: "none" },
  };
  if (label) rules[".Label"] = { fontWeight: label.fontWeight, fontSize: label.fontSize, color: rgb(label.color, back), marginBottom: label.marginBottom || "0.375em" };
  // Fonts the site loads from Google: the frame loads them too. Anything else falls back to the family's next font.
  const fonts = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href^="https://fonts.googleapis.com/css"]')].slice(0, 3).map((l) => ({ cssSrc: l.href }));
  return { appearance: { theme: dark(bg) ? "night" : "stripe", labels: "above", variables, rules }, fonts };
}

/** What Stripe is told of the site's text box. */
const BOX = ["fontFamily", "fontSize", "lineHeight", "color", "backgroundColor", "borderTopLeftRadius", "borderTopWidth", "borderTopStyle", "borderTopColor", "borderBottomWidth", "boxShadow", "paddingTop", "paddingRight", "paddingLeft"] as const;
type BoxLook = Record<(typeof BOX)[number], string> & { height: number };
const pick = (cs: CSSStyleDeclaration) => Object.fromEntries(BOX.map((k) => [k, cs[k]])) as Record<(typeof BOX)[number], string>;

/**
 * The site's text box at rest. The box itself may be on a step or screen that isn't showing (then it has
 * no size), in focus or easing out of it, or under the pointer, and none of that is its look. So a fresh
 * copy of its question is read instead, put beside a question that's on screen: never in focus, never
 * under the pointer, with nothing to ease from. The copy is unseen and out of the flow, and taken out
 * again in the same moment, before the page is drawn: nothing shows and nothing moves.
 */
function restingBox(el: HTMLElement, form: HTMLFormElement): BoxLook {
  const onScreen = (e: Element) => e.getClientRects().length > 0;
  const question = el.closest<HTMLElement>("[data-sf=field]") ?? el;
  const host = onScreen(question) ? question.parentElement : [...form.querySelectorAll<HTMLElement>("[data-sf=field]")].find(onScreen)?.parentElement;
  const copy = question.cloneNode(true) as HTMLElement;
  const twin = question === el ? copy : copy.querySelectorAll<HTMLElement>("*")[[...question.querySelectorAll("*")].indexOf(el)];
  if (!host || !twin) return { ...pick(getComputedStyle(el)), height: onScreen(el) ? el.getBoundingClientRect().height : 0 };
  // No ids, names or labels pointing anywhere: for that moment it must not stand in for the real one.
  for (const e of [copy, ...copy.querySelectorAll<HTMLElement>("[id], [name], [for]")]) for (const a of ["id", "name", "for"]) e.removeAttribute(a);
  copy.removeAttribute("hidden");
  copy.setAttribute("aria-hidden", "true");
  copy.style.cssText += ";position:absolute!important;visibility:hidden!important;pointer-events:none!important;inset:0 auto auto 0!important";
  host.append(copy);
  const look = { ...pick(getComputedStyle(twin)), height: twin.getBoundingClientRect().height };
  copy.remove();
  return look;
}

/**
 * The text box's padding and line height, so Stripe's boxes come out the same height as the site's.
 * Many sites set a box's height and pad only its sides: the top and bottom padding is then whatever
 * the height leaves around one line of text.
 */
function boxOf(b: BoxLook): { padding: string; lineHeight: string } {
  const px = (v: string) => parseFloat(v) || 0;
  const line = b.lineHeight === "normal" ? Math.round(px(b.fontSize) * 1.2) : px(b.lineHeight);
  const inner = b.height ? b.height - px(b.borderTopWidth) - px(b.borderBottomWidth) : 0;
  const y = Math.max(px(b.paddingTop), Math.floor((inner - line) / 2));
  return { padding: `${y}px ${b.paddingRight} ${y}px ${b.paddingLeft}`, lineHeight: `${line}px` };
}

/** Any CSS colour function inside a longer value, such as a shadow. */
const COLOR = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|#[0-9a-f]{3,8}\b/gi;
const solid = (c: string | undefined): c is string => !!c && c !== "transparent" && !/^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$/.test(c) && !/\/\s*0\s*\)$/.test(c);

/** The first background behind the form that isn't see-through, as rgb; white if there's none. */
function backdrop(form: HTMLElement): string {
  const layers: string[] = [];
  for (let el: HTMLElement | null = form; el; el = el.parentElement) {
    const c = getComputedStyle(el).backgroundColor;
    if (!solid(c)) continue;
    layers.unshift(c);
    if (rgba(c).startsWith("rgb(")) break;
  }
  return layers.reduce((under, c) => rgb(c, under), "rgb(255, 255, 255)");
}

/** A 1×1 canvas: the browser turns any colour it understands into sRGB for us. */
let pen: CanvasRenderingContext2D | null | undefined;
function pixel(color: string, under?: string): Uint8ClampedArray | null {
  pen ??= (() => { const c = document.createElement("canvas"); c.width = c.height = 1; return c.getContext("2d", { willReadFrequently: true }); })();
  if (!pen) return null;
  pen.clearRect(0, 0, 1, 1);
  if (under) { pen.fillStyle = under; pen.fillRect(0, 0, 1, 1); }
  pen.fillStyle = "rgba(0, 0, 0, 0)";
  pen.fillStyle = color;
  pen.fillRect(0, 0, 1, 1);
  return pen.getImageData(0, 0, 1, 1).data;
}
/** A colour as solid rgb(), laid over `under` when it's see-through. */
function rgb(color: string, under: string): string {
  const d = pixel(color, under);
  return d ? `rgb(${d[0]}, ${d[1]}, ${d[2]})` : color;
}
/** A colour as rgb(), or rgba() when it's see-through. */
function rgba(color: string): string {
  const d = pixel(color);
  if (!d) return color;
  const a = Math.round((d[3]! / 255) * 1000) / 1000;
  return a >= 1 ? `rgb(${d[0]}, ${d[1]}, ${d[2]})` : `rgba(${d[0]}, ${d[1]}, ${d[2]}, ${a})`;
}

/** A background dark enough for Stripe's night theme. */
function dark(color: string): boolean {
  const m = /rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(color);
  if (!m) return false;
  const [r, g, b] = [m[1], m[2], m[3]].map(Number) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
}

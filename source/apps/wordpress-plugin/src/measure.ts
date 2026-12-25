/**
 * How the theme looks where forms go, measured on a real page of the site (its home page, loaded out
 * of sight from the same address): the font and colours of its content, and its own button and text
 * box, drawn there for a moment. Block themes and classic themes alike, since it's the theme's CSS
 * at work. Anything it can't read stays our form's own.
 */
import type { MeasuredLook } from "./site.ts";

const clear = (c: string) => !c || c === "transparent" || /^rgba\(.*,\s*0\)$/.test(c);

/** The first colour behind `el`, looking outward. */
function behind(el: Element | null, win: Window): string | undefined {
  for (; el; el = el.parentElement) {
    const c = win.getComputedStyle(el).backgroundColor;
    if (!clear(c)) return c;
  }
  return undefined;
}

export async function measure(home: string): Promise<MeasuredLook> {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:1200px;height:900px;border:0;visibility:hidden;pointer-events:none";
  frame.src = home;
  document.body.append(frame);
  try {
    await new Promise<void>((done) => { frame.addEventListener("load", () => done(), { once: true }); setTimeout(done, 10_000); });
    const doc = frame.contentDocument;
    const win = frame.contentWindow;
    if (!doc?.body || !win) return {};
    const where = doc.querySelector(".entry-content, .wp-block-post-content, main article, main, #content, article") ?? doc.body;
    const probe = doc.createElement("div");
    probe.innerHTML = '<div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="#">Send</a></div>'
      + '<p><button type="submit">Send</button></p><p><input type="text" placeholder="Name"></p>';
    where.append(probe);
    const css = (el: Element | null, pseudo?: string) => (el ? win.getComputedStyle(el, pseudo) : null);
    const block = css(probe.querySelector(".wp-element-button"));
    const plain = css(probe.querySelector("button"));
    const input = probe.querySelector("input");
    const field = css(input);
    const hint = css(input, "::placeholder");
    const text = css(where);
    // A block theme styles its block buttons; a classic theme its plain buttons.
    const button = block && !clear(block.backgroundColor) ? block : plain && !clear(plain.backgroundColor) ? plain : null;
    const out: MeasuredLook = {};
    if (button) {
      out.accent = button.backgroundColor;
      out.onAccent = button.color;
      out.radius = button.borderTopLeftRadius;
    }
    // A browser's own text box has an inset border; a theme that styles its text boxes changes it.
    if (field && field.borderTopStyle !== "inset") {
      if (!clear(field.backgroundColor)) out.fieldFill = field.backgroundColor;
      if (field.borderTopStyle !== "none" && field.borderTopWidth !== "0px") out.fieldBorder = field.borderTopColor;
      if (hint?.color) out.placeholder = hint.color;
      out.radius = field.borderTopLeftRadius;   // the text boxes' corners (square ones included) set the form's
    } else if (out.radius && parseFloat(out.radius) > 12) {
      out.radius = "12px";   // pill buttons alone would make pill text boxes: a gentle curve instead
    }
    if (text) {
      out.font = text.fontFamily;
      out.color = text.color;
      const bg = behind(where, win);
      if (bg) out.background = bg;
    }
    probe.remove();
    return out;
  } catch {
    return {};
  } finally {
    frame.remove();
  }
}

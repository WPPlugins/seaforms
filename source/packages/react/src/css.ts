/**
 * The only CSS the form always ships: structure, not looks (schema §1, §10.4, §11.8). Fonts,
 * colours, radius and spacing come from the host site, your `classNames`, or the optional
 * `@seaforms/react/theme.css`.
 *
 * Every size is relative to the form's own text, never the page's root size. Layout rules sit
 * inside `:where()` so any class you add wins. The rules that keep the
 * zero-shift and no-JavaScript promises (steps share one grid cell, `hidden` really hides, Next
 * and Send share one slot) are `!important` where they touch a control, so no site or theme rule
 * can break a promise.
 *
 * Zero shift is a page-load promise: nothing moves while the page arrives and the form wakes, and
 * what loads on its own (card fields, the human check) has its room before it shows. What appears
 * because of something the visitor did (an error, a reply to their Send) takes room when it appears;
 * we never keep blank space for it.
 *
 * No child combinator (">") anywhere: some builders escape it inside a <style> (Webflow writes "&gt;",
 * which a stylesheet doesn't decode), and the rule would silently stop working. Each rule is written
 * for our markup instead, where a part has only one possible parent (grid placement only ever applies
 * to a grid's own children anyway).
 */
export const STRUCTURE_CSS = [
  // The form shows once the browser has all of it. A browser may draw a page before the rest of its
  // HTML has arrived; a form drawn half-read would lay out without its later parts (two of three
  // segments, "Ye" of "Yes"), and what's there would move as they arrive. Until the form's last part
  // is read, it takes its room but draws nothing, and its parts never move once they show. A browser
  // without :has() skips this rule and draws the form as it arrives.
  "[data-sf=form]:not(:has([data-sf=status])),[data-sf=form]:not(:has([data-sf=status])) *{visibility:hidden!important}",
  // Steps work like tabs: only the current step (or the ending) takes up room, so the form is as tall as
  // the step the visitor is on. It changes height only when they move between steps, which is their own doing.
  "[data-sf=form] [hidden]{display:none!important}",
  "[data-sf=steps]{display:grid}",
  "[data-sf=steps] [data-sf=step],[data-sf=steps] [data-sf=ending]{grid-area:1/1;min-width:0}",
  "[data-sf=step]:not([data-step-active]):not([data-step-leaving]),[data-sf=ending]:not([data-ending-active]){display:none}",
  // The step being left stays drawn in the same cell while the next slides in over it, then goes.
  "[data-sf=step][data-step-leaving]{pointer-events:none}",
  // One page (§4.1): every step shows, one after another, laid out exactly as without JavaScript, so waking moves nothing.
  "[data-sf=form][data-mode=single] [data-sf=steps]{display:flow-root}",
  "[data-sf=form][data-mode=single] [data-sf=step]+[data-sf=step]{margin-top:var(--sf-step-gap,2.5em)}",
  "[data-sf=ending]:target{display:block}",
  "[data-sf=steps]:has([data-sf=ending]:target) [data-sf=step]{display:none}",
  // Conversational mode (§4.1.1): the same, one question at a time.
  "[data-sf=screens]{display:grid}",
  "[data-sf=screens] [data-sf=screen]{grid-area:1/1;min-width:0}",
  "[data-sf=screen]:not([data-screen-active]){display:none}",
  // Keyboard hints are for keyboards: on touch screens they step aside.
  "@media (pointer:coarse){[data-sf=hint],[data-sf=choice-key]{display:none!important}}",
  // Continue or Send: only the one that applies takes room, at its own width. An answer that makes
  // this the last step swaps them in place; the visitor's own doing, and nothing else moves.
  "[data-sf-slot]{display:inline-flex}",
  "[data-sf-slot] [data-sf-off]:not([data-sf-labels] *){display:none!important}",
  // "Send" and "Sending…" share one cell too, so the button never changes width.
  "[data-sf-labels]{display:inline-grid}",
  "[data-sf-labels] *{grid-area:1/1}",
  "[data-sf-labels] [data-sf-off]{visibility:hidden}",
  // The human check is invisible; it only takes room when Cloudflare asks for a click (schema §11.3).
  "[data-sf-check]{display:block;width:100%;height:0;border:0;overflow:hidden}",
  "[data-sf=human-check][data-state=open] [data-sf-check]{height:70px}",
  // A screen the server's reply brings (the thank-you, a closed form's message) keeps the room the step
  // had, since a page shrinking when a reply lands is a shift the visitor didn't cause; it sits in the
  // middle of that room, so the room reads as the screen's own rather than a gap beneath it.
  "[data-sf-held] :is([data-sf=ending],[data-sf=closed]){align-self:center}",
  // A closed form's message sits in the steps' own space, so nothing moves.
  "[data-sf=steps] [data-sf-in-form]{grid-area:1/1;align-self:start}",
  // An error takes no room until there is one. It only ever appears because of what the visitor just
  // did (left a field, pressed Continue or Send), which Core Web Vitals don't count as a shift, and
  // design systems (GOV.UK, Baymard, NN/g) add the message when it happens rather than keep a blank
  // line under every question. The empty element stays, so aria-describedby always points at it.
  ":is([data-sf=error],[data-sf=check-error]):empty{display:block;height:0!important;min-height:0!important;margin:0!important;padding:0!important}",
  // A message is one tidy block: a site's paragraph spacing (Pico's 20px) would add to it.
  ":is([data-sf=error],[data-sf=check-error]) p{margin:0!important}",
  // Webflow's Designer marks every empty element with `wf-empty` (canvas only) and draws it as a dashed
  // placeholder with 75px of padding: an error slot with no error yet, the human check's box, an empty
  // message box, and the progress bar's segments and fill (spans). Ours are empty on purpose, so on the
  // canvas they look as they do on the live page.
  "[data-sf=form] :is(div,span).wf-empty{padding:0!important;box-shadow:none!important;outline:0!important}",
  "[data-sf=form] textarea.wf-empty{box-shadow:none!important;outline:0!important}",
  "[data-sf=form] :is(div,span).wf-empty::before,[data-sf=form] :is(div,span).wf-empty::after{display:none!important}",
  // The honeypot and the screen-reader announcer are off screen, never display:none.
  "[data-sf=form] [data-sf-hp],[data-sf=status],[data-sf=form] .sf-visually-hidden{position:absolute!important;width:1px!important;height:1px!important;margin:0!important;padding:0!important;overflow:hidden!important;clip-path:inset(50%)!important;white-space:nowrap!important}",
  // Layout defaults: easy to override.
  ":where([data-sf=form]){container-type:inline-size;position:relative}",
  // A tiny reset, scoped to the form: labels on their own line, no stray paragraph margins.
  ":where([data-sf=label],[data-sf=help],[data-sf=step-description]){display:block}",
  ":where([data-sf=error],[data-sf=check-error],[data-sf=progress-text],[data-sf=coupon-result],[data-sf-summary-empty],[data-sf=check-error] p){margin:0}",
  ":where([data-sf=help],[data-sf=step-description]) :where(p){margin:0}",
  // Each step's title under its segment of the bar: one line each, so the bar's height never changes.
  "[data-sf=progress-label]{display:block;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important;min-width:0}",
  ":where([data-sf-progress-labels]){display:grid;grid-template-columns:repeat(var(--sf-steps),minmax(0,1fr));gap:6px}",
  // The thank-you's links to add a booked time to the visitor's calendar.
  // Inline, so they follow the ending's own alignment (a centred thank-you centres them).
  ":where([data-sf=ending-calendar]){margin-inline:-.25em}",
  ":where([data-sf=ending-calendar-link]){display:inline-flex;align-items:center;margin:.25em}",
  // After sending, the progress keeps its space (nothing moves) and reads as complete.
  "[data-sf=form][data-state=done] [data-sf=progress-text]{visibility:hidden!important}",
  // "Carry on from step 3" takes the progress line's place: one line of its text, whatever the site does to buttons.
  "[data-sf-resume]{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
  "[data-sf=resume]{all:unset;display:inline!important;width:auto!important;height:auto!important;min-height:0!important;margin:0!important;padding:0!important;border:0!important;box-shadow:none!important;font:inherit!important;line-height:inherit!important;vertical-align:baseline!important;text-decoration:underline;text-underline-offset:.2em;cursor:pointer}",
  "[data-sf=resume]:focus-visible{outline:2px solid;outline-offset:2px}",
  // Save and finish later: in the button row from the start, its room kept, shown once the server
  // says links are offered, so nothing moves when it appears. Its look is the site's (or theme.css).
  "[data-sf=button-save][data-sf-wait]{visibility:hidden!important}",
  // Its screen sits in the steps' own space, as a closed form's message does.
  ":where([data-sf=save]){display:grid;gap:var(--sf-gap,1.25em);align-content:start}",
  ":where([data-sf=save-title]){margin:0}",
  ":where([data-sf=save-body],[data-sf=save-note]){margin:0}",
  ":where([data-sf=save] [data-sf=nav]){justify-content:flex-start}",
  ":where([data-sf=blocks]){display:grid;grid-template-columns:repeat(6,minmax(0,1fr));column-gap:var(--sf-column-gap,1em);row-gap:var(--sf-gap,1.25em)}",
  ":where([data-sf=blocks] [data-sf-block]){grid-column:span 6;min-width:0}",
  ":where([data-sf=blocks] [data-sf-block][data-width=half]){grid-column:span 3}",
  ":where([data-sf=blocks] [data-sf-block][data-width=third]){grid-column:span 2}",
  "@container (max-width:30em){:where([data-sf=blocks] [data-sf-block][data-width]){grid-column:span 6}}",
  ":where(fieldset[data-sf]){margin:0;padding:0;border:0;min-width:0}",
  ":where(legend[data-sf]){padding:0}",
  ":where([data-sf=nav]){display:flex;align-items:center;justify-content:space-between;gap:.75em;flex-wrap:wrap}",
  ":where([data-sf=nav] [data-sf-slot]){margin-inline-start:auto}",
  // A question's buttons sit under it: Continue first, Back at the far end.
  ":where([data-sf=screen] [data-sf=nav]){justify-content:flex-start}",
  ":where([data-sf=screen] [data-sf=nav] [data-sf-slot]){margin-inline-start:0}",
  ":where([data-sf=screen] [data-sf=nav] [data-sf=button-back]){margin-inline-start:auto}",
  // Save and finish later sits beside Back there, and takes Back's place at the far end.
  ":where([data-sf=screen] [data-sf=nav] [data-sf=button-save]){margin-inline-start:auto}",
  ":where([data-sf=screen] [data-sf=nav] [data-sf=button-save]~[data-sf=button-back]){margin-inline-start:0}",
  // The Free plan's badge, "Made with Seaforms": in the button row, on the side away from Next and Send,
  // so it adds no height. It comes last in the code (the keyboard reaches Next first), so on a step
  // the buttons' slot is drawn after it: Back, the badge, then Next at the far end.
  ":where([data-sf=nav] [data-sf-slot]){order:1}",
  ":where([data-sf=nav] [data-sf-badge-row]){display:flex}",
  ":where([data-sf=badge]){display:inline-flex;align-items:center;gap:.4em;white-space:nowrap}",
  ":where([data-sf=badge] svg){flex:none;width:auto;height:.8em}",
  ":where([data-sf=ending] [data-sf-badge-row]){display:block}",
  // On a question, the badge holds the far end, with Back (or Save and finish later) just before it.
  ":where([data-sf=screen] [data-sf=nav] [data-sf-slot]){order:0}",
  ":where([data-sf=screen] [data-sf=nav] [data-sf=button-back][hidden]+[data-sf-badge-row]){margin-inline-start:auto}",
  ":where([data-sf=screen] [data-sf=nav] [data-sf=button-save]~[data-sf=button-back][hidden]+[data-sf-badge-row]){margin-inline-start:0}",
  // On a narrow form, Back and Continue share the first row and Save and finish later has its own
  // beneath; the badge has the last line to itself, under the buttons.
  "@container (max-width:30em){:where([data-sf=nav] [data-sf=button-save]){order:3;flex-basis:100%;margin-inline-start:0}:where([data-sf=screen] [data-sf=nav] [data-sf=button-save]~[data-sf=button-back]){margin-inline-start:auto}:where([data-sf=nav] [data-sf-badge-row]){order:4;flex-basis:100%;margin-inline-start:0}}",
  ":where([data-sf=image]),:where([data-sf=choice-image]){max-width:100%;height:auto}",
  // Structure that reads well under any site's styles (zero specificity: a site or theme.css can change it):
  // a unit beside its box, an option's description on its own line.
  ":where([data-sf-affixed]){display:flex;align-items:center;gap:.5em}:where([data-sf-affixed] input){flex:1;min-width:0}",
  // "$45 each" and a unit stay on one line, however wide the site draws its boxes.
  ":where([data-sf=choice-price],[data-sf=affix]){white-space:nowrap}",
  ":where([data-sf=choice-description]){display:block}",
  ":where([data-sf=quantity]){display:flex;align-items:center;gap:.5em}:where([data-sf=quantity] [data-sf=quantity-value]){min-width:0;text-align:center}",
  // The price summary beside the form (§5.5): beside the steps when there's room, below them when not.
  ":where([data-sf-body][data-aside]){display:grid;gap:var(--sf-aside-gap,2em);align-items:start}",
  "@container (min-width:44em){:where([data-sf-body][data-aside]){grid-template-columns:minmax(0,1fr) minmax(13em,17em)}:where([data-placement=aside]){position:sticky;top:var(--sf-sticky-top,1em)}}",
  // Each summary row stays on one line, whatever a site does to lists.
  "[data-sf-summary-lines] :is(dt,dd){white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important}",
  "[data-sf-summary-lines] dt{min-width:0!important}",
  // Reviewing answers: each question over its answer, Edit beside them. Nothing until there's something to list.
  "[data-sf=review]:empty{display:none!important}",
  ":where([data-sf-review-list],[data-sf-review-list] dd,[data-sf-review-empty]){margin:0}",
  ":where([data-sf=review-item]){display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:1em;padding:.5em 0}",
  "[data-sf-review-list] :is(dt,[data-sf-review-answer]){grid-column:1!important;min-width:0!important;overflow-wrap:anywhere!important}",
  "[data-sf-review-answer]{white-space:pre-line!important}",
  "[data-sf-review-action]{grid-column:2!important;grid-row:1/span 2!important;align-self:center!important}",
  // Promise: the booking question doesn't change size by itself (§4.5.3). Until it's measured the
  // month holds six weeks of rows of fixed height and the times a box of fixed height that scrolls;
  // measured (data-fit), the weeks its months need and the rows its busiest day fills, applied only
  // where that moves nothing the visitor sees (Form.tsx). Every text line is kept and stays on one
  // line. A site's styles can colour it, but can't make it grow.
  "[data-sf=booking-weekdays],[data-sf=booking-days]{display:grid!important;grid-template-columns:repeat(7,minmax(0,1fr))!important}",
  "[data-sf=booking-days]{grid-template-rows:repeat(6,var(--sf-booking-day,2.5em))!important;grid-auto-rows:0!important}",
  "[data-sf=booking][data-fit] [data-sf=booking-days]{grid-template-rows:repeat(var(--sf-booking-weeks,6),var(--sf-booking-day,2.5em))!important}",
  "[data-sf=booking-day],[data-sf=booking-time]{display:flex!important;align-items:center!important;justify-content:center!important;position:relative!important;margin:0!important;min-width:0;overflow:hidden;box-sizing:border-box!important}",
  "[data-sf=booking-month]{display:flex!important;align-items:center;gap:.5em;height:var(--sf-booking-head,2.5em)!important;overflow:hidden!important}",
  "[data-sf=booking-nav]{height:2em!important;min-width:2em;padding:0 .5em!important;margin:0!important;line-height:1!important;flex:none}",
  ":is([data-sf=booking-month-name],[data-sf=booking-weekday],[data-sf=booking-zone],[data-sf=booking-day-name],[data-sf=booking-note]){white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important}",
  ":is([data-sf=booking-zone],[data-sf=booking-day-name],[data-sf=booking-note]){height:1.5em!important;line-height:1.5em!important}",
  // The times: the day's name, then the list. Its messages ("Finding times…") only ever show while the
  // list is empty, so they lie over it rather than keeping a line of their own beneath.
  "[data-sf=booking-times]{display:grid!important;grid-template-rows:auto auto!important;grid-template-columns:minmax(0,1fr)!important}",
  "[data-sf=booking-time-list]{grid-area:2/1!important;display:grid!important;grid-template-columns:repeat(auto-fill,minmax(6.5em,1fr));grid-auto-rows:var(--sf-booking-time,2.5em)!important;gap:var(--sf-booking-gap,.5em)!important;height:calc(var(--sf-booking-times,12em) - 1.5em)!important;overflow-y:auto!important;min-height:0!important;align-content:start;box-sizing:border-box!important}",
  "[data-sf=booking][data-fit] [data-sf=booking-time-list]{height:calc(var(--sf-booking-rows,3)*var(--sf-booking-time,2.5em) + (var(--sf-booking-rows,3) - 1)*var(--sf-booking-gap,.5em))!important}",
  "[data-sf=booking-note]{grid-area:2/1!important;align-self:start;pointer-events:none;min-width:0}",
  "[data-sf=booking-retry]{pointer-events:auto}",
  // The picked time as the way on (a step whose only question it is): in the time's own box, so nothing moves.
  "[data-sf=booking-go]{position:absolute!important;inset:0!important;display:flex!important;align-items:center!important;justify-content:center!important;white-space:nowrap;overflow:hidden!important}",
  "[data-sf=booking-time]:has([data-sf=booking-go]) [data-sf-time]{visibility:hidden}",
  "[data-sf=nav][data-sf-time-go] [data-sf-slot]{display:none!important}",
  "[data-sf=nav][data-sf-time-go][data-sf-bare]{display:none!important}",
  // The time picked earlier, on the steps after it: one line that goes back to it.
  ":where([data-sf=booking-recap]){display:inline-flex;align-items:center;gap:.5em;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}",
  ":where([data-sf=booking-recap] svg){flex:none;width:1em;height:1em}",
  // Zero specificity, so a site or theme.css can change it: the days a time can't be booked read as faint.
  ":where([data-sf=booking]){display:grid;gap:.5em}",
  ":where([data-sf=booking-month-name]){flex:1;min-width:0}",
  ":where([data-sf=booking-weekday]){text-align:center}",
  ":where([data-sf=booking-zone],[data-sf=booking-day-name],[data-sf=booking-note]){margin:0}",
  ":where([data-sf=booking-day]){gap:.25em}",
  ":where([data-sf=booking-day][data-state=none]){opacity:.45}",
  ":where([data-sf=booking-day]:is([data-state=free],[data-state=selected]),[data-sf=booking-time]){cursor:pointer}",
  "[data-sf=booking-day-name]{display:flex!important;justify-content:space-between!important;gap:1em!important}",
  ":where([data-sf=booking-day-name] [data-sf-sep]){position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}",
  // The file list grows as the visitor picks files (their own doing), up to three rows, then scrolls;
  // each row stays on one line.
  "[data-sf-file-list]{max-height:calc(var(--sf-file-rows,1)*var(--sf-file-row,1.75em))!important;overflow-y:auto!important;box-sizing:border-box!important}",
  "[data-sf-file-list] li{height:var(--sf-file-row,1.75em)!important;line-height:var(--sf-file-row,1.75em)!important;margin:0!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important}",
  "[data-sf-file-list]{list-style:none;padding:0}",
  // Promise: the payment question doesn't change size by itself (§5.7, §11.8). Stripe's fields load
  // into a box of fixed height (scrolling inside it if they need more, until the visitor uses them);
  // the amount keeps one line; the test-mode note sits inside the box; loading and failure messages lie over it.
  "[data-sf=payment-amount],[data-sf=coupon-result]{height:1.5em!important;line-height:1.5em!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important}",
  // A coupon's result appears when the visitor presses Apply; no blank line is kept for it.
  "[data-sf=coupon-result]:empty{height:0!important;margin:0!important}",
  "[data-sf=payment-box]{position:relative!important;display:flex!important;flex-direction:column!important;height:var(--sf-pay-height,22em)!important;overflow:hidden!important;box-sizing:border-box!important}",
  "[data-sf=payment-test-banner]{flex:none!important}",
  "[data-sf=payment-element]{flex:1 1 auto!important;min-height:0!important;overflow-y:auto!important}",
  // Once the visitor uses the card fields, the box fits them exactly: no scrolling inside the form, and
  // no room left over below shorter fields (the click into them is the visitor's own doing).
  "[data-sf=payment][data-open] [data-sf=payment-box]{height:auto!important;min-height:0!important;overflow:visible!important}",
  // Nothing due: no card fields to load, so the box is just its one line ("Nothing to pay."). An answer
  // that makes something due opens the full box, the visitor's own doing; Stripe then loads into it.
  "[data-sf=payment][data-due=none] [data-sf=payment-box]{height:auto!important}",
  "[data-sf=payment][data-due=none] [data-sf=payment-element]{display:none!important}",
  "[data-sf=payment][data-due=none] [data-sf=payment-note]{position:static!important;justify-content:flex-start;text-align:start}",
  "[data-sf=payment][data-open] [data-sf=payment-element]{flex:none!important;overflow:visible!important}",
  "[data-sf=payment-note]{position:absolute!important;inset:0!important;display:flex!important;align-items:center!important;justify-content:center!important;flex-wrap:wrap;text-align:center}",
  "[data-sf=payment-note][hidden]{display:none!important}",
  "[data-sf-nojs]{display:none!important}",
  "[data-sf=payment]:not([data-state=ready]) [data-sf=payment-element],[data-sf=payment][data-due=none] [data-sf=payment-element]{visibility:hidden!important}",
  ":where([data-sf=payment]){display:grid;gap:.5em}",
  // The code box and its Apply button share a row on every site, whatever its own styles do to inputs.
  ":where([data-sf-coupon-row]){display:flex;gap:.5em;align-items:flex-start}",
  ":where([data-sf-coupon-row] [data-sf=coupon-input]){flex:1;min-width:0}",
  ":where([data-sf-coupon-row] [data-sf=coupon-button]){flex:none;width:auto}",
  ":where([data-sf=payment-amount],[data-sf=payment-test-banner],[data-sf=payment-note]){margin:0}",
].join("");

/**
 * Without JavaScript the form becomes one page (schema §10.4): every step shows, stacked;
 * conditional blocks show; Next and Back hide; only the final step keeps its Send button; every
 * ending stays hidden unless the server sent the visitor back to it (`#sf-done-…`, by `:target`).
 * Scoped to one form by its id, so two forms on a page never affect each other. A demo (no `action`) has no Send.
 */
export function noScriptCss(id: string, demo = false): string {
  const f = `#${id}`;
  return [
    // A demo sends nothing, and without JavaScript there's nothing to show it: the form reads, with no Send.
    ...(demo ? [`${f} [data-sf=nav]{display:none!important}`] : []),
    `${f} [data-sf=steps]{display:block}`,
    `${f} [data-sf=step]{display:block;visibility:visible}`,
    `${f} [data-sf=step]+[data-sf=step]{margin-top:var(--sf-step-gap,2.5em)}`,
    `${f} [data-sf-cond][hidden]{display:block!important}`,
    `${f} [data-sf=button-next],${f} [data-sf=button-back],${f} [data-sf=quantity-button],${f} [data-sf=progress]{display:none!important}`,
    `${f} [data-sf=step]:not([data-sf-final]) [data-sf=nav]{display:none!important}`,
    // Saving needs a checked session: without JavaScript the form is filled in one go.
    `${f} [data-sf=button-save]{display:none!important}`,
    // Conversational mode falls back to the same one page: every question shows, with one Send at the end.
    `${f} [data-sf=screens]{display:flex;flex-direction:column;gap:var(--sf-screen-gap,1.75em)}`,
    `${f} [data-sf=screen]{display:block;visibility:visible}`,
    `${f} [data-sf=screen]:not([data-sf-final]) [data-sf=nav]{display:none!important}`,
    `${f} :is([data-sf=question-number],[data-sf=hint],[data-sf=choice-key]){display:none!important}`,
    `${f} [data-sf-slot] [data-sf=button-submit][data-sf-off]{display:inline-flex!important}`,
    `${f} [data-sf-send]{display:none!important}`,
    `${f} [data-sf=ending]:not(:target){display:none!important}`,
    // Booking needs JavaScript to fetch times: without it, only the note saying so shows.
    `${f} :is([data-sf=booking-month],[data-sf=booking-weekdays],[data-sf=booking-days],[data-sf=booking-zone],[data-sf=booking-day-name],[data-sf=booking-time-list]){display:none!important}`,
    `${f} [data-sf=booking-times]{display:block!important;height:auto!important}`,
    `${f} [data-sf=booking-note]{white-space:normal!important;height:auto!important}`,
    // A step whose only question is the booking moves on from the picked time; without JavaScript its Send shows as on any final step.
    `${f} [data-sf=step][data-sf-final]:not(:has([data-sf=screen])) [data-sf=nav][data-sf-time-go],${f} [data-sf=screen][data-sf-final] [data-sf=nav][data-sf-time-go]{display:flex!important}`,
    `${f} [data-sf=step][data-sf-final]:not(:has([data-sf=screen])) [data-sf=nav][data-sf-time-go] [data-sf-slot],${f} [data-sf=screen][data-sf-final] [data-sf=nav][data-sf-time-go] [data-sf-slot]{display:inline-flex!important}`,
    // Files without JavaScript: the browser's own file box shows what was picked; our list can't.
    `${f} [data-sf=file] [data-sf=input]{position:static!important;opacity:1!important;width:auto!important;height:auto!important;pointer-events:auto!important;margin-top:.5em}`,
    `${f} [data-sf-file-list]{display:none!important}`,
    // A discount code is checked as the form is sent: Apply can't do anything.
    `${f} [data-sf=coupon-button]{display:none!important}`,
    // Paying needs JavaScript: the box gives way to the note saying so.
    `${f} [data-sf=payment-box]{height:auto!important}`,
    `${f} [data-sf=payment-note]{position:static!important;display:block!important}`,
    `${f} [data-sf-nojs]{display:inline!important}`,
    `${f} [data-sf-js]{display:none!important}`,
    `${f} :is([data-sf=payment-element],[data-sf=payment-amount]){display:none!important}`,
    // A live total can't update without JavaScript; the server works out the price.
    `${f} [data-sf=summary]{display:none!important}`,
    `${f} [data-sf=steps]:has([data-sf=ending]:target) [data-sf=step]{display:none!important}`,
  ].join("");
}

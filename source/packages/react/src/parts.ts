/**
 * The styling contract (schema §15): every element is marked with `data-sf="<part>"`, and the
 * React `classNames` prop is keyed by the same names. Adding a part is backwards-compatible;
 * renaming or removing one is a breaking change.
 */
export const Parts = [
  // form and steps
  "form", "steps", "step", "step-title", "step-description", "blocks", "progress", "progress-segment", "progress-label", "progress-text", "resume",
  // conversational mode (§4.1.1): one screen per question
  "screens", "screen", "question-number", "intro", "choice-key", "hint", "progress-fill",
  // fields
  "group", "group-title", "group-description", "field", "label", "required", "optional", "help", "input", "textarea", "select", "affix",
  // choices
  "choices", "choice", "choice-input", "choice-label", "choice-description", "choice-price", "swatch", "choice-image", "other-input",
  // quantity and rating
  "quantity", "quantity-button", "quantity-value", "rating", "rating-item",
  // files
  "file", "file-drop", "file-item",
  // booking (§4.5.3): the month, its days, and the picked day's times
  "booking", "booking-month", "booking-month-name", "booking-nav", "booking-weekdays", "booking-weekday", "booking-days", "booking-day",
  "booking-zone", "booking-times", "booking-day-name", "booking-time-list", "booking-time", "booking-note", "booking-retry",
  // the picked time as the step's way on, and the line on later steps that goes back to it
  "booking-go", "booking-recap",
  // price summary
  "summary", "summary-title", "summary-line", "summary-total", "summary-deposit", "summary-balance",
  // review
  "review", "review-title", "review-item", "review-edit",
  // payment and coupon
  "payment", "payment-amount", "payment-box", "payment-test-banner", "payment-element", "payment-note", "payment-retry",
  "coupon", "coupon-input", "coupon-button", "coupon-result",
  // errors
  "error", "check-error",
  // navigation
  "nav", "button-back", "button-next", "button-submit",
  // save and finish later (docs/save-and-finish-later.md §2): the button, the screen in the form's space, and the line on coming back
  "button-save", "save", "save-title", "save-body", "save-input", "save-button", "save-back", "save-note",
  // endings
  "ending", "ending-title", "ending-body", "ending-calendar", "ending-calendar-link",
  // other
  "content", "divider", "image", "badge", "closed", "human-check", "status",
] as const;

export type Part = (typeof Parts)[number];

/** Your own classes, keyed by part: `{ input: "h-11 rounded-lg border px-3" }`. */
export type ClassNames = Partial<Record<Part, string>>;

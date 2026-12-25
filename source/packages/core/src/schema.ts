/**
 * The Seaforms form schema as runtime validators (zod), mirroring docs/schema.md v0.7.
 * Types are derived from these schemas, so the validator and the types can't drift apart.
 * Objects are strict: an unknown property is an error, which catches typos and bad AI output.
 */
import { z } from "zod";
import { BOOKING_PROVIDERS } from "./apps.ts";
import { CURRENCIES, isCurrency, notACurrency } from "./currencies.ts";
import { FormIdRe } from "./keys.ts";
import { planMark } from "./plans.ts";

// zod compiles a fast parser with `new Function` unless told not to, and probes for it first (one
// `Function("")` call). The builder panels run where that's banned or reported: Webflow's rules for
// Designer apps forbid it, and strict content security policies report even the probe. Every module here
// that uses zod imports this one (form-edit, ai-chat, json-schema), so it's set before any parse.
z.config({ jitless: true });

// ── Identifiers (§4) ─────────────────────────────────────────────────────────
export const KeyRe = /^[a-z][a-z0-9_]{0,47}$/;
export const IdRe = /^[a-z][a-z0-9_-]{0,47}$/;
export const OptionValueRe = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export const Key = z.string().regex(KeyRe, "must match ^[a-z][a-z0-9_]{0,47}$").meta({ id: "Key", description: "A field key or variable name: lower case, starts with a letter, frozen after first publish." });
export const Id = z.string().regex(IdRe, "must match ^[a-z][a-z0-9_-]{0,47}$").meta({ id: "Id", description: "A step, block, ending or line id." });
export const OptionValue = z.string().regex(OptionValueRe, "must match ^[a-z0-9][a-z0-9_-]{0,63}$").meta({ id: "OptionValue", description: "What conditions, answers and integrations use, never the label." });
export const Text = z.string();
export const RichText = z.string();
export const Expr = z.string().min(1).max(500).meta({ id: "Expr", description: "A number expression: + - * / ( ) and price(), count(), selected(), answered(), days(), if(), round()…" });

// ── Conditions (§6.1) ───────────────────────────────────────────────────────
export const UnaryOps = ["answered", "empty"] as const;
export const BinaryOps = [
  "eq", "neq", "in", "notIn",
  "includes", "excludes", "includesAny", "includesAll",
  "gt", "gte", "lt", "lte", "between",
  "before", "after", "on",
  "contains", "startsWith", "endsWith",
] as const;
export const NumericOps = ["gt", "gte", "lt", "lte", "eq", "neq", "between"] as const;

const Literal = z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.tuple([z.number(), z.number()])]);
const NumericValue = z.union([z.number(), z.tuple([z.number(), z.number()])]);

type FieldUnary = { field: string; op: (typeof UnaryOps)[number] };
type FieldBinary = { field: string; op: (typeof BinaryOps)[number]; value: z.infer<typeof Literal> };
type VariableCmp = { variable: string; op: (typeof NumericOps)[number]; value: number | [number, number] };
type PricingCmp = { pricing: "subtotal" | "total" | "deposit"; op: (typeof NumericOps)[number]; value: number | [number, number] };

export type Condition =
  | { all: Condition[] } | { any: Condition[] } | { not: Condition }
  | FieldUnary | FieldBinary | VariableCmp | PricingCmp;

const fieldUnary = z.strictObject({ field: Key, op: z.enum(UnaryOps) });
const fieldBinary = z.strictObject({ field: Key, op: z.enum(BinaryOps), value: Literal });
const variableCmp = z.strictObject({ variable: Key, op: z.enum(NumericOps), value: NumericValue });
const pricingCmp = z.strictObject({ pricing: z.enum(["subtotal", "total", "deposit"]), op: z.enum(NumericOps), value: NumericValue });

export const Condition: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.strictObject({ all: z.array(Condition).min(1) }),
    z.strictObject({ any: z.array(Condition).min(1) }),
    z.strictObject({ not: Condition }),
    fieldUnary, fieldBinary, variableCmp, pricingCmp,
  ]),
).meta({ id: "Condition", description: "When something applies, as a JSON tree of all / any / not and comparisons." });

// ── Messages (§4.7) ──────────────────────────────────────────────────────────
export const MessageKeys = [
  "required", "invalid_email", "invalid_phone", "invalid_url", "invalid_number", "invalid_date", "pattern",
  "too_short", "too_long", "too_small", "too_large", "too_few", "too_many",
  "file_type", "file_too_large", "too_many_files",
  "date_too_early", "date_too_late", "date_unavailable", "slot_taken",
  "payment_failed", "payment_required",
  "disposable_email", "blocked_email",
  "closed", "paused", "rate_limited", "network", "server", "price_changed",
] as const;
export const Messages = z.partialRecord(z.enum(MessageKeys), z.string());

// ── Fields (§4.4, §4.5) ──────────────────────────────────────────────────────
export const Width = z.enum(["full", "half", "third"]);
const RelDate = z.string().regex(/^(today|[+-]\d{1,4}[dwmy]|\d{4}-\d{2}-\d{2})$/, "absolute YYYY-MM-DD, today, or +Nd/+Nw/+Nm/+Ny");
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const PatternPresets = ["digits", "letters", "alphanumeric", "postcode-au", "postcode-uk", "zip-us", "abn", "vat-eu"] as const;

const base = {
  kind: z.literal("field"),
  key: Key,
  label: Text.min(1).max(300),
  labelHidden: z.boolean().optional(),
  dataLabel: z.string().max(120).optional(),
  help: RichText.max(1000).optional(),
  placeholder: Text.max(200).optional(),
  required: z.boolean().optional(),
  requiredWhen: Condition.optional(),
  visibleWhen: Condition.optional(),
  prefill: z.strictObject({ param: z.string().min(1).max(64) }).optional(),
  autocomplete: z.string().max(64).optional(),
  width: Width.optional(),
  messages: Messages.optional(),
  intro: Text.max(300).optional(),
  readOnly: z.boolean().optional(),
};

export const Option = z.strictObject({
  value: OptionValue,
  label: Text.min(1).max(200),
  description: Text.max(200).optional(),
  price: z.number().optional(),
  asset: Id.optional(),
  swatch: z.string().max(64).optional(),
  disabled: z.boolean().optional(),
}).meta({ id: "Option" });

const TextField = z.strictObject({ ...base, type: z.literal("text"), default: z.string().optional(), minLength: z.number().int().min(0).optional(), maxLength: z.number().int().min(1).max(5000).optional(), pattern: z.enum(PatternPresets).optional() });
const TextareaField = z.strictObject({ ...base, type: z.literal("textarea"), default: z.string().optional(), minLength: z.number().int().min(0).optional(), maxLength: z.number().int().min(1).max(20000).optional(), rows: z.number().int().min(1).max(20).optional() });
const EmailField = z.strictObject({ ...base, type: z.literal("email"), default: z.string().optional() });
const PhoneField = z.strictObject({ ...base, type: z.literal("phone"), default: z.string().optional(), defaultCountry: z.string().regex(/^[A-Z]{2}$/).optional() });
const UrlField = z.strictObject({ ...base, type: z.literal("url"), default: z.string().optional() });
const NumberField = z.strictObject({ ...base, type: z.literal("number"), default: z.number().optional(), min: z.number().optional(), max: z.number().optional(), step: z.number().positive().optional(), integer: z.boolean().optional(), prefix: z.string().max(16).optional(), suffix: z.string().max(16).optional(), unitPrice: z.number().optional() });
const ChoiceField = z.strictObject({
  ...base, type: z.literal("choice"),
  default: z.union([OptionValue, z.array(OptionValue)]).optional(),
  display: z.enum(["radio", "chips", "cards", "segment", "dropdown", "swatch", "image"]),
  multiple: z.boolean().optional(),
  minSelected: z.number().int().min(0).optional(),
  maxSelected: z.number().int().min(1).optional(),
  options: z.array(Option).min(1).max(500),
  other: z.strictObject({ label: Text.min(1), placeholder: Text.optional() }).optional(),
});
/** A tick box always shows its words: there's nothing else to say what's ticked. */
const { labelHidden: _hidden, ...ticked } = base;
const CheckboxField = z.strictObject({ ...ticked, type: z.literal("checkbox"), default: z.boolean().optional(), price: z.number().optional() });
const ConsentField = z.strictObject({ ...base, type: z.literal("consent"), body: RichText.min(1).max(1000) });
const QuantityField = z.strictObject({ ...base, type: z.literal("quantity"), default: z.number().int().optional(), min: z.number().int().optional(), max: z.number().int(), step: z.number().int().positive().optional(), unitPrice: z.number().optional(), unitLabel: Text.max(40).optional() });
const DateField = z.strictObject({ ...base, type: z.literal("date"), default: z.string().optional(), min: RelDate.optional(), max: RelDate.optional(), disabledWeekdays: z.array(z.number().int().min(0).max(6)).optional(), blockedDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional() });
const TimeField = z.strictObject({ ...base, type: z.literal("time"), default: HHMM.optional(), min: HHMM.optional(), max: HHMM.optional(), stepMinutes: z.number().int().positive().optional() });
const FileField = z.strictObject({ ...base, type: z.literal("file"), accept: z.array(z.string().min(1)).min(1), maxSizeMB: z.number().positive().max(100).describe("Megabytes. 25 is the most Seaforms takes today: more is taken as 25."), maxFiles: z.number().int().min(1).max(10).optional() }).describe(`Files the visitor attaches. ${planMark("files")}.`);
const RatingField = z.strictObject({ ...base, type: z.literal("rating"), default: z.number().int().optional(), max: z.union([z.literal(5), z.literal(10)]), min: z.union([z.literal(0), z.literal(1)]).optional(), display: z.enum(["stars", "numbers"]), minLabel: Text.optional(), maxLabel: Text.optional() });
const HiddenField = z.strictObject({
  ...base, type: z.literal("hidden"),
  source: z.union([
    z.strictObject({ query: z.string().min(1).max(64) }),
    z.strictObject({ const: z.string().max(500) }),
    z.strictObject({ page: z.enum(["url", "path", "title", "referrer"]) }),
  ]),
});
/** Part of the total charged now; the rest is the balance (§5.7). `label` is the summary's "Due today". */
export const Deposit = z.union([
  z.strictObject({ percent: z.number().gt(0).max(100), label: Text.optional() }),
  z.strictObject({ fixed: z.number().positive(), label: Text.optional() }),
]).meta({ id: "Deposit" });

/** What a payment charges: a set amount, the order's total (or a deposit on it), or a formula (§5.7). Which ways to pay show is the owner's Stripe settings. */
const PaymentField = z.strictObject({
  ...base, type: z.literal("payment"),
  amount: z.union([
    z.strictObject({ fixed: z.number().positive() }),
    z.strictObject({ from: z.literal("total"), deposit: Deposit.optional() }),
    z.strictObject({ expr: Expr }).describe(`Worked out by formula. ${planMark("calculations")}.`),
  ]),
  description: Text.max(200).optional(),
  receiptEmailField: Key.optional(),
});

/** A time picked from the owner's calendar, booked at submit (§4.5.3). Which calendar, and which event type, is live config (§9.13). */
const BookingField = z.strictObject({
  ...base, type: z.literal("booking"),
  durationMinutes: z.number().int().positive().max(480).optional(), // shown; the event type decides the real length
  daysAhead: z.number().int().min(1).max(365).optional(),           // how far ahead to offer times (default 14)
}).describe(`A time picked from the owner's calendar. ${planMark("booking")}.`);

export const Field = z.discriminatedUnion("type", [
  TextField, TextareaField, EmailField, PhoneField, UrlField, NumberField, ChoiceField, CheckboxField,
  ConsentField, QuantityField, DateField, TimeField, FileField, RatingField, HiddenField, PaymentField, BookingField,
]).meta({ id: "Field", description: "A question. `type` picks which extra properties apply." });
export const FieldTypes = ["text", "textarea", "email", "phone", "url", "number", "choice", "checkbox", "consent", "quantity", "date", "time", "file", "rating", "hidden", "payment", "booking"] as const;

// ── Content and groups (§4.3) ────────────────────────────────────────────────
export const SummaryOptions = {
  title: Text.optional(),
  lines: z.union([z.literal("all"), z.array(Id)]),
  showTax: z.boolean().optional(),
  showDeposit: z.boolean().optional(),
  showBalance: z.boolean().optional(),
  emptyText: Text.optional(),
};

export const Content = z.strictObject({
  kind: z.literal("content"),
  id: Id,
  type: z.enum(["text", "image", "divider", "summary", "review", "coupon"]).describe(`"summary" is the itemised running total: ${planMark("summary")}.`),
  body: RichText.max(5000).optional(),
  asset: Id.optional(),
  summary: z.strictObject(SummaryOptions).optional(),
  review: z.strictObject({ steps: z.union([z.literal("all"), z.array(Id)]), editLinks: z.boolean() }).optional(),
  visibleWhen: Condition.optional(),
  intro: Text.optional(),
  width: Width.optional(),
}).meta({ id: "Content" });

export const Group = z.strictObject({
  kind: z.literal("group"),
  id: Id,
  title: Text.optional(),
  description: RichText.optional(),
  blocks: z.array(z.union([Field, Content])).min(1),
  visibleWhen: Condition.optional(),
  width: Width.optional(),
});

export const Block = z.union([Field, Group, Content]);

// ── Steps, variables, checks, endings (§4.2, §4.6, §6.6, §6.7) ───────────────
export const Check = z.strictObject({ id: Id, assert: Condition, message: Text.min(1), fields: z.array(Key).optional(), when: Condition.optional() });

export const Step = z.strictObject({
  id: Id,
  title: Text.max(120).optional(),
  description: RichText.optional(),
  blocks: z.array(Block).min(1),
  visibleWhen: Condition.optional(),
  checks: z.array(Check).optional(),
  nextLabel: Text.optional(),
});

/** A calculation (§6.6). With `addToPrice`, its value is a line in the price, labelled with its label (§5.4). */
export const Variable = z.strictObject({ name: Key, expr: Expr, when: Condition.optional(), format: z.enum(["number", "money", "percent"]).optional(), label: Text.optional(), addToPrice: z.boolean().optional() });

export const Ending = z.strictObject({ id: Id, when: Condition.optional(), title: Text.min(1), body: RichText.optional(), showSummary: z.boolean().optional() });

// ── What applies to the whole order (§5.3) ──────────────────────────────────
// Prices live on the questions (§4.5) and the payment (§5.7); these few apply to the order as a whole.
// Typed as a string (a currency travels as one everywhere), checked against the list, which JSON Schema gets as its enum.
export const Currency = z.string().refine(isCurrency, { error: (iss) => notACurrency(String(iss.input)) }).meta({ id: "Currency", description: "ISO 4217, one Stripe takes card payments in. Unset in a draft means the site's currency; a published revision that shows or charges money has one.", enum: [...CURRENCIES] });
export const Charge = z.strictObject({
  id: Id, label: Text.min(1), kind: z.enum(["discount", "surcharge"]),
  amount: z.union([z.strictObject({ percent: z.number().gt(0).max(100) }), z.strictObject({ fixed: z.number().positive() }), z.strictObject({ expr: Expr })]),
  when: Condition.optional(),
}).meta({ id: "Charge", description: "An extra charge or discount on the whole order: on every order, or only when its condition holds." });
export const Tax = z.strictObject({ percent: z.number().gt(0).max(100), label: Text.min(1), inclusive: z.boolean() }).meta({ id: "Tax" });
export const Minimum = z.strictObject({ amount: z.number().positive(), label: Text.min(1) }).meta({ id: "Minimum" });

// ── Presentation, assets, features (§4.1, §4.9, §4.11) ──────────────────────
// `partials` is not a flag: whether answers are captured is decided live by the session (§9.9).
export const FeatureFlags = ["steps", "logic", "checks", "files", "priced", "payment", "coupons", "calculations", "summary", "conversational", "save-resume", "booking"] as const;

export const Presentation = z.strictObject({
  mode: z.enum(["steps", "single", "conversational"]).describe(`"conversational" is one question at a time: ${planMark("conversational")}.`),
  progress: z.strictObject({ bar: z.boolean().optional(), count: z.boolean().optional(), time: z.boolean().optional() }),
  // saveLater: the Save and finish later button, when saveResume is on (default "Save and finish later").
  labels: z.strictObject({ next: Text.min(1), back: Text.min(1), submit: Text.min(1), submitting: Text.optional(), saveLater: Text.optional() }),
  estimatedSeconds: z.number().int().positive().optional(),
  requiredMarker: z.enum(["asterisk", "optional-label", "none"]),
  badge: z.boolean(),
  saveResume: z.boolean().optional().describe(`The "Save and finish later" button, which emails the visitor a link to their answers. ${planMark("save-resume")}.`),
  summary: z.strictObject(SummaryOptions).optional().describe(`The itemised running total beside the form, following the visitor across steps. Prices beside each answer show without it. ${planMark("summary")}.`),
});

export const Asset = z.strictObject({ id: Id, url: z.string().url(), width: z.number().int().positive(), height: z.number().int().positive(), alt: Text });

/**
 * A form's name as its owner wrote it ("Integration requests"): one line, up to 80 characters. The
 * server keeps it on the form, and publishing writes the name the form has then into the revision,
 * so the page knows it (Plausible's `form` prop, §11.9).
 */
export const FormName = z.string().trim().min(1, "a name").max(80).regex(/^[^\r\n]*$/, "one line");

/** A definition as authored (draft). `features`, `hash` and `revision > 0` are filled in by publish. */
export const FormDefinition = z.strictObject({
  $schema: z.string().optional(), // editor hint for .seaforms.json files; ignored and stripped on publish
  schemaVersion: z.literal(1),
  id: z.string().regex(FormIdRe, "must be frm_ + 10 lower-case base32 characters"),
  revision: z.number().int().min(0),
  /** Written by publish from the form's name; a draft's own is replaced then. Older revisions have none. */
  name: FormName.optional().describe("The form's name as its owner wrote it. Publishing writes in the name the form has then, so a draft's own is replaced; revisions published before forms carried their name have none."),
  hash: z.string().regex(/^[0-9a-f]{16}$/).optional(),
  locale: z.string().min(2).max(35).describe("A language and region tag, like en-US or en-AU: how dates, times and prices are written."),
  timezone: z.string().min(1).describe("A time zone's name, like America/New_York: what \"today\" means in the form."),
  features: z.array(z.enum(FeatureFlags)).optional(),
  presentation: Presentation,
  steps: z.array(Step).min(1),
  currency: Currency.optional(),
  variables: z.array(Variable).max(50).optional().describe(planMark("calculations")),
  charges: z.array(Charge).max(50).optional().describe(planMark("calculations")),
  tax: Tax.optional().describe(planMark("calculations")),
  minimum: Minimum.optional().describe(planMark("calculations")),
  endings: z.array(Ending).min(1),
  messages: Messages.optional(),
  assets: z.record(z.string(), Asset).optional(),
});

// ── Live config (§9) ─────────────────────────────────────────────────────────
export const MetaKeys = [
  "submission_id", "submitted_at", "revision", "form_name", "site", "page_url", "page_title", "referrer", "locale", "country",
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid", "msclkid", "inbox_url", "person_name",
] as const;

export const Source = z.union([
  z.strictObject({ field: Key }),
  z.strictObject({ const: z.union([z.string(), z.number(), z.boolean()]) }),
  z.strictObject({ meta: z.enum(MetaKeys) }),
  z.strictObject({ variable: Key }),
  z.strictObject({ pricing: z.enum(["subtotal", "total", "deposit", "balance", "tax"]) }),
  z.strictObject({ template: z.string().min(1) }),
]).meta({ id: "Source", description: "Where an integration field's value comes from." });
export type Source = z.infer<typeof Source>;

/** A chat alert's `channel` is words for people to read: the webhook address decides. */
const CHANNEL_LABEL = "A label only. The connection's webhook address decides which channel is posted to, so changing this moves nothing: to post somewhere else, connect that channel's webhook.";

export const Notification = z.strictObject({
  id: Id,
  channel: z.union([
    z.strictObject({ type: z.literal("email"), to: z.array(z.string().email()).min(1), replyToField: Key.optional() }),
    z.strictObject({ type: z.literal("slack"), connectionId: z.string().min(1), channel: z.string().min(1).describe(CHANNEL_LABEL), mention: z.string().describe("Who the message calls: channel, here, or one person's Slack member ID (U012AB3CD).").optional() }),
    z.strictObject({ type: z.enum(["discord", "teams"]), connectionId: z.string().min(1), channel: z.string().min(1).describe(CHANNEL_LABEL).optional() }),
  ]),
  when: Condition.optional(),
  include: z.union([z.literal("all"), z.array(Key)]),
  title: Text.optional(),
  includeSummary: z.boolean().optional(),
});

export const Confirmation = z.strictObject({
  id: Id, toField: Key, when: Condition.optional(),
  subject: Text.min(1), body: RichText.min(1), replyTo: z.string().email().optional(),
  /** The sender's name visitors see (the business); the site's name when absent. Sent from our address. */
  fromName: z.string().trim().min(1).max(60).regex(/^[^<>"\\\r\n]+$/, "A sender name can't contain < > \" or a backslash.").optional(),
  includeAnswers: z.boolean().optional(), includeSummary: z.boolean().optional(),
});

export const IntegrationConfig = z.strictObject({
  id: Id,
  provider: z.string().min(1),
  connectionId: z.string().min(1),
  action: z.string().min(1).describe("The one thing Seaforms does with this app, the same for every form (Notion's is add_page). The provider decides it, so this chooses nothing, and anything else is refused."),
  when: Condition.optional(),
  mapping: z.array(z.strictObject({ target: z.string().min(1), source: Source })),
  options: z.record(z.string(), z.unknown()),
});

export const LiveConfig = z.strictObject({
  $schema: z.string().optional(),
  formId: z.string().regex(FormIdRe),
  status: z.strictObject({ state: z.enum(["open", "paused", "closed"]), opensAt: z.string().optional(), closesAt: z.string().optional(), maxSubmissions: z.number().int().positive().optional(), message: Text.optional() }).optional(),
  spam: z.strictObject({ turnstile: z.boolean(), honeypot: z.boolean(), rateLimit: z.enum(["normal", "event", "off"]), blockDisposable: z.boolean(), blockedDomains: z.array(z.string()), minFillSeconds: z.number().min(0) }).optional(),
  notifications: z.array(Notification).optional(),
  confirmations: z.array(Confirmation).optional(),
  integrations: z.array(IntegrationConfig).optional(),
  coupons: z.array(z.strictObject({ code: z.string().min(1).max(40), kind: z.enum(["percent", "fixed"]), value: z.number().positive(), expiresAt: z.string().optional(), maxUses: z.number().int().positive().optional(), minSubtotal: z.number().positive().optional() })).optional(),
  redirects: z.record(z.string(), z.strictObject({ url: z.string().url().startsWith("https://"), appendAnswers: z.array(Key).optional() })).optional(),
  partials: z.strictObject({
    enabled: z.boolean(), requireConsent: Key.optional(),
    retentionDays: z.number().int().min(1).max(365),
  }).optional(),
  retention: z.strictObject({ days: z.number().int().positive().optional() }).optional(),
  payments: z.strictObject({ provider: z.literal("stripe"), connectionId: z.string().min(1), testMode: z.boolean().optional() }).optional(),
  booking: z.strictObject({
    provider: z.enum(BOOKING_PROVIDERS),
    connectionId: z.string().min(1),
    eventType: z.string().min(1),                                                         // the default calendar or event type
    routes: z.array(z.strictObject({ when: Condition, eventType: z.string().min(1) })).optional(), // first match wins
  }).optional(),
});

// ── Inferred types ───────────────────────────────────────────────────────────
export type FormDefinition = z.infer<typeof FormDefinition>;
export type Step = z.infer<typeof Step>;
export type Block = z.infer<typeof Block>;
export type Field = z.infer<typeof Field>;
export type Group = z.infer<typeof Group>;
export type Content = z.infer<typeof Content>;
export type Option = z.infer<typeof Option>;
export type Variable = z.infer<typeof Variable>;
export type Charge = z.infer<typeof Charge>;
export type Deposit = z.infer<typeof Deposit>;
export type Tax = z.infer<typeof Tax>;
export type Minimum = z.infer<typeof Minimum>;
export type Ending = z.infer<typeof Ending>;
export type Check = z.infer<typeof Check>;
export type LiveConfig = z.infer<typeof LiveConfig>;
/** A discount code as the owner set it (§9.5): secret and live, kept on the server, never in the page. */
export type Coupon = NonNullable<LiveConfig["coupons"]>[number];

/**
 * The spam protections a form runs with until its owner saves its own (schema §9.2). The server
 * applies them and the builder shows them, so both read this one copy: a builder that showed
 * them off would save them off the first time a switch was flipped.
 */
export const DEFAULT_SPAM: Readonly<NonNullable<LiveConfig["spam"]>> = Object.freeze({ turnstile: true, honeypot: true, rateLimit: "normal", blockDisposable: true, blockedDomains: [], minFillSeconds: 3 });
export type FeatureFlag = (typeof FeatureFlags)[number];
export type FieldType = (typeof FieldTypes)[number];

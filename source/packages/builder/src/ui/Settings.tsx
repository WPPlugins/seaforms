/**
 * The form's own settings: how it's laid out (steps, one page, one question at a time), its
 * progress line, button words, how required questions are marked, what applies to a whole order
 * once something has a price, the badge, and saving it as one of the workspace's templates (Agency).
 *
 * Prices live on the questions (schema §5): there's nothing here to switch them on. Prices holds only
 * what applies to the order as a whole: extra charges and discounts, and once something has a price,
 * tax and a minimum. Its currency (the site's, unless this form is the exception) shows as soon as
 * the form shows any money.
 */
import { badgeNeedsPlan, currencyChoices, estimate, estimateText, FORM_FILE_SUFFIX, FORM_SLUG, formatLocale, hasPrice, LIMITS, localeChoices, localeName, PLANS, taxIncluded, taxName, TEMPLATES_PLAN, timeZoneChoices, timeZoneName, unique, usesMoney } from "@seaforms/core";
import { useEffect, useState } from "react";
import type { SeaformsApi } from "../api.ts";
import { comparable, names, setMessage, updateOrder, updatePresentation, updateRegion, type Doc, type OrderPatch } from "../model.ts";
import { unplaced, type Problem } from "../problems.ts";
import { asShare, FormulaEditor, Named, ShareBox, startExpr } from "./Amount.tsx";
import { Calculations } from "./Calculations.tsx";
import { ConditionEditor } from "./ConditionEditor.tsx";
import { Button, Group, NumberInput, Segmented, Select, Setting, Text, Toggle } from "./controls.tsx";
import { Problems } from "./Inspector.tsx";
import { FormMessages, useRefusal } from "./QuestionSettings.tsx";
import { Gate, PlanBadge, PlanTag, UpgradeLink, usePlan } from "./plan.tsx";
import { SummaryOptions } from "./SummaryOptions.tsx";
import type { Editor } from "./useEditor.ts";


export function Settings({ ed, api }: { ed: Editor; api: SeaformsApi }) {
  const { def } = ed.doc;
  const p = def.presentation;
  const set = (patch: Parameters<typeof updatePresentation>[1], k?: string) => ed.apply((d) => updatePresentation(d, patch), k ? `settings:${k}` : undefined);
  const setOrder = (patch: OrderPatch, k?: string) => ed.apply((d) => updateOrder(d, patch), k ? `settings:${k}` : undefined);
  const currency = ed.currency;
  const money = (n: number) => new Intl.NumberFormat(formatLocale(def.locale), { style: "currency", currency }).format(n);
  // Only once something has a price: before that there's no total for any of it to apply to.
  const priced = hasPrice(def);
  const leftOver = !!(def.tax || def.minimum);
  const tax = taxName(def.locale);
  // Problems with the button words ({total} on Send with nothing priced), and any the form has nowhere else to show.
  const labelProblems = ed.problems.filter((p) => p.setting?.startsWith("labels."));
  const labelInvalid = (k: string) => labelProblems.some((p) => p.setting === `labels.${k}`);
  const asideProblems = ed.problems.filter((p) => p.setting === "summary");
  const planned = usePlan();
  const badgeHeld = !!planned.id && badgeNeedsPlan(planned.id, ed.platform);
  const modeSays = { steps: "A page at a time, with Next and Back.", single: "Every question on one page.", conversational: "One question per screen, like a chat." }[p.mode];
  const markSays = { "optional-label": "Optional questions say “(optional)”.", asterisk: "Required questions get a *.", none: "Nothing marks either kind." }[p.requiredMarker];
  return (
    <div className="sfb-page">
      <div className="sfb-page-head"><h2>Form settings</h2></div>
      <Problems list={ed.problems.filter(unplaced)} />
      <Naming ed={ed} />
      <Group title="Layout">
        <Setting title="Questions appear" description={modeSays}>
          <Segmented label="How questions appear" value={p.mode} onChange={(mode) => { if (mode === "conversational") planned.tried("conversational"); set({ mode }); }}
            options={[{ value: "steps", label: "In steps" }, { value: "single", label: "All at once" }, { value: "conversational", label: "One at a time", tag: <PlanBadge c="conversational" /> }]} />
        </Setting>
        <Setting title="Progress bar" description="A bar at the top shows how far along they are.">
          <Toggle label="Progress bar" on={!!p.progress.bar} onChange={(v) => set({ progress: { bar: v || undefined } })} />
        </Setting>
        <Setting title="Step count" description="“Step 2 of 4” above each step.">
          <Toggle label="Step count" on={!!p.progress.count} onChange={(v) => set({ progress: { count: v || undefined } })} />
        </Setting>
        <Setting title="Time to fill" description={p.estimatedSeconds === undefined ? "“About 2 min”, worked out from the questions." : `“${estimateText(def)}”, from the time you set.`}>
          <Toggle label="Time to fill" on={!!p.progress.time} onChange={(v) => set({ progress: { time: v || undefined } })} />
        </Setting>
        {(p.progress.time || p.estimatedSeconds !== undefined) && <Minutes def={def} onChange={(estimatedSeconds) => set({ estimatedSeconds }, "minutes")} />}
        <Setting title="Required questions" description={markSays}>
          <Segmented label="How required questions are marked" value={p.requiredMarker} onChange={(requiredMarker) => set({ requiredMarker })}
            options={[{ value: "optional-label", label: "Mark optional" }, { value: "asterisk", label: "Asterisk *" }, { value: "none", label: "No marks" }]} />
        </Setting>
        <Setting title="Save and finish later" description="Visitors can leave and come back to where they were." tag={<PlanTag c="save-resume" />}>
          <Gate c="save-resume"><Toggle label="Save and finish later" on={!!p.saveResume} onChange={(v) => set({ saveResume: v || undefined })} /></Gate>
        </Setting>
        {(priced || p.summary) && (
          <>
            <Problems list={asideProblems} />
            <Setting title="Price beside the form" description={p.summary ? "A running total beside the form on every step, and under it on small screens." : "Show the running total beside the form on every step. A Price summary in a step shows it there instead."} tag={<PlanTag c="summary" />}>
              <Gate c="summary"><Toggle label="Price beside the form" on={!!p.summary} onChange={(v) => set({ summary: v ? { title: "Your price", lines: "all" } : undefined })} /></Gate>
            </Setting>
            {p.summary && <SummaryOptions def={def} value={p.summary} onChange={(summary, k) => set({ summary }, k && `summary-${k}`)} />}
          </>
        )}
      </Group>
      <Group title="Button words">
        <Problems list={labelProblems} />
        <Setting title="Next"><Text value={p.labels.next} invalid={labelInvalid("next")} onChange={(next) => set({ labels: { next } }, "next")} /></Setting>
        <Setting title="Back"><Text value={p.labels.back} invalid={labelInvalid("back")} onChange={(back) => set({ labels: { back } }, "back")} /></Setting>
        <Setting title="Send"><Text value={p.labels.submit} invalid={labelInvalid("submit")} onChange={(submit) => set({ labels: { submit } }, "submit")} /></Setting>
        <Setting title="While sending"><Text value={p.labels.submitting ?? ""} invalid={labelInvalid("submitting")} placeholder="Same as Send" onChange={(v) => set({ labels: { submitting: v.trim() ? v : undefined } }, "submitting")} /></Setting>
        {(p.saveResume || p.labels.saveLater !== undefined) && <Setting title="Save and finish later"><Text value={p.labels.saveLater ?? ""} invalid={labelInvalid("saveLater")} placeholder="Save and finish later" onChange={(v) => set({ labels: { saveLater: v.trim() ? v : undefined } }, "saveLater")} /></Setting>}
      </Group>
      <FormMessages def={def} set={(k, v) => ed.apply((d) => setMessage(d, k, v), `settings:messages.${k}`)} />
      <Group title="Prices" description={priced ? "Prices are on your questions. These apply to the whole order." : leftOver ? "Nothing in this form has a price now, so these do nothing until something does." : "Prices go on your questions. A charge or discount here is for the whole order."}>
        <Problems list={ed.problems.filter((x) => x.setting === "tax" || x.setting === "minimum" || x.setting === "currency")} />
        {(usesMoney(def) || def.currency) && (
          <Setting title="Currency" description={def.currency ? `This form charges in ${def.currency}, not your site’s ${ed.siteCurrency}.` : `Your site’s currency, set in Site details. Pick another only for this form.`}>
            <Select label="Currency" value={def.currency ?? ""} onChange={(c) => setOrder({ currency: c || undefined })}
              options={[{ value: "", label: `Site default (${ed.siteCurrency})`, group: "This site" }, ...currencyChoices(formatLocale(def.locale))]} />
          </Setting>
        )}
        {(priced || def.minimum) && (
          <Setting title="Minimum charge" description={def.minimum ? `Orders under ${money(def.minimum.amount)} are charged ${money(def.minimum.amount)}, shown as its own line.` : "The least an order costs. Empty for none."} tag={<PlanTag c="calculations" />}>
            <Gate c="calculations"><NumberInput ariaLabel="Minimum charge" placeholder="None" min={0} step={1} value={def.minimum?.amount}
              onChange={(n) => setOrder({ minimum: n && n > 0 ? { amount: n, label: def.minimum?.label ?? MINIMUM } : undefined }, "minimum")} /></Gate>
          </Setting>
        )}
        {def.minimum && (
          <Setting title="Its line says"><Named label="The minimum’s line says" usual={MINIMUM} why={`Back to “${MINIMUM}”.`} value={def.minimum.label} onChange={(label) => setOrder({ minimum: { ...def.minimum!, label } }, "minimum-label")} /></Setting>
        )}
        {(priced || def.tax) && (
          <Setting title={tax} description={def.tax ? `${def.tax.percent}% ${def.tax.inclusive ? "is already in your prices, and shown in the summary" : "is added to the total"}.` : `Show ${/^[A-Z]+$/.test(tax) ? tax : tax.toLowerCase()} in the total. Empty for none.`} tag={<PlanTag c="calculations" />}>
            <Gate c="calculations"><NumberInput ariaLabel={`${tax} percent`} placeholder="%" min={0} max={100} step={0.5} value={def.tax?.percent}
              onChange={(n) => setOrder({ tax: n && n > 0 ? { percent: Math.min(100, n), label: def.tax?.label ?? tax, inclusive: def.tax?.inclusive ?? taxIncluded(def.locale) } : undefined }, "tax")} /></Gate>
          </Setting>
        )}
        {def.tax && (
          <>
            <Setting title="Its line says"><Named label={`${tax}’s line says`} usual={tax} why={`Back to “${tax}”.`} value={def.tax.label} onChange={(label) => setOrder({ tax: { ...def.tax!, label } }, "tax-label")} /></Setting>
            <Setting title="Your prices">
              <Segmented label="Your prices" value={def.tax.inclusive ? "in" : "out"} onChange={(v) => setOrder({ tax: { ...def.tax!, inclusive: v === "in" } })}
                options={[{ value: "in", label: `Include ${def.tax.label}` }, { value: "out", label: "Add it on top" }]} />
            </Setting>
          </>
        )}
        <Charges def={def} problems={ed.problems} list={def.charges ?? []} currency={currency} priced={priced} onChange={(list, k) => setOrder({ charges: list }, k)} />
      </Group>
      <Place ed={ed} />
      <Calculations ed={ed} />
      <Group title="Badge">
        <Setting title="Seaforms badge" description={p.badge ? "A small “Made with Seaforms” link beside the form’s buttons. Leaving it on helps spread the word." : "Off: no link on the form."} tag={badgeHeld ? <PlanTag c="no-badge" /> : undefined}>
          <Toggle label="Show the badge" on={p.badge} onChange={(badge) => { if (!badge && badgeHeld) return planned.ask("no-badge"); set({ badge }); }} />
        </Setting>
      </Group>
      <AsTemplate ed={ed} api={api} />
    </div>
  );
}

/** How long the form says it takes, when its own count from the questions isn't right. One kept to the second reads to a tenth of a minute, and stays as it is until it's changed. */
function Minutes({ def, onChange }: { def: Doc["def"]; onChange: (seconds: number | undefined) => void }) {
  const own = def.presentation.estimatedSeconds;
  const box = useRefusal(own);
  const tenth = (n: number) => Math.round(n * 10) / 10;
  const { estimatedSeconds: _, ...asked } = def.presentation;
  return (
    <Setting title="Minutes" description="Empty to work it out from the questions.">
      <NumberInput ariaLabel="Minutes" min={0.1} step={0.5} placeholder={String(Math.max(1, estimate({ ...def, presentation: asked }).minutes))} value={own === undefined ? undefined : Math.max(0.1, tenth(own / 60))} invalid={box.invalid} onBlur={box.onBlur}
        onChange={(n) => box.take(n !== undefined && tenth(n) <= 0 ? "Write more than nothing, like 0.5 for half a minute." : undefined, () => onChange(n === undefined ? undefined : Math.round(tenth(n) * 60)))} />
      {box.said}
    </Setting>
  );
}

/** Where the form is: the site's time zone and region (Site details), unless this form is somewhere else. */
function Place({ ed }: { ed: Editor }) {
  const { locale, timezone } = ed.doc.def;
  const { siteLocale, siteTimezone } = ed;
  const ownZone = !!siteTimezone && timezone !== siteTimezone, ownLocale = !!siteLocale && locale !== siteLocale;
  // The site's own choice first, as with the currency; a site that has none yet offers just the list.
  const offer = (siteDefault: string | null, all: { value: string; label: string; group: string }[]) =>
    [...(siteDefault ? [{ value: "", label: siteDefault, group: "This site" }] : []), ...all];
  return (
    <Group title="Time and region">
      <Problems list={ed.problems.filter((x) => x.setting === "timezone" || x.setting === "locale")} />
      <Setting title="Time zone" description={ownZone ? `This form runs on ${timeZoneName(timezone)} time, not your site’s ${timeZoneName(siteTimezone)}.` : "When “today” starts and ends for date questions and rules."}>
        <Select label="Time zone" value={siteTimezone && !ownZone ? "" : timezone} onChange={(v) => ed.apply((d) => updateRegion(d, { timezone: v || siteTimezone! }))}
          options={offer(siteTimezone && `Site default (${timeZoneName(siteTimezone)})`, timeZoneChoices(timezone))} />
      </Setting>
      {/* The site's region is named in the line under it, which wraps: "Site default (English (United States))" doesn't fit the box. */}
      <Setting title="Region" description={ownLocale ? `Dates and prices are written for ${localeName(locale)}, not your site’s ${localeName(siteLocale)}.` : `How dates, times and prices are written${siteLocale ? `: your site’s, ${localeName(siteLocale)}` : ""}. Your own words stay as they are.`}>
        <Select label="Region" value={siteLocale && !ownLocale ? "" : locale} onChange={(v) => ed.apply((d) => updateRegion(d, { locale: v || siteLocale! }))}
          options={offer(siteLocale && "Site default", localeChoices(locale))} />
      </Setting>
    </Group>
  );
}

/** What the form's called, and on a site built with code, the name of its file. */
function Naming({ ed }: { ed: Editor }) {
  const [name, setName] = useState(ed.name);
  const [slug, setSlug] = useState(ed.slug);
  const [problem, setProblem] = useState("");
  useEffect(() => setName(ed.name), [ed.name]);
  useEffect(() => setSlug(ed.slug), [ed.slug]);
  const save = async (input: { name?: string; slug?: string }) => {
    setProblem("");
    try { await ed.rename(input); } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); }
  };
  const saveName = () => {
    const next = name.trim();
    if (!next) { setName(ed.name); return; }
    if (next !== ed.name) void save({ name: next });
  };
  const saveSlug = () => {
    if (slug === ed.slug) { setProblem(""); return; }
    if (!FORM_SLUG.test(slug)) { setProblem("A file name is lower-case letters, numbers and dashes, like project-enquiry."); return; }
    void save({ slug });
  };
  return (
    <Group title="Name">
      <Setting title="Form name" description="What you and your team see. It isn’t on the form, though an email or receipt to a visitor can use it.">
        <Text value={name} onChange={setName} onBlur={saveName} ariaLabel="Form name" maxLength={80} />
      </Setting>
      {ed.code && (
        <Setting title="File name" description={`In your code: ${ed.slug}${FORM_FILE_SUFFIX}. Renaming the form leaves it as it is, so your imports keep working.`}>
          <Text value={slug} onChange={setSlug} onBlur={saveSlug} ariaLabel="File name" mono maxLength={80} invalid={!!slug && !FORM_SLUG.test(slug)} />
        </Setting>
      )}
      {problem && <p className="sfb-error" role="alert">{problem}</p>}
    </Group>
  );
}

/**
 * Save as a template (api.md §8.3b): this form, with its latest changes saved first, as one of the
 * workspace's own templates, to start new forms from on any of its sites. On Agency; other plans
 * see what it is and the way to Billing.
 */
function AsTemplate({ ed, api }: { ed: Editor; api: SeaformsApi }) {
  const plan = usePlan();
  const offered = !plan.id || PLANS[plan.id].templates;
  const [name, setName] = useState(ed.name);
  const [state, setState] = useState<{ kind: "idle" | "saving" } | { kind: "saved"; name: string } | { kind: "problem"; message: string }>({ kind: "idle" });
  const save = async () => {
    setState({ kind: "saving" });
    try {
      if (!(await ed.saveNow())) throw new Error("Fix the highlighted problem first, so the template has your latest changes.");
      const t = await api.saveTemplate(ed.formId, name.trim());
      setState({ kind: "saved", name: t.name });
    } catch (e) { setState({ kind: "problem", message: e instanceof Error ? e.message : String(e) }); }
  };
  const says = !offered ? "Start new forms from this one on any of your sites. Your own templates are on Agency."
    : state.kind === "saved" ? `Saved as “${state.name}”. It’s in New form on every one of your sites.`
    : "Start new forms from this one on any of your sites, with every question, step and rule.";
  return (
    <Group title="Template">
      <Setting title="Save as a template" description={says} tag={offered ? undefined : <span className="sfb-plan-tag">{PLANS[TEMPLATES_PLAN].name}</span>}>
        {offered ? (
          <span className="sfb-actions">
            <Text value={name} onChange={(v) => { setName(v); if (state.kind !== "saving") setState({ kind: "idle" }); }} ariaLabel="Template name" maxLength={80} />
            <Button onClick={() => void save()} busy={state.kind === "saving"} disabled={!name.trim() || state.kind === "saved"}>{state.kind === "saved" ? "Saved" : "Save"}</Button>
          </span>
        ) : plan.billing ? <UpgradeLink to={TEMPLATES_PLAN} className="sfb-button" /> : <span />}
      </Setting>
      {state.kind === "problem" && <p className="sfb-error" role="alert">{state.message}</p>}
    </Group>
  );
}

/** What a minimum charge's line says unless it's changed. */
const MINIMUM = "Minimum order";

type Adjustment = NonNullable<Doc["def"]["charges"]>[number];

/** When a charge or discount applies, and how its amount is found: a share of the subtotal, the same amount every time, or a formula. */
export function lineSays(a: Pick<Adjustment, "when" | "amount">): string {
  const orders = a.when ? "Only on orders that match" : "On every order";
  return `${orders}, ${"percent" in a.amount ? "worked out from the subtotal" : "fixed" in a.amount ? "the same amount each time" : "worked out by its formula"}.`;
}

/** Charges and discounts, on every order or only when an answer matches: a card surcharge, a rush fee, a members' discount. */
function Charges({ def, problems, list, currency, priced, onChange }: { def: Doc["def"]; problems: Problem[]; list: Adjustment[]; currency: string; priced: boolean; onChange: (list: Adjustment[], merge?: string) => void }) {
  const plan = usePlan();
  const set = (i: number, patch: Partial<Adjustment>, merge?: string) => onChange(list.map((a, n) => (n === i ? { ...a, ...patch } as Adjustment : a)), merge && `charge-${list[i]!.id}-${merge}`);
  const setWhen = (i: number, when: Adjustment["when"], typing?: string) => onChange(list.map((a, n) => {
    if (n !== i) return a;
    const { when: _w, ...rest } = a;
    return when ? { ...rest, when } : rest;
  }), typing && `charge-${list[i]!.id}-when-${typing}`);
  const reads = comparable(def, "charge");
  // A share of nothing is nothing: on a form with no price yet, a first charge is an amount.
  const add = () => onChange([...list, { id: unique("surcharge", names(def), "-"), label: "Surcharge", kind: "surcharge", amount: priced ? { percent: 2 } : { fixed: 10 } }]);
  return (
    <>
      {list.map((a, i) => {
        const kind = "percent" in a.amount ? "percent" : "fixed" in a.amount ? "fixed" : "expr";
        return (
          <div key={a.id} className="sfb-owner" role="group" aria-label={a.label}>
            <Problems list={problems.filter((p) => p.charge === a.id)} />
            <Setting title="Extra line" description={lineSays(a)}>
              <Named label="What the line says" value={a.label} why="The line needs some words, so its last ones are back." onChange={(label) => set(i, { label }, "label")} />
            </Setting>
            <Setting title="Kind" description={a.kind === "surcharge" ? "Added to the order." : "Taken off the order."}>
              <Segmented label={`${a.label}: charge or discount`} value={a.kind} onChange={(kind) => set(i, { kind })}
                options={[{ value: "surcharge", label: "Charge" }, { value: "discount", label: "Discount" }]} />
            </Setting>
            <Setting title="How much" description={kind === "percent" ? "A share of the subtotal." : kind === "fixed" ? `An amount in ${currency}.` : `Worked out from the answers, in ${currency}. Less than 0 counts as nothing.`}>
              <div className="sfb-amount">
                <Segmented label={`${a.label}: percent, amount or formula`} value={kind} options={[{ value: "percent", label: "%" }, { value: "fixed", label: currency }, { value: "expr", label: "Formula", tag: <PlanBadge c="calculations" /> }]}
                  onChange={(k) => {
                    if (k === kind) return;
                    if (k === "expr") plan.tried("calculations");
                    set(i, { amount: k === "expr" ? { expr: "fixed" in a.amount ? String(a.amount.fixed) : startExpr(reads, { calculation: true }) } : asShare(k, "expr" in a.amount ? undefined : a.amount) });
                  }} />
                {"expr" in a.amount ? null : <ShareBox label={`${a.label}: how much`} value={a.amount} onChange={(amount, k) => set(i, { amount }, k)} />}
              </div>
            </Setting>
            {"expr" in a.amount && <FormulaEditor round={false} reads={reads} name={a.label} value={a.amount.expr} onChange={(expr, k) => set(i, { amount: { expr } }, k)} />}
            <Setting title="Only when" description={a.kind === "surcharge" ? "Like a rush fee, only when Delivery is Rush." : "Like 10% off, only when they’re a member."} wide tag={<PlanTag c="calculations" />}>
              <Gate c="calculations">
                <ConditionEditor def={def} reads={reads} value={a.when} empty="Every order" says="Applies when" onChange={(when, k) => setWhen(i, when, k)} />
              </Gate>
            </Setting>
            <div className="sfb-group-foot sfb-owner-foot"><button type="button" className="sfb-link sfb-link-danger" onClick={() => onChange(list.filter((_, n) => n !== i))}>Remove this line</button></div>
          </div>
        );
      })}
      {list.length < LIMITS.lines
        ? <div className="sfb-group-foot"><Gate c="calculations"><button type="button" className="sfb-link" onClick={add}>+ Add a charge or discount</button></Gate><PlanTag c="calculations" /></div>
        : <p className="sfb-hint sfb-pad">A form can have {LIMITS.lines} charges and discounts, and this one has them all.</p>}
    </>
  );
}

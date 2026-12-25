/** Mailchimp, Kit and Klaviyo in Integrations: where people go, what's sent about them and who's added. */
import { appName, falseOptIn, KEEPS_PROFILES, MAX_PROPERTIES, newsletterIntegration, newsletterOptIn, optInParts, optInQuestions, optInTick, optInWhen, PROPERTY_NAME_MAX, propertyOf, propertyQuestions, propertyTarget, tagQuestions, TAGS_BY_ANSWER, type Condition, type FormDefinition } from "@seaforms/core";
import { Fragment, useEffect, useState } from "react";
import type { Choice, Connection } from "../../api.ts";
import { fields } from "../../model.ts";
import { Named } from "../Amount.tsx";
import { Button, Select, Setting, Text, Toggle } from "../controls.tsx";
import { ListInput } from "../ListInput.tsx";
import { plain } from "../words.ts";
import { ChosenElsewhere } from "./crm.tsx";
import { listSays, NeedsConnecting, SendTest, SendWhen, targetTest, UseHead, useLiveForm, withWhen, withWho, type Field, type Integration, type PutUse, type Use } from "./parts.tsx";

export const NEWSLETTER_KINDS = { mailchimp: ["audiences"], kit: ["forms", "tags"], klaviyo: ["lists"] } as const;
const NO_OPT_IN = "__none";
const NONE = "__none", ALWAYS = "__always";

/**
 * Who an integration takes: the one opt-in every kind has, its `when` (core's opt-in.ts). A newsletter
 * adds only the people it lets in, and everyone with none. One that keeps everyone (a CRM, or Klaviyo: core's
 * KEEPS_PROFILES) takes everyone, and this says only who's marked subscribed: with none, nobody. A box
 * that can't be a choice is never offered; a rule of the form's own (a template's "under $1k and
 * ticked") is kept as it is. Whether they're in is decided as they send the form.
 */
export function WhoOptsIn({ g, def, consents, onChange }: { g: Integration; def: FormDefinition; consents: Field[]; onChange: (when: Condition | undefined) => void }) {
  if (!consents.length && !g.when && KEEPS_PROFILES.has(g.provider)) return null;
  // One that keeps everyone subscribes nobody without a tick (core's `subscribes`): the form itself is never their yes.
  const keeps = KEEPS_PROFILES.has(g.provider);
  const label = (f: Field) => ("label" in f && f.label ? plain(String(f.label)) : f.key);
  // The box they tick, and for a newsletter any other rule beside it. One that keeps everyone takes only a tick on its own.
  const parts = keeps ? { tick: optInTick(g.when, def) ?? undefined } : optInParts(g.when, def);
  const bad = falseOptIn(g.when, def);
  const boxes = [...consents, ...(parts.tick && !consents.some((f) => f.key === parts.tick!.key) ? [parts.tick as Field] : [])];
  // None; one tick box; for one that keeps everyone, a rule of the form's own; or a box that can't be a choice, which lets nobody in until it's changed.
  const who = !g.when ? NO_OPT_IN : bad ? "" : parts.tick ? parts.tick.key : keeps ? "__rule" : NO_OPT_IN;
  const none = { value: NO_OPT_IN, label: keeps ? "Nobody" : "Everyone who sends the form" };
  const says = who === "" ? "Nobody, until you choose."
    : who === NO_OPT_IN ? (keeps ? "Nobody is marked subscribed to your marketing." : parts.rest ? "Everyone the rule below lets in." : "Everyone who sends the form.")
    // One that keeps everyone subscribes only on a tick (core's optInTick): a rule marks nobody.
    : who === "__rule" ? "Nobody: only a tick on a box about hearing from you marks someone subscribed. Choose the box."
    : keeps ? "Only people who tick it are marked subscribed to your marketing. Nobody else’s is changed." : `Only people who tick it${parts.rest ? ", when the rule below is right too" : ""}. Nobody else is sent.`;
  // A rule that's only the box that can't be a choice is what's being changed; anything more stays, to be read and changed under it.
  const rest = bad && g.when && "field" in g.when ? undefined : parts.rest;
  return (
    <>
      {(consents.length > 0 || g.when) && (
        <Setting title={keeps ? "Who’s marked subscribed" : "Who’s added"} description={says}>
          <Select label={keeps ? "Who's marked subscribed" : "Who's added"} value={who} placeholder={keeps ? "Choose who’s marked subscribed" : "Choose who’s added"}
            options={[...(keeps ? [none] : []), ...boxes.map((f) => ({ value: f.key, label: `People who tick “${label(f)}”` })), ...(who === "__rule" ? [{ value: "__rule", label: "This form’s rule (marks nobody)" }] : []), ...(keeps ? [] : [none])]}
            onChange={(k) => { if (k !== "__rule") onChange(optInWhen(k === NO_OPT_IN ? undefined : k, rest)); }} />
        </Setting>
      )}
      {!keeps && <SendWhen title="And only when" description="Any other rule, like the kind of enquiry." empty="No other rule" value={rest} onChange={(next) => onChange(optInWhen(bad ? undefined : parts.tick?.key, next))} />}
    </>
  );
}

/**
 * One of a person's own details at the newsletter: a question's answer, or the same words for everyone
 * ("Always"), or nothing. `keep`: what else stays right when it changes.
 */
function Detail({ title, description, label, none, questions, source, onChange }: { title: string; description: string; label: string; none: string; questions: Field[]; source: Integration["mapping"][number]["source"] | undefined; onChange: (s: { field: string } | { const: string } | undefined, /** Why it can't be saved yet: what was there stays until it can. */ wait?: string) => void }) {
  const [always, setAlways] = useState(false);
  const words = source && "const" in source ? String(source.const) : "";
  const own = always || !!words;
  const key = source && "field" in source ? source.field : undefined;
  const wait = `Write the words to send, under ${title}, or choose something else there.`;
  return (
    <Setting title={title} description={description}>
      <div className="sfb-stack">
        <Select label={label} value={own ? ALWAYS : key ? `q:${key}` : NONE}
          options={[{ value: NONE, label: none }, ...questions.map((f) => ({ value: `q:${f.key}`, label: plain(f.label) || f.key })), ...(key && !questions.some((f) => f.key === key) ? [{ value: `q:${key}`, label: "A question that’s gone", disabled: true }] : []), { value: ALWAYS, label: "Always the same words" }]}
          onChange={(v) => { setAlways(v === ALWAYS); if (v === ALWAYS) onChange(undefined, wait); else onChange(v.startsWith("q:") ? { field: v.slice(2) } : undefined); }} />
        {own && <Text ariaLabel={`${title}: always these words`} value={words} placeholder="The words to send for everyone" autoFocus={!words} onChange={(v) => { setAlways(true); if (v.trim()) onChange({ const: v }); else onChange(undefined, wait); }} />}
      </div>
    </Setting>
  );
}

/**
 * Mailchimp, Kit or Klaviyo on this form, made from what the form asks (core's newsletterIntegration,
 * as the AI tools make it): switch it on, then where people go (an audience, a Kit form and tag, or a
 * Klaviyo list), which answers give their email and name (and for Klaviyo their phone, and the
 * answers kept on their profile), and who's added (`<WhoOptsIn>`): by default only people who tick
 * the form's question about hearing from you. Klaviyo keeps everyone's profile, and that says only
 * who's subscribed: with no tick, nobody is. With no such question it says so plainly, and offers to add one.
 * Mailchimp asks them to confirm first unless switched off; a Klaviyo list does if it's set to in Klaviyo.
 */
export function NewsletterRow({ c, onAddOptIn, g, use, elsewhere, onUseAccount, onChange }: { c: Connection; onAddOptIn: () => Promise<string>; g: Integration | undefined; use: Use; elsewhere: boolean; onUseAccount: (integrationId: string) => Promise<void>; onChange: PutUse }) {
  const { api, def, formId, formName, usable: onPage } = useLiveForm();
  const kinds = NEWSLETTER_KINDS[c.provider as keyof typeof NEWSLETTER_KINDS];
  const [choices, setChoices] = useState<Record<string, Choice[] | "error">>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!g) return;
    let current = true;
    for (const k of kinds) if (!(k in choices)) api.choices(c.id, k).then((list) => { if (current) setChoices((was) => ({ ...was, [k]: list })); }, () => { if (current) setChoices((was) => ({ ...was, [k]: "error" })); });
    return () => { current = false; };
  }, [api, c.id, g ? 1 : 0]);  // eslint-disable-line react-hooks/exhaustive-deps
  const all = [...fields(def)] as Field[];
  const emails = all.filter((f) => f.type === "email");
  const texts = all.filter((f) => f.type === "text");
  // On the page already (or nothing's published): the server can check a condition on it.
  const usable = (f: Field) => onPage(f.key);
  const possible = optInQuestions(def) as Field[];
  const consents = possible.filter(usable);
  const waiting = possible.filter((f) => !usable(f));
  const nice = appName(c.provider);
  // The question just added here counts as soon as the server can check it (on a published form, once it's updated).
  const [added, setAdded] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (!added || !g || optInParts(g.when, def).tick || !consents.some((f) => f.key === added)) return;
    setAdded(null);
    onChange({ ...g, when: optInWhen(added, profiles ? undefined : g.when)! });
  });  // eslint-disable-line react-hooks/exhaustive-deps
  const addQuestion = async () => {
    setAdding(true);
    try { setAdded(await onAddOptIn()); } finally { setAdding(false); }
  };
  const label = (f: Field) => ("label" in f && f.label ? plain(String(f.label)) : f.key);

  const choosable = tagQuestions(def).filter((f) => usable(f as Field)) as Field[];
  const tagging = TAGS_BY_ANSWER.has(c.provider) && (choosable.length > 0 || !!g?.options.tagsFrom);

  // Klaviyo keeps everyone's profile: its opt-in says who's subscribed, not who's sent (core's KEEPS_PROFILES).
  const profiles = KEEPS_PROFILES.has(c.provider);
  const phones = all.filter((f) => f.type === "phone");

  // Switching on picks the first audience, list or Kit form straight away, so it works as soon as it's on.
  const switchOn = async (on: boolean) => {
    if (!on) return onChange(null);
    setBusy(true);
    const got: Record<string, Choice[] | "error"> = {};
    for (const k of kinds) got[k] = await api.choices(c.id, k).catch(() => "error" as const);
    setChoices(got);
    setBusy(false);
    const first = (k: string) => (Array.isArray(got[k]) ? (got[k] as Choice[])[0]?.value : undefined);
    onChange(newsletterIntegration(c, def, c.provider === "kit" ? { form: first("forms") } : { list: first(kinds[0]!) }, usable));
  };
  useEffect(() => { if (use.extra && !g) void switchOn(true); }, []);  // eslint-disable-line react-hooks/exhaustive-deps
  const o = (g?.options ?? {}) as { list?: string; form?: string; tag?: string; doubleOptIn?: boolean; tags?: string[]; tagsFrom?: string };
  const setOptions = (patch: Partial<typeof o>) => g && onChange({ ...g, options: Object.fromEntries(Object.entries({ ...o, ...patch }).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length))) });
  const mappedField = (target: string) => g?.mapping.find((m) => m.target === target)?.source;
  const setMapped = (target: string, key: string) => g && onChange({ ...g, mapping: [...g.mapping.filter((m) => m.target !== target), ...(key ? [{ target, source: { field: key } }] : [])] });
  const mappedKey = (target: string) => (mappedField(target) as { field?: string } | undefined)?.field;
  const setDetail = (target: string, source: { field: string } | { const: string } | undefined, wait?: string) => g && onChange(wait ? g : { ...g, mapping: [
    ...g.mapping.filter((m) => m.target !== target
      // A last name never goes without a first name, or from the same question.
      && !(target === "first_name" && m.target === "last_name" && (!source || ("field" in source && "field" in m.source && m.source.field === source.field)))),
    ...(source ? [{ target, source }] : [])] }, wait);
  // A Klaviyo profile's properties: the questions not already its email, name or phone, at most MAX_PROPERTIES of them.
  const own = new Set(["email", "first_name", "last_name", "phone_number"].map(mappedKey).filter((k): k is string => !!k));
  const properties = profiles ? propertyQuestions(def, own).filter((q) => usable(q.field as Field)) : [];
  const propertyFor = (key: string) => g?.mapping.find((m) => propertyOf(m.target) && (m.source as { field?: string }).field === key);
  const keepProperty = (q: { key: string; name: string }, on: boolean) => g && onChange({ ...g, mapping: [...g.mapping.filter((m) => !(propertyOf(m.target) && (m.source as { field?: string }).field === q.key)), ...(on ? [{ target: propertyTarget(q.name), source: { field: q.key } }] : [])] });
  type Mapped = Integration["mapping"][number];
  const swap = (m: Mapped, next: Mapped) => g && onChange({ ...g, mapping: g.mapping.map((x) => (x === m ? next : x)) });
  const rename = (m: Mapped, name: string) => swap(m, { ...m, target: propertyTarget(name) });
  /** "Form: Contact" to start with, so it can be saved as it is: which form they came from is what these are mostly for. */
  const addOwn = () => {
    if (!g) return;
    const names = new Set(g.mapping.map((m) => propertyOf(m.target)));
    let name = "Form";
    for (let n = 2; names.has(name); n++) name = `Form ${n}`;
    onChange({ ...g, mapping: [...g.mapping, { target: propertyTarget(name), source: { const: formName } }] });
  };
  const propertiesFull = (g?.mapping.filter((m) => propertyOf(m.target)).length ?? 0) >= MAX_PROPERTIES;
  const pick = (kind: string, value: string | undefined, onPick: (v: string) => void, title: string, optional = false) => {
    const list = choices[kind];
    return (
      <Setting title={title} description={listSays(list ?? null, nice, `Nothing in your ${nice} account yet.`)}>
        <Select label={title} value={value && Array.isArray(list) && list.some((x) => x.value === value) ? value : ""} placeholder={optional ? "None" : "Choose one"}
          options={[...(optional && value ? [{ value: "__none", label: "None" }] : []), ...(Array.isArray(list) ? list : []).map((x) => ({ value: x.value, label: x.detail ? `${x.label} (${x.detail})` : x.label }))]}
          onChange={(v) => onPick(v === "__none" ? "" : v)} />
      </Setting>
    );
  };

  return (
    <>
      <UseHead use={use} logo={c.provider} title={c.name} description={withWho(c.account ?? nice, c)} label={`Add people to ${c.name}`} on={!!g} onToggle={(on) => { if (!busy) void switchOn(on); }} />
      {busy && !g && <p className="sfb-group-note" role="status">Loading your {nice} account…</p>}
      {g && (
        <div className="sfb-subsettings">
          {c.status === "needs_reauth" && profiles && <NeedsConnecting nice={nice} waiting="sign-ups" />}
          {elsewhere && <ChosenElsewhere c={c} onUse={() => onUseAccount(g.id)} />}
          {c.provider === "mailchimp" ? pick("audiences", o.list, (list) => setOptions({ list }), "Audience")
            : c.provider === "klaviyo" ? pick("lists", o.list, (list) => setOptions({ list }), "List")
            : <>{pick("forms", o.form, (form) => setOptions({ form }), "Kit form", true)}{pick("tags", o.tag, (tag) => setOptions({ tag }), "Tag", true)}</>}
          {emails.length === 0
            ? <p className="sfb-error">This form has no email question, so nobody can be added. Add one in Build.</p>
            : emails.length > 1 && (
              <Setting title="Their email">
                <Select label="Email question" value={(mappedField("email") as { field?: string } | undefined)?.field ?? ""} options={emails.map((f) => ({ value: f.key, label: label(f) }))} onChange={(k) => setMapped("email", k)} />
              </Setting>
            )}
          <Detail title="Their name" description="Sent as their first name." label="Name question" none="Don’t send a name" questions={texts} source={mappedField("first_name")} onChange={(x, wait) => setDetail("first_name", x, wait)} />
          {g.provider !== "kit" && (!!mappedField("last_name") || !!mappedField("first_name")) && (
            <Detail title="Their last name" description="Sent as their last name." label="Last name question" none="Don’t send a last name" questions={texts.filter((f) => f.key !== mappedKey("first_name"))} source={mappedField("last_name")} onChange={(x, wait) => setDetail("last_name", x, wait)} />
          )}
          {profiles && (phones.length > 0 || !!mappedField("phone_number")) && (
            <Detail title="Their phone" description="An international number (+61 4…), or a local one on a question with a default country, goes in their profile’s phone; any other is kept as a property." label="Phone question" none="Don’t send a phone" questions={phones} source={mappedField("phone_number")} onChange={(x, wait) => setDetail("phone_number", x, wait)} />
          )}
          <WhoOptsIn g={g} def={def} consents={consents} onChange={(when) => onChange(withWhen(g, when))} />
          {!g.when && (
            <div className="sfb-group-note">
              <p>{profiles ? `Everyone who fills it in gets a ${nice} profile, and nobody is subscribed to your list${newsletterOptIn(def) ? " until you choose the box they tick." : ": this form doesn’t ask if they want to hear from you."}` : `Everyone who fills it in will be added to ${nice}${newsletterOptIn(def) ? "." : ": this form doesn’t ask if they want to hear from you."}`}</p>
              {!newsletterOptIn(def) && <div style={{ marginTop: 8 }}><Button disabled={adding} onClick={() => void addQuestion()}>{adding ? "Adding…" : "Add the question"}</Button></div>}
              {waiting.length > 0 && <p style={{ marginTop: 8 }}>“{label(waiting[0]!)}” is in your draft. {added ? `Update the page, and only people who tick it are ${profiles ? "subscribed" : "added"}.` : "Update the page, then choose it here."}</p>}
            </div>
          )}
          {properties.length > 0 && (
            <>
              <p className="sfb-group-note">Kept on their {nice} profile, named for each question, so you can segment on them{properties.length > MAX_PROPERTIES ? ` (up to ${MAX_PROPERTIES} answers)` : ""}:</p>
              {propertiesFull && properties.length > MAX_PROPERTIES && <p className="sfb-group-note">{nice} keeps {MAX_PROPERTIES} answers from a form at most. Switch one off to keep another.</p>}
              {properties.map((q) => {
                const on = !!propertyFor(q.key);
                const kept = propertyFor(q.key);
                return (
                  <Fragment key={q.key}>
                    <Setting title={q.name}>
                      <Toggle label={`Keep “${q.name}” on their profile`} on={on} disabled={!on && propertiesFull} onChange={(v) => keepProperty(q, v)} />
                    </Setting>
                    {kept && <Setting title="Saved as" description={`Its name on their ${nice} profile.`}><Named label={`“${q.name}” is saved as`} value={propertyOf(kept.target)!} usual={q.name} maxLength={PROPERTY_NAME_MAX} why="It needs a name, so it’s the question’s again." onChange={(v) => rename(kept, v)} /></Setting>}
                  </Fragment>
                );
              })}
            </>
          )}
          {g.mapping.filter((m) => propertyOf(m.target) && "const" in m.source).map((m, i) => (
            <div key={i} className="sfb-owner" role="group" aria-label={`Property ${propertyOf(m.target)!}`}>
              <Setting title="Saved as" description={`A property on everyone’s ${nice} profile.`}><Named label={`Property ${i + 1} is saved as`} value={propertyOf(m.target)!} maxLength={PROPERTY_NAME_MAX} onChange={(v) => rename(m, v)} /></Setting>
              <Setting title="Always" description="The same words for everyone who sends this form."><Named label={`Property ${i + 1} always says`} value={String((m.source as { const: unknown }).const)} maxLength={500} onChange={(v) => swap(m, { ...m, source: { const: v } })} /></Setting>
              <div className="sfb-group-foot sfb-owner-foot"><button type="button" className="sfb-link sfb-link-danger" onClick={() => onChange({ ...g, mapping: g.mapping.filter((x) => x !== m) })}>Remove this property</button></div>
            </div>
          ))}
          {profiles && !propertiesFull && <div className="sfb-group-foot"><button type="button" className="sfb-link" onClick={addOwn}>+ Add words of your own to their profile</button></div>}
          {tagging && (
            <Setting title="Tag by answer" description={o.tagsFrom ? "Each answer they pick becomes a tag." : "Pick a multiple-choice question."}>
              <Select label="Tag by answer" value={o.tagsFrom ?? NONE}
                options={[{ value: NONE, label: "Off" }, ...choosable.map((f) => ({ value: f.key, label: label(f) })), ...(o.tagsFrom && !choosable.some((f) => f.key === o.tagsFrom) ? [{ value: o.tagsFrom, label: "A question that’s gone", disabled: true }] : [])]}
                onChange={(k) => setOptions({ tagsFrom: k === NONE ? undefined : k })} />
            </Setting>
          )}
          {c.provider === "mailchimp" && (
            <>
              <Setting title="Ask them to confirm" description="Mailchimp emails them a link first. Recommended, and needed in some countries.">
                <Toggle label="Ask them to confirm by email" on={!!o.doubleOptIn} onChange={(on) => setOptions({ doubleOptIn: on })} />
              </Setting>
              <Setting title="Tags" description="Added in Mailchimp. Press Enter after each.">
                <ListInput label="Tags" values={o.tags ?? []} placeholder="Website, Enquiry" split={/[,;\n]+/} maxLength={100} onChange={(tags) => setOptions({ tags })} />
              </Setting>
            </>
          )}
          {emails.length > 0 && c.status !== "needs_reauth" && (
            <div className="sfb-group-foot sfb-actions">
              <SendTest run={targetTest(api, formId, g.id, profiles ? `Profile written for your own email address in ${nice}. A test never subscribes anyone.` : `Added. Look for your own email address in ${nice}.`)} />
            </div>
          )}
        </div>
      )}
    </>
  );
}

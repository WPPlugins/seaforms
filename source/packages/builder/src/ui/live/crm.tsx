/** HubSpot and Pipedrive in Integrations: each person added or brought up to date, and what goes in each of their fields. */
import { accountPicksWords, appName, CRM_CREATES, crmIntegration, crmOptions, crmProblem, fits, optInQuestions, questionHeaders, wholeName, type ColumnSource, type CrmApp, type CrmCreate, type CrmOptions } from "@seaforms/core";
import { useEffect, useState } from "react";
import { ApiProblem, type AppColumn, type Choice, type Connection } from "../../api.ts";
import { Button, Segmented, Select, Setting } from "../controls.tsx";
import { plain } from "../words.ts";
import { WhoOptsIn } from "./newsletter.tsx";
import { listSays, NeedsConnecting, SendTest, targetTest, UseHead, useLiveForm, withWhen, withWho, type Field, type Integration, type PutUse, type Use } from "./parts.tsx";
import { SourcePick } from "./sources.tsx";

const NOT_SENT = "__note";
const NO_SUBSCRIPTION = "__none";

/** Something the form has that isn't a visitor's answer, for one more field: which field, then what goes in it. */
function AddOther({ fields, onAdd, onCancel }: { fields: AppColumn[]; onAdd: (target: string, source: ColumnSource) => void; onCancel: () => void }) {
  const { def } = useLiveForm();
  const [target, setTarget] = useState("");
  const col = fields.find((x) => x.id === target);
  return (
    <div className="sfb-owner" role="group" aria-label="Send something else">
      <Setting title="Field" description="Which of your fields to fill.">
        <Select label="Field to fill" value={target} placeholder="Choose a field" options={fields.map((x) => ({ value: x.id, label: x.name }))} onChange={setTarget} />
      </Setting>
      {col && <SourcePick title="What goes in it" label={`What goes in ${col.name}`} value={undefined} fits={(x) => fits(def, x, col.kind)} questions={false} none="Choose what to send" onChange={(x) => { if (x) onAdd(target, x); }} />}
      <div className="sfb-group-foot sfb-owner-foot"><button type="button" className="sfb-link" onClick={onCancel}>Cancel</button></div>
    </div>
  );
}

/**
 * HubSpot or Pipedrive on this form (core's crm.ts): switch it on, and each person is found by their
 * email and added, or theirs brought up to date. Each question goes in the field of its name, or the
 * one it's clearly for (their name, phone, company: core's autoMapping, as the server and the AI tools
 * do it), and each can be changed or left to the note, which always has every answer. Then, if they
 * like, a deal (in a pipeline and stage) or a lead, and who's marked subscribed: the same opt-in
 * control a newsletter has (its `when`), only people who tick the form's box about hearing from you,
 * never anyone else. Switching on is core's crmIntegration, as the AI tools do it. Send a test adds a
 * person marked [Test].
 */
export function CrmRow({ c, g, use, elsewhere, onUseAccount, onChange }: { c: Connection; g: Integration | undefined; use: Use; /** The server says its pipeline, stage or subscription was chosen in another account. */ elsewhere: boolean; onUseAccount: (integrationId: string) => Promise<void>; onChange: PutUse }) {
  const { api, def, formId, usable } = useLiveForm();
  const app = c.provider as CrmApp;
  const nice = appName(app);
  const [choosing, setChoosing] = useState(false);
  const [columns, setColumns] = useState<AppColumn[] | "error" | null>(null);
  const [pipelines, setPipelines] = useState<Choice[] | "error" | null>(null);
  const [stages, setStages] = useState<Choice[] | "error" | null>(null);
  const [subscriptions, setSubscriptions] = useState<Choice[] | "error" | null>(null);
  const on = !!g || choosing;
  const stale = c.status === "needs_reauth";
  const o = crmOptions(g?.options ?? {});
  useEffect(() => {
    if (!on || stale) return;
    let current = true;
    api.choices(c.id, "fields").then((list) => { if (current) setColumns(list[0]?.columns ?? []); }, () => { if (current) setColumns("error"); });
    return () => { current = false; };
  }, [api, c.id, on, stale]);
  useEffect(() => {
    if (!g || stale || !o.create || o.create === "lead") return;
    let current = true;
    api.choices(c.id, "pipelines").then((list) => { if (current) setPipelines(list); }, () => { if (current) setPipelines("error"); });
    return () => { current = false; };
  }, [api, c.id, !!g, stale, o.create]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!g || stale || o.create !== "deal" || !o.pipeline) return;
    let current = true;
    setStages(null);
    api.choices(c.id, "stages", o.pipeline).then((list) => { if (current) setStages(list); }, () => { if (current) setStages("error"); });
    return () => { current = false; };
  }, [api, c.id, !!g, stale, o.create, o.pipeline]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (app !== "hubspot" || !g || stale || !g.when) return;
    let current = true;
    api.choices(c.id, "subscriptions").then((list) => { if (current) setSubscriptions(list); }, () => { if (current) setSubscriptions("error"); });
    return () => { current = false; };
  }, [api, c.id, app, !!g, stale, !!g?.when]);  // eslint-disable-line react-hooks/exhaustive-deps

  const fieldsThere = Array.isArray(columns) ? columns : [];
  const setOptions = (patch: Partial<CrmOptions>) => g && onChange({ ...g, options: Object.fromEntries(Object.entries({ ...o, ...patch }).filter(([, v]) => v !== undefined && v !== "")) });
  // Switching on matches each question to a field straight away, so it works as soon as it's on.
  const switchOn = async () => {
    setChoosing(true);
    const list = Array.isArray(columns) ? columns : await api.choices(c.id, "fields").then((x) => x[0]?.columns ?? [], () => null);
    if (!list) { setColumns("error"); return; }
    setColumns(list);
    onChange(crmIntegration({ id: c.id, provider: app }, def, list, (f) => usable(f.key)));
    setChoosing(false);
  };
  // One more on the same account matches its fields straight away, as the first did.
  useEffect(() => { if (use.extra && !g && !stale) void switchOn(); }, []);  // eslint-disable-line react-hooks/exhaustive-deps
  const questions = questionHeaders(def).filter((q) => usable(q.key));
  const whole = wholeName(def);
  // A question (or the whole name) and the fields it goes in: one can fill several.
  const rows: { value: string; label: string; source: ColumnSource }[] = [
    ...questions.map((q) => ({ value: `field:${q.key}`, label: plain(q.header), source: { field: q.key } as ColumnSource })),
    ...(whole ? [{ value: "meta:person_name", label: "Their whole name (first and last)", source: { meta: "person_name" } as ColumnSource }] : []),
  ];
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const mapping = g?.mapping ?? [];
  const put = (next: Integration["mapping"]) => g && onChange({ ...g, mapping: next });
  const targetsOf = (s: ColumnSource) => mapping.filter((m) => same(s, m.source)).map((m) => m.target);
  /** Moves what's in `was` (or adds it) to `target`, in its place; whatever filled that field gives it up. */
  const setTarget = (source: Integration["mapping"][number]["source"], was: string | undefined, target: string) => {
    const at = mapping.findIndex((m) => m.target === was && same(m.source, source));
    if (target === NOT_SENT) { if (at >= 0) put(mapping.filter((_, i) => i !== at)); return; }
    put((at < 0 ? [...mapping, { target, source }] : mapping.map((m, i) => (i === at ? { target, source } : m))).filter((m, i, all) => m.target !== target || i === (at < 0 ? all.length - 1 : at)));
  };
  const setSource = (target: string, source: ColumnSource | undefined) => put(source ? mapping.map((m) => (m.target === target ? { target, source } : m)) : mapping.filter((m) => m.target !== target));
  const fieldsFor = (s: ColumnSource, not: string[] = []) => fieldsThere.filter((col) => !not.includes(col.id) && fits(def, s, col.kind)).map((col) => ({ value: col.id, label: col.name, group: col.role ? `Their ${nice} ${app === "hubspot" ? "contact" : "person"}` : "Your fields" }));
  const [second, setSecond] = useState<string | null>(null);   // the question being given another field
  // Everything else that's sent: a detail of the submission, a calculation, the price, words of their own.
  const others = mapping.filter((m) => !rows.some((r) => same(r.source, m.source)));
  const [adding, setAdding] = useState(false);
  const free = fieldsThere.filter((col) => !mapping.some((m) => m.target === col.id) && (["number", "text", "title", "url", "date"] as const).some((k) => k === col.kind));
  const problem = g ? crmProblem(g, def) : null;
  const tickable = (optInQuestions(def) as Field[]).filter((f) => usable(f.key));
  const creates = CRM_CREATES[app];
  const loading = (list: unknown, what: string) => listSays(list, nice, `No ${what} in ${nice} yet.`);
  return (
    <>
      <UseHead use={use} logo={app} title={c.name} description={withWho(c.account ?? nice, c)} plan={`integration:${app}`} label={`Add each person to ${nice}`} on={on} onToggle={(next) => { if (next) void switchOn(); else { setChoosing(false); onChange(null); } }} />
      {on && (
        <div className="sfb-subsettings">
          {stale ? <NeedsConnecting nice={nice} waiting="people" /> : columns === "error" ? <p className="sfb-error">{listSays("error", nice)}</p> : !g ? <p className="sfb-group-note">Loading your {nice} fields…</p> : (
            <>
              <p className="sfb-group-note">Each person is found by their email, then added or brought up to date. Choose where each answer goes; every answer is in a note on them too.</p>
              {rows.map((r) => (
                <Setting key={r.value} title={r.label}>
                  <div className="sfb-stack">
                    {(targetsOf(r.source).length ? targetsOf(r.source) : [undefined]).map((at, i) => (
                      <Select key={i} label={`Where “${r.label}” goes in ${nice}${i ? `, ${i + 1}` : ""}`} value={at ?? NOT_SENT} options={[{ value: NOT_SENT, label: i ? "Not a second field" : "Only in the note", group: "" }, ...fieldsFor(r.source, targetsOf(r.source).filter((t) => t !== at)), ...(at && !fieldsThere.some((col) => col.id === at) ? [{ value: at, label: "A field that’s gone", group: "Chosen now" }] : [])]} onChange={(v) => setTarget(r.source, at, v)} />
                    ))}
                    {second === r.value
                      ? <Select label={`Another ${nice} field for “${r.label}”`} value="" placeholder="Choose another field" options={fieldsFor(r.source, mapping.map((m) => m.target))} onChange={(v) => { setSecond(null); setTarget(r.source, undefined, v); }} />
                      : targetsOf(r.source).length > 0 && fieldsFor(r.source, mapping.map((m) => m.target)).length > 0 && <button type="button" className="sfb-link" aria-label={`Put “${r.label}” in another field too`} onClick={() => setSecond(r.value)}>+ Another field</button>}
                  </div>
                </Setting>
              ))}
              {others.map((m) => {
                const col = fieldsThere.find((x) => x.id === m.target);
                return <SourcePick key={m.target} title={col?.name ?? "A field that’s gone"} {...(col ? { description: `Your ${nice} field.` } : {})} label={`What goes in ${col?.name ?? "a field that’s gone"}`} value={m.source} fits={(x) => !!col && fits(def, x, col.kind)} questions={false} none="Nothing (take it off)" onChange={(x) => setSource(m.target, x)} />;
              })}
              {adding ? <AddOther fields={free} onAdd={(target, source) => { setAdding(false); put([...mapping, { target, source }]); }} onCancel={() => setAdding(false)} />
                : free.length > 0 && <div className="sfb-group-foot"><button type="button" className="sfb-link" onClick={() => setAdding(true)}>+ Send something else</button></div>}
              {problem && <p className={problem.severity === "error" ? "sfb-error" : "sfb-group-note"}>{problem.message}</p>}
              {elsewhere && <ChosenElsewhere c={c} onUse={() => onUseAccount(g.id)} />}
              <Setting title="Also add" description={o.create === "deal" ? "A deal for each submission, linked to them, named for them and this form." : o.create === "lead" ? "A lead for each submission, linked to them, named for them and this form." : "Just the person, and the note."}>
                <Segmented label="Also add" value={o.create ?? "none"} options={[{ value: "none", label: "Nothing" }, ...creates.map((x) => ({ value: x, label: x === "deal" ? "A deal" : "A lead" }))]}
                  onChange={(v) => setOptions(v === "none" ? { create: undefined, pipeline: undefined, stage: undefined } : { create: v as CrmCreate, ...(v === "lead" ? { pipeline: undefined, stage: undefined } : {}) })} />
              </Setting>
              {o.create === "deal" && (
                <Setting title="Pipeline" description={loading(pipelines, "pipelines")}>
                  <Select label={`${nice} pipeline`} value={o.pipeline && Array.isArray(pipelines) && pipelines.some((p) => p.value === o.pipeline) ? o.pipeline : ""} placeholder="Choose a pipeline"
                    options={(Array.isArray(pipelines) ? pipelines : []).map((p) => ({ value: p.value, label: p.label }))} onChange={(pipeline) => setOptions({ pipeline, stage: undefined })} />
                </Setting>
              )}
              {o.create === "deal" && o.pipeline && (
                <Setting title="Stage" description={loading(stages, "stages")}>
                  <Select label="Deal stage" value={o.stage && Array.isArray(stages) && stages.some((s) => s.value === o.stage) ? o.stage : ""} placeholder="Choose a stage"
                    options={(Array.isArray(stages) ? stages : []).map((s) => ({ value: s.value, label: s.label }))} onChange={(stage) => setOptions({ stage })} />
                </Setting>
              )}
              <WhoOptsIn g={g} def={def} consents={tickable} onChange={(when) => { const rest = withWhen(g, undefined); onChange(when ? { ...rest, when } : { ...rest, options: Object.fromEntries(Object.entries(o).filter(([k]) => k !== "subscription")) }); }} />
              {app === "hubspot" && g.when && (
                <Setting title="Subscription" description={loading(subscriptions, "subscription types") ?? "What a tick subscribes them to, with their consent noted."}>
                  <Select label="HubSpot subscription" value={o.subscription && Array.isArray(subscriptions) && subscriptions.some((s) => s.value === o.subscription) ? o.subscription : ""} placeholder="Choose a subscription"
                    options={[...(o.subscription ? [{ value: NO_SUBSCRIPTION, label: "None" }] : []), ...(Array.isArray(subscriptions) ? subscriptions : []).map((s) => ({ value: s.value, label: s.label }))]} onChange={(subscription) => setOptions({ subscription: subscription === NO_SUBSCRIPTION ? undefined : subscription })} />
                </Setting>
              )}
              {!tickable.length && <p className="sfb-group-note">This form doesn’t ask if they want to hear from you, so nobody is marked subscribed.</p>}
              <div className="sfb-group-foot sfb-actions">
                <SendTest run={targetTest(api, formId, g.id, `Sent. Look for “[Test]” in ${nice}: a new ${app === "hubspot" ? "contact" : "person"} with your email, or a test note on yours.`)} />
              </div>
              <p className="sfb-group-note">Each submission is sent to {nice} once, and Seaforms never changes it there afterwards. Uploads go in as links.</p>
            </>
          )}
        </div>
      )}
    </>
  );
}

/**
 * What a CRM or Klaviyo picks in its account (a pipeline, stage or subscription, a list: core's
 * account-choices.ts) saved in another account than the connection's now (someone else's took it
 * over): nothing is sent until they're chosen again. Choosing another saves it as
 * chosen here; Use these has the server check the same ones are in this account (the lists the
 * pickers show) and, if so, save them as chosen in it.
 */
export function ChosenElsewhere({ c, onUse }: { c: Connection; onUse: () => Promise<void> }) {
  const nice = appName(c.provider);
  const where = c.account ?? `this ${nice} account`;
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setSaid(null);
    try { await onUse(); } catch (e) {
      setSaid(plain(e instanceof ApiProblem ? e.issues[0]?.message ?? e.message : e instanceof Error ? e.message : String(e)));
      setBusy(false);
    }
  };
  return (
    <>
      <p className="sfb-error">This form’s {nice} {accountPicksWords(c.provider)} was chosen in another {nice} account, so nothing is sent until {c.provider === "klaviyo" ? "it’s" : "they’re"} chosen in {where}.</p>
      <div className="sfb-actions">
        <Button busy={busy} onClick={() => void go()}>{busy ? "Checking…" : `Use these in ${where}`}</Button>
        {said && <span role="status" className="sfb-error">{said}</span>}
      </div>
    </>
  );
}

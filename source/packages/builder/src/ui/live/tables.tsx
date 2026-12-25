/** Notion and Airtable in Integrations: where each submission goes, and what goes in each column. */
import { appName, autoMapping, fits, unmappedQuestions, type ColumnSource } from "@seaforms/core";
import { useEffect, useState } from "react";
import type { Choice, Connection } from "../../api.ts";
import { Select, Setting } from "../controls.tsx";
import { plain } from "../words.ts";
import { listSays, NeedsConnecting, SendTest, SendWhen, targetTest, UseHead, useLiveForm, withWhen, withWho, type Integration, type PutUse, type Use } from "./parts.tsx";
import { SourcePick } from "./sources.tsx";

/**
 * Notion or Airtable on this form: switch it on, pick the database (or base and table), and each
 * answer goes in the column of its name (core's autoMapping, as the server and the AI tools do it).
 * Each column can be changed: any question whose answer fits it, when it was sent, its id or its
 * link, or nothing. Notion puts answers with no property in the page itself. Send a test adds a
 * sample, marked [Test], so they can see where it lands.
 */
export function TableRow({ c, g, use, onChange }: { c: Connection; g: Integration | undefined; use: Use; onChange: PutUse }) {
  const { api, def, formId, usable } = useLiveForm();
  const app = c.provider as "notion" | "airtable";
  const nice = appName(app);
  const [choosing, setChoosing] = useState(use.extra && !g);
  const [first, setFirst] = useState<Choice[] | "error" | null>(null);
  const [tables, setTables] = useState<Choice[] | "error" | null>(null);
  const [base, setBase] = useState<string | null>(null);
  const on = !!g || choosing;
  const stale = c.status === "needs_reauth";
  const o = (g?.options ?? {}) as { dataSourceId?: string; baseId?: string; tableId?: string; name?: string };
  const baseId = base ?? o.baseId;
  useEffect(() => {
    if (!on || stale) return;
    let current = true;
    api.choices(c.id, app === "notion" ? "databases" : "bases").then((list) => { if (current) setFirst(list); }, () => { if (current) setFirst("error"); });
    return () => { current = false; };
  }, [api, c.id, app, on, stale]);
  useEffect(() => {
    if (app !== "airtable" || !on || stale || !baseId) return;
    let current = true;
    setTables(null);
    api.choices(c.id, "tables", baseId).then((list) => { if (current) setTables(list); }, () => { if (current) setTables("error"); });
    return () => { current = false; };
  }, [api, c.id, app, on, stale, baseId]);

  const dests = app === "notion" ? first : tables;
  // Another base chosen and no table in it yet: rows keep going to the last table until there is.
  const moving = app === "airtable" && !!o.baseId && baseId !== o.baseId;
  const dest = !moving && Array.isArray(dests) ? dests.find((d) => d.value === (app === "notion" ? o.dataSourceId : o.tableId)) : undefined;
  const columns = dest?.columns ?? [];
  const choose = (d: Choice) => {
    const baseName = Array.isArray(first) ? first.find((b) => b.value === baseId)?.label : undefined;
    onChange({
      ...(g?.when ? { when: g.when } : {}),
      id: `${app}_${c.id.slice(-8).toLowerCase()}`, provider: app, connectionId: c.id, action: app === "notion" ? "add_page" : "add_record",
      mapping: autoMapping(def, d.columns ?? []).filter((m) => !("field" in m.source) || usable(m.source.field)),
      options: app === "notion" ? { dataSourceId: d.value, name: d.label } : { baseId: baseId!, tableId: d.value, name: baseName ? `${baseName}: ${d.label}` : d.label },
    });
    setChoosing(false);
    setBase(null);
  };
  const sourceOf = (columnId: string) => g?.mapping.find((m) => m.target === columnId)?.source;
  const setSource = (columnId: string, source: ColumnSource | undefined) => {
    if (!g) return;
    // In its own place, so the columns keep their order however often one is changed.
    const at = g.mapping.findIndex((m) => m.target === columnId);
    const rest = g.mapping.filter((m) => m.target !== columnId);
    onChange({ ...g, mapping: source ? (at < 0 ? [...rest, { target: columnId, source }] : g.mapping.map((m, i) => (i === at ? { target: columnId, source } : m))) : rest });
  };
  const left = g && dest ? unmappedQuestions(def, g.mapping.filter((m) => columns.some((x) => x.id === m.target))).filter((q) => usable(q.key)) : [];
  const loading = (list: unknown) => listSays(list, nice);
  return (
    <>
      <UseHead use={use} logo={app} title={c.name} description={withWho(c.account ?? nice, c)} plan={`integration:${app}`} label={app === "notion" ? "Add a Notion page for each submission" : "Add an Airtable record for each submission"} on={on} onToggle={(next) => { setChoosing(next); if (!next) onChange(null); }} />
      {on && (
        <div className="sfb-subsettings">
          {stale ? <NeedsConnecting nice={nice} waiting="submissions" /> : (
            <>
              {app === "airtable" && (
                <Setting title="Base" description={loading(first) ?? (Array.isArray(first) && !first.length ? "This account can’t add records to any base yet." : undefined)}>
                  <Select label="Airtable base" value={baseId && Array.isArray(first) && first.some((b) => b.value === baseId) ? baseId : ""} placeholder="Choose a base"
                    options={(Array.isArray(first) ? first : []).map((b) => ({ value: b.value, label: b.label }))} onChange={setBase} />
                </Setting>
              )}
              {(app === "notion" || baseId) && (
                <Setting title={app === "notion" ? "Database" : "Table"} description={loading(dests) ?? (Array.isArray(dests) && !dests.length ? (app === "notion" ? "No database is shared with Seaforms yet. In Notion, open the database’s ••• menu → Connections, and add Seaforms." : "This base has no tables.") : dest ? "Each submission adds one, once. It’s never changed afterwards." : `Where each submission goes.`)}>
                  <Select label={app === "notion" ? "Notion database" : "Airtable table"} value={dest ? dest.value : ""} placeholder={app === "notion" ? "Choose a database" : "Choose a table"}
                    options={(Array.isArray(dests) ? dests : []).map((d) => ({ value: d.value, label: d.label }))} onChange={(v) => { const d = Array.isArray(dests) ? dests.find((x) => x.value === v) : undefined; if (d) choose(d); }} />
                </Setting>
              )}
              {g && dest && columns.map((col) => (
                <SourcePick key={`${g.id}:${col.id}`} title={col.name} kinds={col.kind} label={`What goes in ${col.name}`} value={sourceOf(col.id)} fits={(x) => fits(def, x, col.kind)} onChange={(x) => setSource(col.id, x)} />
              ))}
              {g && <SendWhen value={g.when} onChange={(when) => onChange(withWhen(g, when))} />}
              {g && dest && left.length > 0 && <p className="sfb-group-note">{app === "notion" ? `In the page itself: ${left.map((q) => plain(q.header)).join(", ")}, with the link to it in Seaforms.` : `Not sent to Airtable: ${left.map((q) => plain(q.header)).join(", ")}. Add a field named for a question, or choose it above.`}</p>}
              {g && dest && (
                <div className="sfb-group-foot sfb-actions">
                  <SendTest run={targetTest(api, formId, g.id, `Added. Look for “[Test]” in ${o.name ?? nice}.`)} />
                </div>
              )}
              <p className="sfb-group-note">{app === "notion" ? "Your database is your own copy. Each submission adds a page once, and it’s never changed afterwards." : "Your table is your own copy. Each submission adds a record once, and it’s never changed afterwards. Uploads go in as attachments."}</p>
            </>
          )}
        </div>
      )}
    </>
  );
}
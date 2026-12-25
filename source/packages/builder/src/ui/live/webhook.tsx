/** A webhook in Integrations: each submission posted to an address of the owner's. */
import type { Connection } from "../../api.ts";
import { Includes } from "./alerts.tsx";
import { Fold, SendWhen, UseHead, withWhen, withWho, type Integration, type PutUse, type Use } from "./parts.tsx";

/** A webhook as it's first switched on: every submission, every answer. */
export const hookIntegration = (c: Connection): Integration => ({ id: `hook_${c.id.slice(-8).toLowerCase()}`, provider: "webhook", connectionId: c.id, action: "send_webhook", mapping: [], options: {} });

export function HookRow({ c, g, use, onChange }: { c: Connection; g: Integration | undefined; use: Use; onChange: PutUse }) {
  const only = Array.isArray(g?.options.include) ? g.options.include.map(String) : "all";
  return (
    <>
      <UseHead use={use} logo="webhook" title={c.name} description={withWho("Webhook", c)} plan="integration:webhook" label={`Send submissions to ${c.name}`} on={!!g} onToggle={(on) => onChange(on ? hookIntegration(c) : null)} />
      {g && (
        <div className="sfb-subsettings">
          <SendWhen value={g.when} onChange={(when) => onChange(withWhen(g, when))} />
          <Fold title="What it sends" set={only !== "all"}>
            <Includes value={only} none="None of the answers: only that someone sent the form, with its price and details." hidden onChange={(include) => {
              const { include: _, ...options } = g.options;
              onChange({ ...g, options: include === "all" ? options : { ...options, include } });
            }} />
          </Fold>
        </div>
      )}
    </>
  );
}

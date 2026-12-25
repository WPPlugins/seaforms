/**
 * What a price summary shows: its title, which lines, and the tax, deposit and balance under the
 * total. One set of controls for a Price summary in a step and the one beside the form. Whatever is
 * as it comes isn't written.
 */
import { depositOf, isPricedField, type Content, type FormDefinition } from "@seaforms/core";
import { fields } from "../model.ts";
import { Line, Segmented, Text, TickList, Toggle } from "./controls.tsx";

export type SummaryShows = NonNullable<Content["summary"]>;

/** Everything that can be a line in the price: each priced question, each calculation added to it, each charge and discount. */
export const priceLines = (def: FormDefinition): { id: string; label: string }[] => [
  ...[...fields(def)].filter(isPricedField).map((f) => ({ id: f.key, label: f.label || f.key })),
  ...(def.variables ?? []).filter((v) => v.addToPrice).map((v) => ({ id: v.name, label: v.label ?? v.name })),
  ...(def.charges ?? []).map((c) => ({ id: c.id, label: c.label })),
];

export function SummaryOptions({ def, value, onChange, inspector }: { def: FormDefinition; value: SummaryShows; onChange: (v: SummaryShows, merge?: string) => void; inspector?: boolean }) {
  const set = (patch: Partial<SummaryShows>, merge?: string) => onChange(Object.fromEntries(Object.entries({ ...value, ...patch }).filter(([, v]) => v !== undefined)) as SummaryShows, merge);
  const lines = value.lines;
  const all = priceLines(def);
  // One that's listed and has no price any more stays in view, to be unticked.
  const listed = [...all, ...(lines === "all" ? [] : lines.filter((id) => !all.some((l) => l.id === id)).map((id) => ({ id, label: `${[...fields(def)].find((f) => f.key === id)?.label ?? id} (has no price now)` })))];
  const figure = (key: "showTax" | "showDeposit" | "showBalance", title: string, label: string, off: string | undefined) => (
    <Line inspector={inspector} title={title} description={off}><Toggle label={label} on={value[key] !== false} onChange={(v) => set({ [key]: v ? undefined : false })} /></Line>
  );
  const deposit = depositOf(def);
  return (
    <>
      <Line inspector={inspector} title="Title"><Text ariaLabel="Summary title" value={value.title ?? ""} placeholder="None" onChange={(v) => set({ title: v.trim() ? v : undefined }, "title")} /></Line>
      {(all.length > 0 || lines !== "all") && (
        <Line inspector={inspector} title="Lines" description={lines === "all" ? undefined : lines.length ? "The total still counts everything." : "Tick at least one, or the total is hidden too."} wide={inspector}>
          <div className="sfb-stack">
            <Segmented label="Lines it shows" value={lines === "all" ? "all" : "some"} options={[{ value: "all", label: "All of them" }, { value: "some", label: "Only these" }]}
              onChange={(v) => { if ((v === "all") !== (lines === "all")) set({ lines: v === "all" ? "all" : all.map((l) => l.id) }); }} />
            {lines !== "all" && <TickList label="Lines it shows" items={listed} value={lines} onChange={(next) => set({ lines: next })} least="The summary needs at least one line." />}
          </div>
        </Line>
      )}
      {figure("showTax", "Tax", "Show the tax", def.tax ? undefined : "Shown once the form adds tax, in Settings.")}
      {figure("showDeposit", "Deposit", "Show the deposit", deposit ? undefined : "Shown once the payment takes a deposit.")}
      {figure("showBalance", "Balance", "Show the balance", deposit ? "What’s left to pay after the deposit." : "Shown once the payment takes a deposit.")}
      <Line inspector={inspector} title="When it’s empty" description="Before anything with a price is picked." wide={inspector}>
        <Text ariaLabel="When it’s empty" value={value.emptyText ?? ""} placeholder="Your total shows here as you choose." onChange={(v) => set({ emptyText: v.trim() ? v : undefined }, "empty")} />
      </Line>
    </>
  );
}

/**
 * Calculations (#3): a number worked out from the answers and prices, made from rows or written as a
 * formula (Amount.tsx), shown in the form's text or added to the price. "Only when" makes it 0 for
 * everyone else. "Add it to the price" makes it a line in the price (schema §6.6): that's all a
 * price line ever was.
 */
import { keyFrom, LIMITS, unique, type FormDefinition, type Variable } from "@seaforms/core";
import { comparable, deleteCalculation, fields, names, setCalculationPriced, showCalculation } from "../model.ts";
import type { Problem } from "../problems.ts";
import { shownInSteps } from "../references.ts";
import { FormulaEditor, Named, startExpr } from "./Amount.tsx";
import { ConditionEditor } from "./ConditionEditor.tsx";
import { Group, Segmented, Setting, Toggle } from "./controls.tsx";
import { Problems } from "./Inspector.tsx";
import { Gate, PlanTag } from "./plan.tsx";
import type { Editor } from "./useEditor.ts";
import { deletedWith } from "./words.ts";

export function Calculations({ ed }: { ed: Editor }) {
  const { def } = ed.doc;
  const list = def.variables ?? [];
  const edit = (fn: (def: FormDefinition) => void, coalesce?: string) => ed.apply((d) => {
    const next = structuredClone(d.def);
    fn(next);
    if (next.variables && !next.variables.length) delete next.variables;
    return { def: next };
  }, coalesce);
  const add = () => edit((d) => {
    const name = unique(keyFrom("calculation"), names(d));
    (d.variables ??= []).push({ name, label: "Calculation", expr: startExpr({ questions: [...fields(d)], calculations: [] }), format: "number" });
  });
  return (
    <Group title="Calculations" description="Work out a number from the answers, like rooms × a rate, and show it in the form or add it to the price." aside={<PlanTag c="calculations" />}>
      {list.map((v, i) => (
        <Calculation key={v.name} def={def} v={v} earlier={list.slice(0, i)} problems={ed.problems} currency={ed.currency}
          set={(patch, k) => edit((d) => { Object.assign(d.variables![i]!, patch); for (const key of Object.keys(patch) as (keyof Variable)[]) if (patch[key] === undefined) delete d.variables![i]![key]; }, k)}
          price={(on) => ed.apply((d) => setCalculationPriced(d, v.name, on))}
          show={() => ed.apply((d) => showCalculation(d, v))}
          remove={() => ed.apply((d) => {
            const r = deleteCalculation(d, v.name);
            const said = deletedWith(r);
            if (said) ed.say(said);
            return r;
          })} />
      ))}
      {list.length < LIMITS.variables
        ? <div className="sfb-group-foot"><Gate c="calculations"><button type="button" className="sfb-link" onClick={add}>+ Add a calculation</button></Gate></div>
        : <p className="sfb-hint sfb-pad">A form can have {LIMITS.variables} calculations, and this one has them all.</p>}
    </Group>
  );
}

function Calculation({ def, v, earlier, problems, currency, set, price, show, remove }: {
  def: FormDefinition; v: Variable; earlier: Variable[]; problems: Problem[]; currency: string;
  set: (patch: Partial<Variable>, coalesce?: string) => void; price: (on: boolean) => void; show: () => void; remove: () => void;
}) {
  const name = v.label ?? v.name;
  return (
    <div className="sfb-owner" role="group" aria-label={name}>
      <Problems list={problems.filter((p) => p.variable === v.name)} />
      <Setting title="Name" description={shownInSteps(def, v.name) ? "Shown in the form’s text." : v.addToPrice ? "Its line in the price summary." : "What it’s called in the form and the summary."}>
        <Named label="Calculation name" value={v.label ?? ""} why="A calculation needs a name, so its last one is back." onChange={(label) => set({ label }, `${v.name}:label`)} />
      </Setting>
      <FormulaEditor reads={{ questions: [...fields(def)], calculations: earlier }} name={name} value={v.expr} onChange={(expr, k) => set({ expr }, k && `${v.name}:${k}`)} />
      <Setting title="Shows as">
        <Segmented label={`${name}: shows as`} value={v.format ?? "number"} onChange={(format) => set({ format })}
          options={[{ value: "number", label: "Number" }, { value: "money", label: currency }, { value: "percent", label: "%" }]} />
      </Setting>
      <Setting title="Only when" description={v.when ? "Otherwise it’s 0." : "Like a call-out fee, only when Travel is Yes. It’s 0 otherwise."} wide>
        <ConditionEditor def={def} reads={comparable(def, { calculation: v.name })} value={v.when} empty="Every time" says="Worked out when" onChange={(when, k) => set({ when }, k && `${v.name}:when-${k}`)} />
      </Setting>
      <Setting title="Add it to the price" description={v.addToPrice ? "A line in the price summary, counted in the total." : "Count it in the total, as its own line."}>
        <Toggle label={`Add ${name} to the price`} on={!!v.addToPrice} onChange={price} />
      </Setting>
      <div className="sfb-group-foot sfb-owner-foot sfb-actions">
        {!shownInSteps(def, v.name) && <button type="button" className="sfb-link" onClick={show}>+ Show it in the form</button>}
        <button type="button" className="sfb-link sfb-link-danger" onClick={remove}>Delete this calculation</button>
      </div>
    </div>
  );
}

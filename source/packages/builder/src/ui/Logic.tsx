/**
 * The Logic tab: the form's flow as a diagram on a canvas, read-only, with the same right column as
 * Build beside it (the inspector, or Ask AI). Where something is asked only sometimes the flow forks, with the condition on the arrow.
 * Click a question, step or thank-you to edit it on the right (its "Show when" is the logic), and the
 * map redraws as you go. In a narrow panel the map fills it and a click swaps to the inspector.
 * Anything the path check finds that the diagram can't show (a skipped payment, say) floats at the top.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { checkPaths, type FormDefinition } from "@seaforms/core";
import { AlertIcon } from "./controls.tsx";
import { FlowMap } from "./FlowMap.tsx";
import type { Editor } from "./useEditor.ts";

export function Logic({ ed, side, opened = 0 }: { ed: Editor; /** The right column (Side.tsx). */ side: ReactNode; /** Goes up when the column is asked for (Ask AI), so a narrow panel shows it. */ opened?: number }) {
  const { def } = ed.doc;
  const [open, setOpen] = useState(false);
  useEffect(() => { if (opened) setOpen(true); }, [opened]);
  const paths = useMemo(() => { try { return checkPaths({ ...def, revision: Math.max(1, def.revision) } as FormDefinition); } catch { return null; } }, [def]);
  const issues = paths?.issues ?? [];
  const other = issues.filter((i) => i.code !== "unreachable" && i.code !== "ending_unused");
  return (
    <div className="sfb-logic" data-open={open || undefined}>
      <div className="sfb-logic-map">
        <FlowMap def={def} issues={issues} selected={ed.selection} shortcuts={ed.keyboardShortcuts} onOpen={(s) => { ed.select(s); setOpen(true); }} />
        {other.length > 0 && (
          <ul className="sfb-flow-notes" role="status">
            {other.map((i, n) => <li key={n}><AlertIcon />{i.message}</li>)}
          </ul>
        )}
      </div>
      <div className="sfb-logic-side">
        <button type="button" className="sfb-button sfb-secondary sfb-logic-back" onClick={() => setOpen(false)}>Back to the map</button>
        {side}
      </div>
    </div>
  );
}

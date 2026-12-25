/**
 * The editor's right column (Build and Logic): the inspector for what's picked, or Ask AI. Switching
 * changes only what's in the column; the outline, preview and map never move. Ask AI is drawn into
 * its body by the chat (chat/Chat.tsx, loaded the first time it opens), which outlives the column.
 */
import { useId, type KeyboardEvent } from "react";
import { Inspector } from "./Inspector.tsx";
import { SparkIcon } from "./controls.tsx";
import type { Editor } from "./useEditor.ts";

export type Side = "question" | "ask";

const SIDES: { id: Side; label: string }[] = [{ id: "question", label: "Question" }, { id: "ask", label: "Ask AI" }];

export function SideColumn({ ed, side, onSide, mount }: { ed: Editor; side: Side; onSide: (s: Side) => void; /** Where the chat draws itself. */ mount: (el: HTMLDivElement | null) => void }) {
  const id = useId();
  // Tabs as the ARIA pattern has them: one stop in the tab order, the arrow keys (and Home, End) move between them.
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = SIDES.findIndex((s) => s.id === side);
    const to = e.key === "ArrowRight" ? (at + 1) % SIDES.length : e.key === "ArrowLeft" ? (at + SIDES.length - 1) % SIDES.length : e.key === "Home" ? 0 : e.key === "End" ? SIDES.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    onSide(SIDES[to]!.id);
    document.getElementById(`${id}-tab-${SIDES[to]!.id}`)?.focus();
  };
  return (
    <div className="sfb-side">
      <div className="sfb-side-head" role="tablist" aria-label="Right panel" onKeyDown={keys}>
        {SIDES.map((s) => (
          <button key={s.id} id={`${id}-tab-${s.id}`} type="button" role="tab" aria-selected={side === s.id} aria-controls={`${id}-panel-${s.id}`} tabIndex={side === s.id ? 0 : -1} onClick={() => onSide(s.id)}>
            {s.id === "ask" && <SparkIcon />}{s.label}
          </button>
        ))}
      </div>
      <div className="sfb-side-body" id={`${id}-panel-question`} role="tabpanel" aria-labelledby={`${id}-tab-question`} hidden={side !== "question"}><Inspector ed={ed} /></div>
      <div className="sfb-side-body" id={`${id}-panel-ask`} role="tabpanel" aria-labelledby={`${id}-tab-ask`} hidden={side !== "ask"}>
        <div className="sfb-chat-mount" ref={mount} />
        <p className="sfb-chat-loading sfb-muted" role="status">Loading…</p>
      </div>
    </div>
  );
}

/** The header's Ask AI button: pressed while the chat shows. */
export function AskButton({ open, shortcut, onClick }: { open: boolean; shortcut: boolean; onClick: () => void }) {
  return (
    <button type="button" className="sfb-button sfb-ask-button" aria-pressed={open} onClick={onClick} data-tip={shortcut ? "Ask AI to change this form (⌘K)" : "Ask AI to change this form"}>
      <SparkIcon /><span>Ask AI</span>
    </button>
  );
}

/**
 * Dragging to reorder (the outline's questions and steps, a question's answers), on dnd-kit. Quiet on
 * purpose: the row you hold follows the pointer as a ghost, a line shows where it will land, and
 * nothing else moves until you let go. The keyboard way is the row's grip: its arrow keys move it.
 */
import { closestCenter, DndContext, DragOverlay, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors,
  type Active, type CollisionDetection, type Data, type DragEndEvent, type DragMoveEvent, type DragStartEvent, type Over } from "@dnd-kit/core";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

export type Place = "before" | "after";
export interface Drop { id: string; place: Place }

const DropContext = createContext<Drop | null>(null);

/** Above or below the middle of what it's over, by the middle of the ghost. */
function placeOf(active: Active, over: Over): Place {
  const r = active.rect.current.translated;
  if (!r) return "after";
  return r.top + r.height / 2 < over.rect.top + over.rect.height / 2 ? "before" : "after";
}

/**
 * A drag area. `accepts` says which rows the held one may land on (by their data); `onDrop` gets
 * the held row's data, the row it landed on and which side.
 */
export function Reorder<T extends Data>({ children, accepts, onDrop, ghost, label }: {
  children: ReactNode;
  accepts: (held: T, target: T) => boolean;
  onDrop: (held: T, target: T, place: Place) => void;
  /** What follows the pointer, drawn from the held row's data. */
  ghost: (held: T) => ReactNode;
  /** Read out by screen readers while dragging: "Moving Name". */
  label: (held: T) => string;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const [held, setHeld] = useState<T | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const collide = useCallback<CollisionDetection>((args) => {
    const h = args.active.data.current as T | undefined;
    const fine = { ...args, droppableContainers: args.droppableContainers.filter((c) => c.id !== args.active.id && h && accepts(h, c.data.current as T)) };
    const hit = pointerWithin(fine);
    return hit.length ? hit : closestCenter(fine);
  }, [accepts]);
  const move = (e: DragMoveEvent) => {
    const next = e.over ? { id: String(e.over.id), place: (e.over.data.current as { end?: boolean } | undefined)?.end ? "after" as const : placeOf(e.active, e.over) } : null;
    setDrop((d) => (d?.id === next?.id && d?.place === next?.place ? d : next));
  };
  const end = (e: DragEndEvent) => {
    const h = e.active.data.current as T | undefined;
    const t = e.over?.data.current as T | undefined;
    const d = drop;
    setHeld(null); setDrop(null);
    if (h && t && d && String(e.over!.id) === d.id) onDrop(h, t, d.place);
  };
  const say = (h: T | undefined) => (h ? label(h) : undefined);
  return (
    <DndContext sensors={sensors} collisionDetection={collide}
      onDragStart={(e: DragStartEvent) => setHeld((e.active.data.current as T) ?? null)} onDragMove={move} onDragEnd={end} onDragCancel={() => { setHeld(null); setDrop(null); }}
      accessibility={{ announcements: {
        onDragStart: ({ active }) => say(active.data.current as T),
        onDragOver: () => undefined,
        onDragEnd: ({ active }) => (active ? `${say(active.data.current as T)}: done` : undefined),
        onDragCancel: () => "Moving cancelled",
      }, screenReaderInstructions: { draggable: "To move this, use its grip's arrow keys." } }}>
      <DropContext.Provider value={drop}>{children}</DropContext.Provider>
      <DragOverlay dropAnimation={null}>{held ? <div className="sfb-drag-ghost">{ghost(held)}</div> : null}</DragOverlay>
    </DndContext>
  );
}

/**
 * A row that can be held and dropped on: spread `bind` on it. `drop` is "before" or "after" while
 * the held row would land next to it (draw the line from that), and `held` while it's the one held.
 */
export function useRow(id: string, data: Data, { disabled = false, byGrip = false }: { disabled?: boolean; byGrip?: boolean } = {}) {
  const drag = useDraggable({ id, data, disabled });
  const target = useDroppable({ id, data });
  const drop = useContext(DropContext);
  const ref = useCallback((el: HTMLElement | null) => { drag.setNodeRef(el); target.setNodeRef(el); }, [drag.setNodeRef, target.setNodeRef]);
  return {
    bind: { ref, ...(byGrip ? {} : drag.listeners ?? {}), "data-drop": drop?.id === id ? drop.place : undefined, "data-held": drag.isDragging || undefined },
    /** Spread on the grip when only it starts a drag (a row with a text box in it). */
    handle: { ref: drag.setActivatorNodeRef, ...(drag.listeners ?? {}) },
  };
}

/** A place to drop at the end of a list (after its last row, or into an empty one). */
export function useEnd(id: string, data: Data) {
  const target = useDroppable({ id, data: { ...data, end: true } });
  const drop = useContext(DropContext);
  return { ref: target.setNodeRef, "data-drop": drop?.id === id ? "after" : undefined };
}

/** The grip: shows a row can be dragged, and moves it with the arrow keys. */
export function Grip({ label, onMove, id, handle }: {
  label: string;
  /** Moves the row; returns the grip id it has after the move when that changes (rows named by place). */
  onMove: (delta: -1 | 1) => string | void;
  id: string;
  handle?: { ref: (el: HTMLElement | null) => void } & Record<string, unknown>;
}) {
  return (
    <button type="button" {...handle} className="sfb-grip" data-grip={id} aria-label={`Move ${label}: drag, or press the up and down arrows`} data-tip="Drag to move"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault(); e.stopPropagation();
        const next = onMove(e.key === "ArrowUp" ? -1 : 1) || id;
        // The row may be drawn somewhere else now (another step): keep the keys on its grip.
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-grip="${CSS.escape(next)}"]`)?.focus());
      }}>
      <svg width="12" height="16" viewBox="0 0 12 16" aria-hidden="true" fill="currentColor"><circle cx="4" cy="4" r="1.2" /><circle cx="8" cy="4" r="1.2" /><circle cx="4" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="4" cy="12" r="1.2" /><circle cx="8" cy="12" r="1.2" /></svg>
    </button>
  );
}

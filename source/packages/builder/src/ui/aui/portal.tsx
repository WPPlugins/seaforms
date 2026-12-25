/**
 * Where popovers, menus and tooltips go: a `.sfb-ui` layer inside the builder's root, not
 * document.body, so they keep the skin's tokens and the reset (tailwind.css). A shadcn or Base UI
 * portal takes it as its container: `<Popover.Portal container={usePortalContainer()}>`.
 */
import { createContext, useContext, useState, type ReactNode } from "react";

const Layer = createContext<HTMLElement | null>(null);

/** The builder's layer, once it's on the page (null for the first render). */
export const usePortalContainer = () => useContext(Layer);

/**
 * The builder's root element, once it's on the page (null for the first render): where its keyboard
 * shortcuts listen, so they hear only what's typed in the builder, and a host can keep its own
 * shortcuts from hearing it (WordPress's editor). A click anywhere in the builder keeps focus in it.
 */
export const useBuilderRoot = () => useContext(Layer)?.parentElement ?? null;

/** Wraps the builder's content and puts the layer after it. */
export function PortalLayer({ children }: { children: ReactNode }) {
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  return (
    <>
      <Layer.Provider value={layer}>{children}</Layer.Provider>
      {/* No box of its own: what's portalled is positioned against the builder's root. */}
      <div className="sfb-ui sfb-contents" ref={setLayer} />
    </>
  );
}

"use client";

import type { ComponentProps } from "react";
import { useRef, useState } from "react";
import { cn } from "#ui/aui/lib/utils.ts";
import { useIsomorphicLayoutEffect } from "../utils/useIsomorphicLayoutEffect.ts";

export const paper = "sf:bg-background sf:border sf:border-border/60 sf:dark:bg-popover";

export const floating = "sf:bg-background sf:border sf:border-border/60 sf:dark:bg-popover";

export const field =
  "sf:bg-foreground/[0.04] sf:forced-colors:border sf:dark:bg-foreground/[0.06]";

export const fieldInteractive =
  "sf:bg-foreground/[0.04] sf:transition-colors sf:hover:bg-foreground/[0.07] sf:forced-colors:border sf:dark:bg-foreground/[0.06] sf:dark:hover:bg-foreground/[0.09]";

export const pressable =
  "sf:transition-transform sf:duration-150 sf:ease-[cubic-bezier(0.23,1,0.32,1)] sf:active:scale-[0.96] sf:motion-reduce:transition-none";

export const ghostButton =
  "sf:flex sf:items-center sf:justify-center sf:rounded-full sf:text-muted-foreground sf:outline-hidden sf:transition-[background-color,color,scale] sf:duration-150 sf:hover:bg-foreground/[0.06] sf:hover:text-foreground/90 sf:active:scale-[0.96] sf:focus-visible:ring-1 sf:focus-visible:ring-foreground/20 sf:motion-reduce:transition-none sf:dark:hover:bg-foreground/[0.09]";

export const inkButton =
  "sf:bg-foreground sf:text-background sf:transition-[opacity,scale] sf:duration-150 sf:ease-[cubic-bezier(0.23,1,0.32,1)] sf:hover:opacity-90 sf:active:scale-[0.96] sf:motion-reduce:transition-none sf:forced-colors:border";

export const iconSwap =
  "sf:[grid-area:1/1] sf:transition-[opacity,scale,filter] sf:duration-200 sf:ease-[cubic-bezier(0.2,0,0,1)] sf:motion-reduce:transition-none";

export const iconSwapIn = "sf:scale-100 sf:opacity-100 sf:blur-none";

export const iconSwapOut = "sf:scale-[0.25] sf:opacity-0 sf:blur-[4px]";

export const labelSwap =
  "sf:col-start-1 sf:row-start-1 sf:flex sf:w-max sf:items-center sf:gap-1.5 sf:leading-none sf:transition-[opacity,filter] sf:duration-300 sf:ease-[cubic-bezier(0.23,1,0.32,1)] sf:motion-reduce:transition-none";

export const labelSwapIn = "sf:opacity-100 sf:blur-none";

export const labelSwapOut =
  "sf:pointer-events-none sf:select-none sf:opacity-0 sf:blur-[2px]";

export const collapsePanel =
  "sf:h-(--collapsible-panel-height) sf:overflow-hidden sf:transition-[height] sf:duration-200 sf:ease-[cubic-bezier(0.32,0.72,0,1)] sf:data-[ending-style]:h-0 sf:data-[starting-style]:h-0 sf:motion-reduce:transition-none";

export const live = "sf:text-blue-500 sf:dark:text-blue-400";

export const mono = "sf:font-mono sf:text-[11px] sf:tracking-tight";

export function ShimmerLabel({
  active = true,
  className,
  ...props
}: ComponentProps<"span"> & { active?: boolean }) {
  return (
    <span
      className={cn(active && "sf:shimmer sf:motion-reduce:animate-none", className)}
      {...props}
    />
  );
}

/**
 * Scroll region for content that keeps its own whitespace. `whitespace-pre` in
 * a bounded box clips a long line with no way to reach it, so the rows scroll
 * instead.
 *
 * `codeSurface` wraps all the rows as one block, and the rows are its children.
 * It cannot go on each row: `min-width: 100%` resolves against the scroll
 * container's visible width rather than its scroll width, so a per-row width
 * leaves every row except the longest ending its background at the fold.
 */
export const codeScroll = "sf:overflow-x-auto";

export const codeSurface = "sf:w-max sf:min-w-full";

export function SwapLabel({
  active,
  children,
  className,
}: {
  active: 0 | 1;
  children: [React.ReactNode, React.ReactNode];
  className?: string;
}) {
  const layers = [useRef<HTMLSpanElement>(null), useRef<HTMLSpanElement>(null)];
  const [width, setWidth] = useState<number | null>(null);

  useIsomorphicLayoutEffect(() => {
    const target = layers[active]?.current;
    if (!target) return undefined;
    const measure = () =>
      setWidth(Math.ceil(target.getBoundingClientRect().width));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    return () => observer.disconnect();
  }, [active]);

  return (
    <span
      style={width === null ? undefined : { width }}
      className={cn(
        "sf:grid sf:overflow-x-clip sf:transition-[width] sf:duration-300 sf:ease-[cubic-bezier(0.23,1,0.32,1)] sf:motion-reduce:transition-none",
        className,
      )}
    >
      {children.map((layer, index) => (
        <span
          key={index}
          ref={layers[index]}
          aria-hidden={active !== index}
          className={cn(
            labelSwap,
            active === index ? labelSwapIn : labelSwapOut,
          )}
        >
          {layer}
        </span>
      ))}
    </span>
  );
}

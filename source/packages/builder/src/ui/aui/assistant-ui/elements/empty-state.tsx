"use client";

import type { ComponentProps } from "react";
import { ArrowUpIcon } from "lucide-react";
import { cn } from "#ui/aui/lib/utils.ts";
import { inkButton, paper } from "./surfaces.tsx";

export function EmptyState({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "sf:flex sf:w-full sf:max-w-md sf:flex-col sf:items-center sf:gap-7",
        className,
      )}
      {...props}
    />
  );
}

export function EmptyStateGreeting({
  className,
  ...props
}: ComponentProps<"h2">) {
  return (
    <h2
      data-slot="empty-state-greeting"
      className={cn(
        "sf:fade-in sf:slide-in-from-bottom-1 sf:animate-in sf:fill-mode-both sf:text-center sf:text-2xl sf:font-medium sf:tracking-tight sf:duration-500 sf:motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}

export function EmptyStateSuggestions({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="empty-state-suggestions"
      className={cn("sf:flex sf:flex-wrap sf:justify-center sf:gap-2", className)}
      {...props}
    />
  );
}

export function EmptyStateSuggestion({
  index = 0,
  className,
  style,
  ...props
}: ComponentProps<"button"> & { index?: number }) {
  return (
    <button
      type="button"
      data-slot="empty-state-suggestion"
      style={{ animationDelay: `${120 + index * 70}ms`, ...style }}
      className={cn(
        paper,
        "sf:fade-in sf:slide-in-from-bottom-2 sf:animate-in sf:fill-mode-both sf:focus-visible:ring-foreground/20 sf:rounded-full sf:px-4 sf:py-2 sf:text-[13px] sf:transition-transform sf:duration-500 sf:outline-none sf:hover:-translate-y-px sf:focus-visible:ring-1 sf:active:scale-[0.96] sf:motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}

export function EmptyStateComposer({
  placeholder,
  onSend,
  className,
  style,
  ...props
}: Omit<ComponentProps<"div">, "children" | "placeholder"> & {
  placeholder: string;
  onSend?: () => void;
}) {
  return (
    <div
      data-slot="empty-state-composer"
      style={{ animationDelay: "360ms", ...style }}
      className={cn(
        paper,
        "sf:fade-in sf:slide-in-from-bottom-2 sf:animate-in sf:fill-mode-both sf:flex sf:h-13 sf:w-full sf:items-center sf:justify-between sf:rounded-full sf:py-2 sf:ps-5 sf:pe-2.5 sf:duration-500 sf:motion-reduce:animate-none",
        className,
      )}
      {...props}
    >
      <span className="sf:text-muted-foreground sf:text-[15px]">{placeholder}</span>
      <button
        type="button"
        aria-label="Send"
        onClick={onSend}
        disabled={!onSend}
        className={cn(
          inkButton,
          "sf:flex sf:size-8 sf:items-center sf:justify-center sf:rounded-full sf:disabled:pointer-events-none sf:disabled:opacity-30",
        )}
      >
        <ArrowUpIcon className="sf:size-4" />
      </button>
    </div>
  );
}

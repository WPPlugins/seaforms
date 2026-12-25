"use client";

import type { ComponentProps } from "react";
import { cn } from "#ui/aui/lib/utils.ts";
import { paper } from "./surfaces.tsx";

const DOT_DELAYS = ["-0.32s", "-0.16s", "0s"];

export function TypingIndicator({
  variant = "bubble",
  className,
  ...props
}: Omit<
  ComponentProps<"div">,
  "children" | "variant" | "role" | "aria-label"
> & {
  variant?: "bubble" | "bare";
}) {
  const dots = DOT_DELAYS.map((delay) => (
    <span
      key={delay}
      aria-hidden
      className="sf:bg-foreground/40 sf:size-1.5 sf:animate-bounce sf:rounded-full sf:motion-reduce:animate-none"
      style={{ animationDelay: delay, animationDuration: "1.1s" }}
    />
  ));

  if (variant === "bare") {
    return (
      <div
        data-slot="typing-indicator"
        data-variant="bare"
        role="status"
        aria-label="Assistant is typing"
        className={cn("sf:flex sf:gap-1", className)}
        {...props}
      >
        {dots}
      </div>
    );
  }

  return (
    <div
      data-slot="typing-indicator"
      data-variant="bubble"
      className={cn(paper, "sf:w-fit sf:rounded-full sf:px-4 sf:py-3.5", className)}
      {...props}
    >
      <div
        role="status"
        aria-label="Assistant is typing"
        className="sf:flex sf:gap-1"
      >
        {dots}
      </div>
    </div>
  );
}

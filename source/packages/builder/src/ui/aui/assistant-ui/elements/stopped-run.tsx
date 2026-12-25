"use client";

import type { ComponentProps } from "react";
import { ArrowRightIcon, SquareIcon } from "lucide-react";
import { cn } from "#ui/aui/lib/utils.ts";
import { field, mono } from "./surfaces.tsx";

export function StoppedRun({
  words,
  reason,
  onContinue,
  onDiscard,
  className,
  ...props
}: Omit<
  ComponentProps<"div">,
  "children" | "words" | "reason" | "onContinue" | "onDiscard"
> & {
  words: readonly string[];
  reason: string;
  onContinue?: () => void;
  onDiscard?: () => void;
}) {
  return (
    <div
      data-slot="stopped-run"
      className={cn("sf:flex sf:w-full sf:max-w-sm sf:flex-col sf:gap-3", className)}

      {...props}
    >
      {/* Seaforms: the words only when given: in a thread they're the message's own, shown above. */}
      {words.length > 0 && <p className="sf:text-foreground/80 sf:text-[13.5px] sf:leading-relaxed">
        {words.join(" ")}
        <span
          aria-hidden
          className="sf:bg-foreground/20 sf:ms-1 sf:inline-block sf:h-[1em] sf:w-[2px] sf:translate-y-[0.15em] sf:rounded-full"
        />
      </p>}

      <div className="sf:flex sf:items-center sf:gap-2">
        <span
          className={cn(
            field,
            mono,
            "sf:text-muted-foreground sf:inline-flex sf:items-center sf:gap-1.5 sf:rounded-full sf:px-2.5 sf:py-1",
          )}
        >
          <SquareIcon className="sf:size-2.5 sf:fill-current" />
          {reason}
        </span>

        <button
          type="button"
          onClick={onContinue}
          className="sf:text-foreground/70 sf:hover:bg-foreground/[0.06] sf:hover:text-foreground/95 sf:ms-auto sf:flex sf:h-7 sf:items-center sf:gap-1 sf:rounded-full sf:px-2.5 sf:text-xs sf:font-medium sf:transition-[background-color,color,scale] sf:duration-150 sf:active:scale-[0.96]"
        >
          Continue
          <ArrowRightIcon className="sf:size-3" />
        </button>
        {/* Seaforms: Discard only when given. */}
        {onDiscard && <button
          type="button"
          onClick={onDiscard}
          className="sf:text-muted-foreground sf:hover:bg-foreground/[0.06] sf:hover:text-foreground/90 sf:flex sf:h-7 sf:items-center sf:rounded-full sf:px-2.5 sf:text-xs sf:font-medium sf:transition-[background-color,color,scale] sf:duration-150 sf:active:scale-[0.96]"
        >
          Discard
        </button>}
      </div>
    </div>
  );
}

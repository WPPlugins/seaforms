"use client";

import type { ComponentProps } from "react";
import { CircleAlertIcon, RefreshCwIcon } from "lucide-react";
import { cn } from "#ui/aui/lib/utils.ts";
import { ShimmerLabel } from "./surfaces.tsx";

export interface ErrorStateProps extends Omit<
  ComponentProps<"div">,
  "children" | "role"
> {
  title: string;
  detail: string;
  retrying: boolean;
  onRetry: () => void;
}

export function ErrorState({
  title,
  detail,
  retrying,
  onRetry,
  className,
  ...props
}: ErrorStateProps) {
  if (retrying) {
    return (
      <div
        data-slot="error-state"
        key="retrying"
        role="status"
        className={cn(
          "sf:fade-in sf:animate-in sf:flex sf:w-full sf:max-w-sm sf:items-center sf:gap-2.5 sf:text-sm sf:duration-300 sf:motion-reduce:animate-none",
          className,
        )}

        {...props}
      >
        <RefreshCwIcon className="sf:text-muted-foreground sf:size-3.5 sf:shrink-0 sf:animate-spin sf:motion-reduce:animate-none" />
        <ShimmerLabel className="sf:text-muted-foreground sf:relative sf:inline-block">
          Retrying
        </ShimmerLabel>
      </div>
    );
  }

  return (
    <div
      data-slot="error-state"
      key="error"
      role="alert"
      className={cn(
        "sf:fade-in sf:animate-in sf:flex sf:w-full sf:max-w-sm sf:items-start sf:gap-2.5 sf:rounded-2xl sf:bg-red-500/[0.06] sf:px-4 sf:py-3 sf:text-sm sf:duration-300 sf:motion-reduce:animate-none sf:dark:bg-red-500/10",
        className,
      )}

      {...props}
    >
      <CircleAlertIcon className="sf:mt-0.5 sf:size-4 sf:shrink-0 sf:text-red-500/80" />
      <div>
        <p className="sf:font-medium sf:text-red-600 sf:dark:text-red-400">{title}</p>
        <p className="sf:mt-0.5 sf:text-[13px] sf:leading-snug sf:text-red-600/60 sf:dark:text-red-400/60">
          {detail}
        </p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="sf:ms-auto sf:flex sf:items-center sf:gap-1.5 sf:rounded-full sf:px-3 sf:py-1 sf:text-xs sf:font-medium sf:text-red-600 sf:transition-colors sf:hover:bg-red-500/10 sf:dark:text-red-400"
      >
        <RefreshCwIcon className="sf:size-3" />
        Retry
      </button>
    </div>
  );
}

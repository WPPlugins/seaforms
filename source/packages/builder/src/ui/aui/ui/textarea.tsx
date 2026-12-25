import * as React from "react"
import { cn } from "#ui/aui/lib/utils.ts"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "sf:flex sf:field-sizing-content sf:min-h-16 sf:w-full sf:rounded-lg sf:border sf:border-input sf:bg-transparent sf:px-2.5 sf:py-2 sf:text-base sf:transition-colors sf:outline-none sf:placeholder:text-muted-foreground sf:focus-visible:border-ring sf:focus-visible:ring-3 sf:focus-visible:ring-ring/50 sf:disabled:cursor-not-allowed sf:disabled:bg-input/50 sf:disabled:opacity-50 sf:aria-invalid:border-destructive sf:aria-invalid:ring-3 sf:aria-invalid:ring-destructive/20 sf:md:text-sm sf:dark:bg-input/30 sf:dark:disabled:bg-input/80 sf:dark:aria-invalid:border-destructive/50 sf:dark:aria-invalid:ring-destructive/40",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }

import * as React from "react"
import { cn } from "#ui/aui/lib/utils.ts"
import { Tooltip as TooltipPrimitive } from "radix-ui"
import { usePortalContainer } from "#ui/aui/portal.tsx" // Seaforms: the builder's layer

function TooltipProvider({
  delayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

function Tooltip({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  sideOffset = 0,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal container={usePortalContainer()}>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          "sf:z-50 sf:inline-flex sf:w-fit sf:max-w-xs sf:origin-(--radix-tooltip-content-transform-origin) sf:items-center sf:gap-1.5 sf:rounded-md sf:bg-foreground sf:px-3 sf:py-1.5 sf:text-xs sf:text-background sf:has-data-[slot=kbd]:pr-1.5 sf:data-[side=bottom]:slide-in-from-top-2 sf:data-[side=left]:slide-in-from-right-2 sf:data-[side=right]:slide-in-from-left-2 sf:data-[side=top]:slide-in-from-bottom-2 sf:**:data-[slot=kbd]:relative sf:**:data-[slot=kbd]:isolate sf:**:data-[slot=kbd]:z-50 sf:**:data-[slot=kbd]:rounded-sm sf:data-[state=delayed-open]:animate-in sf:data-[state=delayed-open]:fade-in-0 sf:data-[state=delayed-open]:zoom-in-95 sf:data-open:animate-in sf:data-open:fade-in-0 sf:data-open:zoom-in-95 sf:data-closed:animate-out sf:data-closed:fade-out-0 sf:data-closed:zoom-out-95",
          className
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="sf:z-50 sf:size-2.5 sf:translate-y-[calc(-50%_-_2px)] sf:rotate-45 sf:rounded-[2px] sf:bg-foreground sf:fill-foreground" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }

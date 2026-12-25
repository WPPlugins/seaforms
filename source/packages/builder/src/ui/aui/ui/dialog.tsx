import * as React from "react"
import { cn } from "#ui/aui/lib/utils.ts"
import { Dialog as DialogPrimitive } from "radix-ui"

import { Button } from "#ui/aui/ui/button.tsx"
import { XIcon } from "lucide-react"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "sf:fixed sf:inset-0 sf:isolate sf:z-50 sf:bg-black/10 sf:duration-100 sf:supports-backdrop-filter:backdrop-blur-xs sf:data-open:animate-in sf:data-open:fade-in-0 sf:data-closed:animate-out sf:data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "sf:fixed sf:top-1/2 sf:left-1/2 sf:z-50 sf:grid sf:w-full sf:max-w-[calc(100%-2rem)] sf:-translate-x-1/2 sf:-translate-y-1/2 sf:gap-4 sf:rounded-xl sf:bg-popover sf:p-4 sf:text-sm sf:text-popover-foreground sf:ring-1 sf:ring-foreground/10 sf:duration-100 sf:outline-none sf:sm:max-w-sm sf:data-open:animate-in sf:data-open:fade-in-0 sf:data-open:zoom-in-95 sf:data-closed:animate-out sf:data-closed:fade-out-0 sf:data-closed:zoom-out-95",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close data-slot="dialog-close" asChild>
            <Button
              variant="ghost"
              className="sf:absolute sf:top-2 sf:right-2"
              size="icon-sm"
            >
              <XIcon
              />
              <span className="sf:sr-only">Close</span>
            </Button>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("sf:flex sf:flex-col sf:gap-2", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "sf:-mx-4 sf:-mb-4 sf:flex sf:flex-col-reverse sf:gap-2 sf:rounded-b-xl sf:border-t sf:bg-muted/50 sf:p-4 sf:sm:flex-row sf:sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "sf: sf:text-base sf:leading-none sf:font-medium",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "sf:text-sm sf:text-muted-foreground sf:*:[a]:underline sf:*:[a]:underline-offset-3 sf:*:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}

"use client"

import * as React from "react"
import { cn } from "#ui/aui/lib/utils.ts"
import { Avatar as AvatarPrimitive } from "radix-ui"

function Avatar({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Root> & {
  size?: "default" | "sm" | "lg"
}) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      data-size={size}
      className={cn(
        "sf:group/avatar sf:relative sf:flex sf:size-8 sf:shrink-0 sf:rounded-full sf:select-none sf:after:absolute sf:after:inset-0 sf:after:rounded-full sf:after:border sf:after:border-border sf:after:mix-blend-darken sf:data-[size=lg]:size-10 sf:data-[size=sm]:size-6 sf:dark:after:mix-blend-lighten",
        className
      )}
      {...props}
    />
  )
}

function AvatarImage({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  return (
    <AvatarPrimitive.Image
      data-slot="avatar-image"
      className={cn(
        "sf:aspect-square sf:size-full sf:rounded-full sf:object-cover",
        className
      )}
      {...props}
    />
  )
}

function AvatarFallback({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Fallback>) {
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(
        "sf:flex sf:size-full sf:items-center sf:justify-center sf:rounded-full sf:bg-muted sf:text-sm sf:text-muted-foreground sf:group-data-[size=sm]/avatar:text-xs",
        className
      )}
      {...props}
    />
  )
}

function AvatarBadge({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="avatar-badge"
      className={cn(
        "sf:absolute sf:right-0 sf:bottom-0 sf:z-10 sf:inline-flex sf:items-center sf:justify-center sf:rounded-full sf:bg-primary sf:text-primary-foreground sf:bg-blend-color sf:ring-2 sf:ring-background sf:select-none",
        "sf:group-data-[size=sm]/avatar:size-2 sf:group-data-[size=sm]/avatar:[&>svg]:hidden",
        "sf:group-data-[size=default]/avatar:size-2.5 sf:group-data-[size=default]/avatar:[&>svg]:size-2",
        "sf:group-data-[size=lg]/avatar:size-3 sf:group-data-[size=lg]/avatar:[&>svg]:size-2",
        className
      )}
      {...props}
    />
  )
}

function AvatarGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="avatar-group"
      className={cn(
        "sf:group/avatar-group sf:flex sf:-space-x-2 sf:*:data-[slot=avatar]:ring-2 sf:*:data-[slot=avatar]:ring-background",
        className
      )}
      {...props}
    />
  )
}

function AvatarGroupCount({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="avatar-group-count"
      className={cn(
        "sf:relative sf:flex sf:size-8 sf:shrink-0 sf:items-center sf:justify-center sf:rounded-full sf:bg-muted sf:text-sm sf:text-muted-foreground sf:ring-2 sf:ring-background sf:group-has-data-[size=lg]/avatar-group:size-10 sf:group-has-data-[size=sm]/avatar-group:size-6 sf:[&>svg]:size-4 sf:group-has-data-[size=lg]/avatar-group:[&>svg]:size-5 sf:group-has-data-[size=sm]/avatar-group:[&>svg]:size-3",
        className
      )}
      {...props}
    />
  )
}

export {
  Avatar,
  AvatarImage,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarBadge,
}

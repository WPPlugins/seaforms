import { cn } from "#ui/aui/lib/utils.ts"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("sf:animate-pulse sf:rounded-md sf:bg-muted", className)}
      {...props}
    />
  )
}

export { Skeleton }

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "#ui/aui/lib/utils.ts"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "sf:group/button sf:inline-flex sf:shrink-0 sf:items-center sf:justify-center sf:rounded-lg sf:border sf:border-transparent sf:bg-clip-padding sf:text-sm sf:font-medium sf:whitespace-nowrap sf:transition-all sf:outline-none sf:select-none sf:focus-visible:border-ring sf:focus-visible:ring-3 sf:focus-visible:ring-ring/50 sf:active:not-aria-[haspopup]:translate-y-px sf:disabled:pointer-events-none sf:disabled:opacity-50 sf:aria-invalid:border-destructive sf:aria-invalid:ring-3 sf:aria-invalid:ring-destructive/20 sf:dark:aria-invalid:border-destructive/50 sf:dark:aria-invalid:ring-destructive/40 sf:[&_svg]:pointer-events-none sf:[&_svg]:shrink-0 sf:[&_svg:not([class*=size-])]:size-4",
  {
    variants: {
      variant: {
        default: "sf:bg-primary sf:text-primary-foreground sf:hover:bg-primary/80",
        outline:
          "sf:border-border sf:bg-background sf:hover:bg-muted sf:hover:text-foreground sf:aria-expanded:bg-muted sf:aria-expanded:text-foreground sf:dark:border-input sf:dark:bg-input/30 sf:dark:hover:bg-input/50",
        secondary:
          "sf:bg-secondary sf:text-secondary-foreground sf:hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] sf:aria-expanded:bg-secondary sf:aria-expanded:text-secondary-foreground",
        ghost:
          "sf:hover:bg-muted sf:hover:text-foreground sf:aria-expanded:bg-muted sf:aria-expanded:text-foreground sf:dark:hover:bg-muted/50",
        destructive:
          "sf:bg-destructive/10 sf:text-destructive sf:hover:bg-destructive/20 sf:focus-visible:border-destructive/40 sf:focus-visible:ring-destructive/20 sf:dark:bg-destructive/20 sf:dark:hover:bg-destructive/30 sf:dark:focus-visible:ring-destructive/40",
        link: "sf:text-primary sf:underline-offset-4 sf:hover:underline",
      },
      size: {
        default:
          "sf:h-8 sf:gap-1.5 sf:px-2.5 sf:has-data-[icon=inline-end]:pr-2 sf:has-data-[icon=inline-start]:pl-2",
        xs: "sf:h-6 sf:gap-1 sf:rounded-[min(var(--radius-md),10px)] sf:px-2 sf:text-xs sf:in-data-[slot=button-group]:rounded-lg sf:has-data-[icon=inline-end]:pr-1.5 sf:has-data-[icon=inline-start]:pl-1.5 sf:[&_svg:not([class*=size-])]:size-3",
        sm: "sf:h-7 sf:gap-1 sf:rounded-[min(var(--radius-md),12px)] sf:px-2.5 sf:text-[0.8rem] sf:in-data-[slot=button-group]:rounded-lg sf:has-data-[icon=inline-end]:pr-1.5 sf:has-data-[icon=inline-start]:pl-1.5 sf:[&_svg:not([class*=size-])]:size-3.5",
        lg: "sf:h-9 sf:gap-1.5 sf:px-2.5 sf:has-data-[icon=inline-end]:pr-2 sf:has-data-[icon=inline-start]:pl-2",
        icon: "sf:size-8",
        "icon-xs":
          "sf:size-6 sf:rounded-[min(var(--radius-md),10px)] sf:in-data-[slot=button-group]:rounded-lg sf:[&_svg:not([class*=size-])]:size-3",
        "icon-sm":
          "sf:size-7 sf:rounded-[min(var(--radius-md),12px)] sf:in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "sf:size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

// Seaforms: forwardRef, as the Framer plugin runs React 18, where a function component's ref isn't
// a prop: Radix's tooltip trigger and every asChild primitive need the button's own element.
const Button = React.forwardRef<HTMLButtonElement, React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }>(function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}, ref) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
      ref={ref}
    />
  )
})

export { Button, buttonVariants }

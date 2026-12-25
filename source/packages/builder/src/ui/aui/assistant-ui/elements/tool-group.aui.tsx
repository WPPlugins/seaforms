"use client";

import {
  memo,
  useCallback,
  useRef,
  useState,
  type FC,
  type PropsWithChildren,
  type ReactNode,
} from "react";
import { ChevronDownIcon, LoaderIcon } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { useScrollLock } from "@assistant-ui/react";
import { cn } from "#ui/aui/lib/utils.ts";
import {
  CollapsibleRoot as Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./collapsible-root.tsx";

const ANIMATION_DURATION = 200;

const toolGroupVariants = cva("aui-tool-group-root sf:group/tool-group sf:w-full", {
  variants: {
    variant: {
      outline: "sf:rounded-lg sf:border sf:py-3",
      ghost: "sf:",
      muted: "sf:border-muted-foreground/30 sf:bg-muted/30 sf:rounded-lg sf:border sf:py-3",
    },
  },
  defaultVariants: { variant: "outline" },
});

export type ToolGroupRootProps = Omit<
  React.ComponentProps<typeof Collapsible>,
  "open" | "onOpenChange"
> &
  VariantProps<typeof toolGroupVariants> & {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    defaultOpen?: boolean;
  };

function ToolGroupRoot({
  className,
  variant,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  defaultOpen = false,
  children,
  ...props
}: ToolGroupRootProps) {
  const collapsibleRef = useRef<HTMLDivElement>(null);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const lockScroll = useScrollLock(collapsibleRef, ANIMATION_DURATION);

  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;

  const handleOpenChange = useCallback(
    (open: boolean) => {
      lockScroll();
      if (!isControlled) {
        setUncontrolledOpen(open);
      }
      controlledOnOpenChange?.(open);
    },
    [lockScroll, isControlled, controlledOnOpenChange],
  );

  return (
    <Collapsible
      ref={collapsibleRef}
      data-slot="tool-group-root"
      data-variant={variant ?? "outline"}
      open={isOpen}
      onOpenChange={handleOpenChange}
      className={cn(
        toolGroupVariants({ variant }),
        "sf:group/tool-group-root",
        className,
      )}
      style={
        {
          "--animation-duration": `${ANIMATION_DURATION}ms`,
        } as React.CSSProperties
      }
      {...props}
    >
      {children}
    </Collapsible>
  );
}

function ToolGroupTrigger({
  count,
  active = false,
  label = `${count} tool ${count === 1 ? "call" : "calls"}`,
  className,
  ...props
}: Omit<React.ComponentProps<typeof CollapsibleTrigger>, "children"> & {
  count: number;
  active?: boolean;
  label?: ReactNode;
}) {
  return (
    <CollapsibleTrigger
      data-slot="tool-group-trigger"
      className={cn(
        "aui-tool-group-trigger sf:group/trigger sf:flex sf:origin-left sf:items-center sf:gap-2 sf:text-sm sf:transition-[color,scale] sf:active:scale-[0.98]",
        "sf:group-data-[variant=ghost]/tool-group-root:text-muted-foreground sf:group-data-[variant=ghost]/tool-group-root:hover:text-foreground sf:group-data-[variant=ghost]/tool-group-root:py-1.5",
        "sf:group-data-[variant=outline]/tool-group-root:w-full sf:group-data-[variant=outline]/tool-group-root:px-4",
        "sf:group-data-[variant=muted]/tool-group-root:w-full sf:group-data-[variant=muted]/tool-group-root:px-4",
        className,
      )}
      {...props}
    >
      {active && (
        <LoaderIcon
          data-slot="tool-group-trigger-loader"
          className="aui-tool-group-trigger-loader sf:size-3 sf:shrink-0 sf:animate-spin sf:[animation-duration:0.6s]"
        />
      )}
      <span
        data-slot="tool-group-trigger-label"
        className={cn(
          "aui-tool-group-trigger-label-wrapper sf:inline-block sf:text-start sf:text-xs sf:leading-none sf:font-medium",
          "sf:group-data-[variant=ghost]/tool-group-root:font-normal",
          "sf:group-data-[variant=outline]/tool-group-root:grow",
          "sf:group-data-[variant=muted]/tool-group-root:grow",
          active && "sf:shimmer sf:motion-reduce:animate-none",
        )}
      >
        {label}
      </span>
      <ChevronDownIcon
        data-slot="tool-group-trigger-chevron"
        className={cn(
          "aui-tool-group-trigger-chevron sf:size-3 sf:shrink-0",
          "sf:transition-transform sf:duration-(--animation-duration) sf:ease-[cubic-bezier(0.32,0.72,0,1)] sf:motion-reduce:transition-none",
          "sf:-rotate-90",
          "sf:group-data-open/trigger:rotate-0",
          "sf:group-data-panel-open/trigger:rotate-0",
        )}
      />
    </CollapsibleTrigger>
  );
}

function ToolGroupContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CollapsibleContent>) {
  return (
    <CollapsibleContent
      data-slot="tool-group-content"
      className={cn(
        "aui-tool-group-content sf:relative sf:overflow-hidden sf:text-sm sf:outline-none",
        "sf:group/collapsible-content sf:ease-[cubic-bezier(0.32,0.72,0,1)] sf:motion-reduce:animate-none",
        "sf:data-closed:animate-collapsible-up",
        "sf:data-open:animate-collapsible-down",
        "sf:data-closed:fill-mode-forwards",
        "sf:data-closed:pointer-events-none",
        "sf:[--tw-duration:var(--animation-duration)]",
        className,
      )}
      {...props}
    >
      <div
        className={cn(
          "sf:mt-2 sf:flex sf:flex-col sf:gap-2",
          "sf:group-data-[variant=ghost]/tool-group-root:mt-1 sf:group-data-[variant=ghost]/tool-group-root:gap-1",
          "sf:group-data-[variant=outline]/tool-group-root:mt-3 sf:group-data-[variant=outline]/tool-group-root:border-t sf:group-data-[variant=outline]/tool-group-root:px-4 sf:group-data-[variant=outline]/tool-group-root:pt-3",
          "sf:group-data-[variant=muted]/tool-group-root:mt-3 sf:group-data-[variant=muted]/tool-group-root:border-t sf:group-data-[variant=muted]/tool-group-root:px-4 sf:group-data-[variant=muted]/tool-group-root:pt-3",
          "sf:[&>*]:animate-in sf:[&>*]:fade-in-0 sf:[&>*]:blur-in-[2px] sf:[&>*]:slide-in-from-top-1 sf:[&>*]:animation-duration-(--animation-duration) sf:[&>*]:ease-[cubic-bezier(0.32,0.72,0,1)]",
          "sf:[&>*]:motion-reduce:animate-none",
          "sf:[&>*:nth-child(2)]:[animation-delay:40ms]",
          "sf:[&>*:nth-child(3)]:[animation-delay:80ms]",
          "sf:[&>*:nth-child(4)]:[animation-delay:120ms]",
          "sf:[&>*:nth-child(n+5)]:[animation-delay:160ms]",
        )}
      >
        {children}
      </div>
    </CollapsibleContent>
  );
}

type ToolGroupComponent = FC<
  PropsWithChildren<{ startIndex: number; endIndex: number }>
> & {
  Root: typeof ToolGroupRoot;
  Trigger: typeof ToolGroupTrigger;
  Content: typeof ToolGroupContent;
};

const ToolGroupImpl: FC<
  PropsWithChildren<{ startIndex: number; endIndex: number }>
> = ({ children, startIndex, endIndex }) => {
  const toolCount = endIndex - startIndex + 1;

  return (
    <ToolGroupRoot>
      <ToolGroupTrigger count={toolCount} />
      <ToolGroupContent>{children}</ToolGroupContent>
    </ToolGroupRoot>
  );
};

/**
 * @deprecated This wrapper targets the legacy `components.ToolGroup` prop
 * on `<MessagePrimitive.Parts>`. Use `<MessagePrimitive.GroupedParts>` with
 * a `groupBy` returning `"group-tool"` and compose `ToolGroupRoot` /
 * `ToolGroupTrigger` / `ToolGroupContent` directly. See `thread.tsx`.
 */
const ToolGroup = memo(ToolGroupImpl) as unknown as ToolGroupComponent;

ToolGroup.displayName = "ToolGroup";
ToolGroup.Root = ToolGroupRoot;
ToolGroup.Trigger = ToolGroupTrigger;
ToolGroup.Content = ToolGroupContent;

export {
  ToolGroup,
  ToolGroupRoot,
  ToolGroupTrigger,
  ToolGroupContent,
  toolGroupVariants,
};

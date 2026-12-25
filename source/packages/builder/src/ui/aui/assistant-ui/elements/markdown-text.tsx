"use client";

import "@assistant-ui/react-markdown/styles/dot.css";

import {
  type CodeHeaderProps,
  MarkdownTextPrimitive,
  type MarkdownTextPrimitiveProps,
  memoizeMarkdownComponents,
  useIsMarkdownCodeBlock,
} from "@assistant-ui/react-markdown";
import remarkGfm from "remark-gfm";
import { type FC, memo, useMemo, useState } from "react";
import type { TextMessagePartProps } from "@assistant-ui/react";
import { CheckIcon, CopyIcon } from "lucide-react";

import { TooltipIconButton } from "#ui/aui/assistant-ui/elements/tooltip-icon-button.tsx";
import { useCopyToClipboard } from "#ui/aui/hooks/use-copy-to-clipboard.ts";
import { cn } from "#ui/aui/lib/utils.ts";

type MarkdownTextProps = Partial<TextMessagePartProps> & {
  components?: Parameters<typeof memoizeMarkdownComponents>[0];
  componentsByLanguage?: MarkdownTextPrimitiveProps["componentsByLanguage"];
};

const isShallowEqual = (
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined,
) =>
  a !== undefined &&
  b !== undefined &&
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(b).every((key) => a[key] === b[key]);

const useShallowStable = <T extends Record<string, unknown> | undefined>(
  value: T,
): T => {
  const [stable, setStable] = useState(value);
  if (value !== stable && !isShallowEqual(stable, value)) {
    setStable(value);
    return value;
  }
  return stable;
};

const MarkdownTextImpl: FC<MarkdownTextProps> = ({
  components,
  componentsByLanguage,
}) => {
  const stableComponents = useShallowStable(components);
  const stableComponentsByLanguage = useShallowStable(componentsByLanguage);
  const markdownComponents = useMemo(() => {
    if (!stableComponents) return defaultComponents;
    return {
      ...defaultComponents,
      ...memoizeMarkdownComponents(stableComponents),
    };
  }, [stableComponents]);

  return (
    <MarkdownTextPrimitive
      remarkPlugins={[remarkGfm]}
      className="aui-md"
      components={markdownComponents}
      componentsByLanguage={stableComponentsByLanguage}
      defer
    />
  );
};

export const MarkdownText = memo(MarkdownTextImpl);

const CodeHeader: FC<CodeHeaderProps> = ({ language, code }) => {
  const { isCopied, copyToClipboard } = useCopyToClipboard();
  const onCopy = () => {
    if (!code || isCopied) return;
    copyToClipboard(code);
  };

  return (
    <div className="aui-code-header-root sf:border-border/50 sf:bg-muted/50 sf:mt-3 sf:flex sf:items-center sf:justify-between sf:rounded-t-xl sf:border sf:border-b-0 sf:px-3.5 sf:py-1.5 sf:text-xs">
      <span className="aui-code-header-language sf:text-muted-foreground sf:font-medium sf:lowercase">
        {language}
      </span>
      <TooltipIconButton tooltip="Copy" onClick={onCopy}>
        {!isCopied && (
          <CopyIcon className="sf:animate-in sf:zoom-in-75 sf:fade-in sf:duration-150" />
        )}
        {isCopied && (
          <CheckIcon className="sf:animate-in sf:zoom-in-50 sf:fade-in sf:duration-200 sf:ease-out" />
        )}
      </TooltipIconButton>
    </div>
  );
};

const defaultComponents = memoizeMarkdownComponents({
  h1: ({ className, ...props }) => (
    <h1
      className={cn(
        "aui-md-h1 sf:mt-5 sf:mb-2 sf:scroll-m-20 sf:text-xl sf:font-semibold sf:first:mt-0 sf:last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  h2: ({ className, ...props }) => (
    <h2
      className={cn(
        "aui-md-h2 sf:mt-5 sf:mb-2 sf:scroll-m-20 sf:text-lg sf:font-semibold sf:first:mt-0 sf:last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  h3: ({ className, ...props }) => (
    <h3
      className={cn(
        "aui-md-h3 sf:mt-4 sf:mb-1.5 sf:scroll-m-20 sf:text-base sf:font-semibold sf:first:mt-0 sf:last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  h4: ({ className, ...props }) => (
    <h4
      className={cn(
        "aui-md-h4 sf:mt-3.5 sf:mb-1 sf:scroll-m-20 sf:text-base sf:font-medium sf:first:mt-0 sf:last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  h5: ({ className, ...props }) => (
    <h5
      className={cn(
        "aui-md-h5 sf:mt-3 sf:mb-1 sf:text-sm sf:font-semibold sf:first:mt-0 sf:last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  h6: ({ className, ...props }) => (
    <h6
      className={cn(
        "aui-md-h6 sf:mt-3 sf:mb-1 sf:text-sm sf:font-medium sf:first:mt-0 sf:last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  p: ({ className, ...props }) => (
    <p
      className={cn(
        "aui-md-p sf:my-3 sf:leading-relaxed sf:first:mt-0 sf:last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  a: ({ className, ...props }) => (
    <a
      className={cn(
        "aui-md-a sf:text-primary sf:hover:text-primary/80 sf:underline sf:underline-offset-2",
        className,
      )}
      {...props}
    />
  ),
  blockquote: ({ className, ...props }) => (
    <blockquote
      className={cn(
        "aui-md-blockquote sf:border-muted-foreground/30 sf:text-muted-foreground sf:my-3 sf:border-s-2 sf:ps-4",
        className,
      )}
      {...props}
    />
  ),
  ul: ({ className, ...props }) => (
    <ul
      className={cn(
        "aui-md-ul sf:marker:text-muted-foreground sf:my-3 sf:ms-5 sf:list-disc sf:[&>li]:mt-1",
        className,
      )}
      {...props}
    />
  ),
  ol: ({ className, ...props }) => (
    <ol
      className={cn(
        "aui-md-ol sf:marker:text-muted-foreground sf:my-3 sf:ms-5 sf:list-decimal sf:[&>li]:mt-1",
        className,
      )}
      {...props}
    />
  ),
  hr: ({ className, ...props }) => (
    <hr
      className={cn("aui-md-hr sf:border-muted-foreground/20 sf:my-3", className)}
      {...props}
    />
  ),
  table: ({ className, ...props }) => (
    <div className="aui-md-table-wrapper sf:my-3 sf:overflow-x-auto">
      <table
        className={cn(
          "aui-md-table sf:w-full sf:border-separate sf:border-spacing-0",
          className,
        )}
        {...props}
      />
    </div>
  ),
  th: ({ className, ...props }) => (
    <th
      className={cn(
        "aui-md-th sf:bg-muted sf:px-3 sf:py-1.5 sf:text-start sf:font-medium sf:first:rounded-ss-lg sf:last:rounded-se-lg sf:[[align=center]]:text-center sf:[[align=right]]:text-right",
        className,
      )}
      {...props}
    />
  ),
  td: ({ className, ...props }) => (
    <td
      className={cn(
        "aui-md-td sf:border-muted-foreground/20 sf:border-s sf:border-b sf:px-3 sf:py-1.5 sf:text-start sf:last:border-e sf:[[align=center]]:text-center sf:[[align=right]]:text-right",
        className,
      )}
      {...props}
    />
  ),
  tr: ({ className, ...props }) => (
    <tr
      className={cn(
        "aui-md-tr sf:m-0 sf:border-b sf:p-0 sf:first:border-t sf:[&:last-child>td:first-child]:rounded-es-lg sf:[&:last-child>td:last-child]:rounded-ee-lg",
        className,
      )}
      {...props}
    />
  ),
  li: ({ className, ...props }) => (
    <li className={cn("aui-md-li sf:leading-relaxed", className)} {...props} />
  ),
  strong: ({ className, ...props }) => (
    <strong
      className={cn("aui-md-strong sf:font-semibold", className)}
      {...props}
    />
  ),
  sup: ({ className, ...props }) => (
    <sup
      className={cn("aui-md-sup sf:[&>a]:text-xs sf:[&>a]:no-underline", className)}
      {...props}
    />
  ),
  pre: ({ className, ...props }) => (
    <pre
      className={cn(
        "aui-md-pre sf:border-border/50 sf:bg-muted/30 sf:overflow-x-auto sf:rounded-t-none sf:rounded-b-xl sf:border sf:border-t-0 sf:p-3.5 sf:text-[13px] sf:leading-relaxed",
        className,
      )}
      {...props}
    />
  ),
  code: function Code({ className, ...props }) {
    const isCodeBlock = useIsMarkdownCodeBlock();
    return (
      <code
        className={cn(
          !isCodeBlock &&
            "aui-md-inline-code sf:bg-muted sf:rounded-md sf:px-1.5 sf:py-0.5 sf:font-mono sf:text-[0.85em]",
          className,
        )}
        {...props}
      />
    );
  },
  CodeHeader,
});

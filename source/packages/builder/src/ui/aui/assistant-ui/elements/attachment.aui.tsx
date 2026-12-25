"use client";

import {
  type PropsWithChildren,
  useState,
  type FC,
  isValidElement,
} from "react";
import {
  XIcon,
  PlusIcon,
  FileText,
  Loader2Icon,
  AlertCircleIcon,
} from "lucide-react";
import {
  AttachmentPrimitive,
  AuiIf, // Seaforms: for the attach button's condition
  ComposerPrimitive,
  MessagePrimitive,
} from "@assistant-ui/react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "#ui/aui/ui/tooltip.tsx";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogTrigger,
} from "#ui/aui/ui/dialog.tsx";
import {
  Avatar,
  AvatarImage,
  AvatarFallback,
} from "#ui/aui/ui/avatar.tsx";
import { TooltipIconButton } from "#ui/aui/assistant-ui/elements/tooltip-icon-button.tsx";
import { useAttachmentState } from "./attachment-state.ts";
import { cn } from "#ui/aui/lib/utils.ts";

type AttachmentPreviewProps = {
  src: string;
  name: string;
};

const AttachmentPreview: FC<AttachmentPreviewProps> = ({ src, name }) => {
  const [isLoaded, setIsLoaded] = useState(false);
  return (
    // A picture wrapper marks a deliberate native img for the Next.js lint, because
    // next/image needs per-host config for runtime URLs and only exists in Next.js.
    <picture className="sf:contents">
      <img
        src={src}
        alt={`Preview of ${name}`}
        className={cn(
          "sf:block sf:h-auto sf:max-h-[80vh] sf:w-auto sf:max-w-full sf:rounded-sm sf:object-contain sf:transition-opacity sf:duration-300 sf:motion-reduce:transition-none",
          isLoaded
            ? "aui-attachment-preview-image-loaded sf:opacity-100"
            : "aui-attachment-preview-image-loading sf:opacity-0",
        )}
        onLoad={() => setIsLoaded(true)}
      />
    </picture>
  );
};

type AttachmentPreviewDialogProps = PropsWithChildren<{
  src: string | undefined;
  name: string;
}>;

const AttachmentPreviewDialog: FC<AttachmentPreviewDialogProps> = ({
  children,
  src,
  name,
}) => {
  if (!src) return children;

  return (
    <Dialog>
      <DialogTrigger
        className="aui-attachment-preview-trigger sf:cursor-zoom-in"
        asChild
      >
        {isValidElement(children) ? (
          children
        ) : (
          <button type="button">{children}</button>
        )}
      </DialogTrigger>
      <DialogContent className="aui-attachment-preview-dialog-content sf:[&>button]:bg-foreground/60 sf:[&>button]:hover:bg-foreground/80 sf:[&_svg]:text-background sf:p-2 sf:sm:max-w-3xl sf:[&>button]:rounded-full sf:[&>button]:p-1 sf:[&>button]:opacity-100 sf:[&>button]:ring-0!">
        <DialogTitle className="aui-sr-only sf:sr-only">
          Preview {name}
        </DialogTitle>
        <div className="aui-attachment-preview sf:bg-background sf:relative sf:mx-auto sf:flex sf:max-h-[80dvh] sf:w-full sf:items-center sf:justify-center sf:overflow-hidden sf:rounded-sm">
          <AttachmentPreview src={src} name={name} />
        </div>
      </DialogContent>
    </Dialog>
  );
};

const AttachmentThumb: FC<{ src: string | undefined }> = ({ src }) => {
  return (
    <Avatar className="aui-attachment-tile-avatar sf:h-full sf:w-full sf:rounded-none">
      <AvatarImage
        src={src}
        alt=""
        className="aui-attachment-tile-image sf:rounded-none sf:object-cover"
      />
      <AvatarFallback>
        <FileText className="aui-attachment-tile-fallback-icon sf:text-muted-foreground/80 sf:size-6 sf:stroke-[1.5]" />
      </AvatarFallback>
    </Avatar>
  );
};

const AttachmentUI: FC = () => {
  const {
    isComposer,
    src,
    isImage,
    name,
    typeLabel,
    isUploading,
    isError,
    errorMessage,
  } = useAttachmentState();

  return (
    <TooltipProvider>
      <Tooltip>
        <AttachmentPrimitive.Root
          className={cn(
            "aui-attachment-root sf:relative",
            isComposer &&
              "sf:animate-in sf:fade-in-0 sf:zoom-in-95 sf:duration-200 sf:motion-reduce:animate-none",
            isImage &&
              !isComposer &&
              "aui-attachment-root-message sf:only:*:first:size-24",
          )}
        >
          <AttachmentPreviewDialog src={src} name={name}>
            <TooltipTrigger asChild>
              <div
                className={cn(
                  "aui-attachment-tile sf:bg-muted sf:hover:after:bg-foreground/10 sf:focus-visible:ring-ring/50 sf:relative sf:size-14 sf:overflow-hidden sf:rounded-[calc(var(--composer-radius,1rem)-var(--composer-padding,8px))] sf:transition-transform sf:outline-none sf:after:pointer-events-none sf:after:absolute sf:after:inset-0 sf:after:rounded-[inherit] sf:after:ring-1 sf:after:ring-black/10 sf:after:transition-colors sf:after:ring-inset sf:focus-visible:ring-1 sf:motion-reduce:transition-none sf:dark:after:ring-white/10",
                  src ? "sf:cursor-zoom-in sf:active:scale-[0.96]" : "sf:cursor-default",
                  isError &&
                    "sf:after:ring-destructive/60 sf:dark:after:ring-destructive/60",
                )}
                role={src ? "button" : "group"}
                tabIndex={0}
                onKeyDown={
                  src
                    ? (e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.currentTarget.click();
                        } else if (e.key === " ") {
                          e.preventDefault();
                        }
                      }
                    : undefined
                }
                onKeyUp={
                  src
                    ? (e) => {
                        if (e.key === " ") e.currentTarget.click();
                      }
                    : undefined
                }
                aria-label={`${src ? `Preview ${name}` : `${typeLabel} attachment ${name}`}${
                  isError ? ", upload failed" : isUploading ? ", uploading" : ""
                }`}
              >
                <AttachmentThumb src={src} />
                {isUploading && (
                  <div
                    aria-hidden="true"
                    className="aui-attachment-tile-uploading sf:bg-background/60 sf:animate-in sf:fade-in-0 sf:absolute sf:inset-0 sf:flex sf:items-center sf:justify-center sf:backdrop-blur-[2px] sf:motion-reduce:animate-none"
                  >
                    <Loader2Icon className="sf:text-muted-foreground sf:size-4 sf:animate-spin" />
                  </div>
                )}
                {isError && (
                  <div
                    aria-hidden="true"
                    className="aui-attachment-tile-error sf:bg-background/70 sf:animate-in sf:fade-in-0 sf:absolute sf:inset-0 sf:flex sf:items-center sf:justify-center sf:backdrop-blur-[2px] sf:motion-reduce:animate-none"
                  >
                    <AlertCircleIcon className="sf:text-destructive sf:size-4" />
                  </div>
                )}
              </div>
            </TooltipTrigger>
          </AttachmentPreviewDialog>
          {isComposer && <AttachmentRemove name={name} />}
        </AttachmentPrimitive.Root>
        <TooltipContent side="top">
          <AttachmentPrimitive.Name />
          {errorMessage && (
            <p className="aui-attachment-error-message">{errorMessage}</p>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

const AttachmentRemove: FC<{ name: string }> = ({ name }) => {
  return (
    <AttachmentPrimitive.Remove asChild>
      <TooltipIconButton
        tooltip={`Remove ${name}`}
        className="aui-attachment-tile-remove sf:absolute sf:end-1 sf:top-1 sf:size-5 sf:rounded-full sf:bg-black/50! sf:text-white sf:after:absolute sf:after:-inset-1.5 sf:hover:bg-black/70! sf:hover:text-white! sf:active:scale-[0.96] sf:motion-reduce:transition-none"
        side="top"
      >
        <XIcon className="aui-attachment-remove-icon sf:size-3 sf:stroke-[2.5]" />
      </TooltipIconButton>
    </AttachmentPrimitive.Remove>
  );
};

export const UserMessageAttachments: FC = () => {
  return (
    <div className="aui-user-message-attachments-end sf:col-span-full sf:col-start-1 sf:row-start-1 sf:flex sf:w-full sf:flex-row sf:justify-end sf:gap-2 sf:empty:hidden">
      <MessagePrimitive.Attachments>
        {() => <AttachmentUI />}
      </MessagePrimitive.Attachments>
    </div>
  );
};

export const ComposerAttachments: FC = () => {
  return (
    <div className="aui-composer-attachments sf:flex sf:w-full sf:flex-row sf:items-center sf:gap-2 sf:overflow-x-auto sf:empty:hidden">
      <ComposerPrimitive.Attachments>
        {() => <AttachmentUI />}
      </ComposerPrimitive.Attachments>
    </div>
  );
};

export const ComposerAddAttachment: FC = () => {
  return (
    // Seaforms: only where the runtime takes attachments (AddAttachment shows without an adapter, and adding one fails).
    <AuiIf condition={(s) => s.thread.capabilities.attachments}>
    <ComposerPrimitive.AddAttachment asChild>
      <TooltipIconButton
        tooltip="Add Attachment"
        side="bottom"
        variant="ghost"
        size="icon"
        className="aui-composer-add-attachment sf:text-muted-foreground sf:hover:text-foreground sf:hover:bg-muted-foreground/15 sf:dark:border-muted-foreground/15 sf:dark:hover:bg-muted-foreground/30 sf:size-7 sf:rounded-full sf:active:scale-[0.96] sf:motion-reduce:transition-none"
        aria-label="Add Attachment"
      >
        <PlusIcon className="aui-attachment-add-icon sf:size-4" />
      </TooltipIconButton>
    </ComposerPrimitive.AddAttachment>
    </AuiIf>
  );
};

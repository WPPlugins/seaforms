"use client";

import {
  ComposerAddAttachment,
  ComposerAttachments,
  UserMessageAttachments,
} from "#ui/aui/assistant-ui/elements/attachment.aui.tsx";
import { File, getFileHref } from "#ui/aui/assistant-ui/elements/file.tsx";
import { ThreadFollowupSuggestions } from "#ui/aui/assistant-ui/elements/follow-up-suggestions.aui.tsx";
import { Image as MessageImage } from "#ui/aui/assistant-ui/elements/image.tsx";
import { MarkdownText } from "#ui/aui/assistant-ui/elements/markdown-text.tsx";
import {
  Reasoning,
  ReasoningContent,
  ReasoningRoot,
  ReasoningText,
  ReasoningTrigger,
} from "#ui/aui/assistant-ui/elements/reasoning.aui.tsx";
import { ToolFallback } from "#ui/aui/assistant-ui/elements/tool-fallback.aui.tsx";
import {
  ToolGroupContent,
  ToolGroupRoot,
  ToolGroupTrigger,
} from "#ui/aui/assistant-ui/elements/tool-group.aui.tsx";
import { TooltipIconButton } from "#ui/aui/assistant-ui/elements/tooltip-icon-button.tsx";
import { Button } from "#ui/aui/ui/button.tsx";
import { Skeleton } from "#ui/aui/ui/skeleton.tsx";
import { cn } from "#ui/aui/lib/utils.ts";
import {
  ActionBarMorePrimitive,
  ActionBarPrimitive,
  AuiIf,
  type AssistantState,
  BranchPickerPrimitive,
  ComposerPrimitive,
  ErrorPrimitive,
  groupPartByType,
  MessagePrimitive,
  SuggestionPrimitive,
  ThreadPrimitive,
  type FileMessagePartComponent,
  type ImageMessagePartComponent,
  type TextMessagePartComponent,
  type ToolCallMessagePartComponent,
  useAuiState,
} from "@assistant-ui/react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  AudioLinesIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  MicIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PhoneIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
  Loader2Icon,
  SquareIcon,
  PlayIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "lucide-react";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type FC,
  type PropsWithChildren,
} from "react";

export type ThreadGroupPart = MessagePrimitive.GroupedParts.GroupPart;

const DefaultToolGroup: FC<PropsWithChildren<{ group: ThreadGroupPart }>> = ({
  group,
  children,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <ToolGroupRoot
      variant="ghost"
      open={open || group.counts.requiresAction > 0}
      onOpenChange={setOpen}
    >
      <ToolGroupTrigger
        count={group.indices.length}
        active={group.status.type === "running"}
      />
      <ToolGroupContent>{children}</ToolGroupContent>
    </ToolGroupRoot>
  );
};

const shouldShowComposerResume = (s: AssistantState) =>
  !!s.thread.canResume && s.composer.type === "thread" && s.composer.isEmpty;

const reasoningDuration = (timing: ThreadGroupPart["timing"]) =>
  timing?.completedAt === undefined
    ? undefined
    : Math.round((timing.completedAt - timing.startedAt) / 1000);

/**
 * Optional component overrides for the thread. `AssistantMessage` and
 * `Welcome` replace whole sections; the message slots override tool calls,
 * part groups, and the pending indicator. Tool UIs registered
 * by name (toolkit `render`, `useAssistantDataUI`) take precedence over
 * `ToolFallback`. When `TaskGroup` is set, tool calls that carry a nested
 * conversation and have no registered UI render through it instead of the
 * tool group; without it they render like any other tool call.
 * `ComposerExtra` renders in the composer's action row beside the attach
 * button.
 */
export type ThreadComponents = {
  AssistantMessage?: ComponentType | undefined;
  Welcome?: ComponentType | undefined;
  Indicator?: ComponentType | undefined;
  ToolFallback?: ToolCallMessagePartComponent | undefined;
  ToolGroup?:
    | ComponentType<PropsWithChildren<{ group: ThreadGroupPart }>>
    | undefined;
  ReasoningGroup?:
    | ComponentType<PropsWithChildren<{ group: ThreadGroupPart }>>
    | undefined;
  TaskGroup?: ComponentType<{ group: ThreadGroupPart }> | undefined;
  ComposerExtra?: ComponentType | undefined;
  /** Seaforms: replaces the assistant message's action bar (ours has the reply's Undo, and a Copy that works in framed panels). */
  ActionBar?: ComponentType | undefined;
};

const messageGroupBy = groupPartByType({
  reasoning: ["group-chainOfThought", "group-reasoning"],
  "tool-call": ["group-chainOfThought", "group-tool"],
  "standalone-tool-call": [],
});

type ThreadGroupKey =
  | "group-chainOfThought"
  | "group-reasoning"
  | "group-tool"
  | "group-task";

const TASK_GROUP_PATH: readonly ThreadGroupKey[] = [
  "group-chainOfThought",
  "group-task",
];

const taskAwareGroupBy = (
  part: Parameters<typeof messageGroupBy>[0],
  context?: Parameters<typeof messageGroupBy>[1],
): readonly ThreadGroupKey[] => {
  const path = messageGroupBy(part, context);
  return part.type === "tool-call" &&
    part.messages !== undefined &&
    path.length > 0 &&
    !context?.toolUIs?.[part.toolName]?.length
    ? TASK_GROUP_PATH
    : path;
};

export type ThreadProps = {
  components?: ThreadComponents | undefined;
  autoFocus?: boolean | undefined;
};

const EMPTY_COMPONENTS: ThreadComponents = {};

const ThreadComponentsContext =
  createContext<ThreadComponents>(EMPTY_COMPONENTS);

// Startup exposes a loading placeholder thread; treat it as a new chat so
// the composer mounts centered. Loads after startup keep the docked layout.
const isNewChatView = (s: AssistantState) =>
  s.thread.messages.length === 0 &&
  (!s.thread.isLoading || s.threads.isLoading);

// A switched thread that is still fetching its history: skeleton, not welcome.
const isHistoryLoadingView = (s: AssistantState) =>
  s.thread.messages.length === 0 &&
  s.thread.isLoading &&
  !s.thread.isDisabled &&
  !s.threads.isLoading;

const ThreadHistorySkeleton: FC = () => (
  <div
    data-slot="aui_thread-history-skeleton"
    role="status"
    className="sf:animate-in sf:fade-in sf:fill-mode-both sf:flex sf:flex-col sf:gap-y-6 sf:[animation-delay:150ms] sf:[animation-duration:200ms]"
  >
    <span className="sf:sr-only">Loading conversation</span>
    <Skeleton className="sf:ml-auto sf:h-9 sf:w-2/5 sf:rounded-xl sf:motion-reduce:animate-none" />
    <div className="sf:flex sf:flex-col sf:gap-y-2">
      <Skeleton className="sf:h-4 sf:w-11/12 sf:motion-reduce:animate-none" />
      <Skeleton className="sf:h-4 sf:w-4/5 sf:motion-reduce:animate-none" />
      <Skeleton className="sf:h-4 sf:w-3/5 sf:motion-reduce:animate-none" />
    </div>
    <Skeleton className="sf:ml-auto sf:h-9 sf:w-1/3 sf:rounded-xl sf:motion-reduce:animate-none" />
    <div className="sf:flex sf:flex-col sf:gap-y-2">
      <Skeleton className="sf:h-4 sf:w-10/12 sf:motion-reduce:animate-none" />
      <Skeleton className="sf:h-4 sf:w-2/3 sf:motion-reduce:animate-none" />
    </div>
  </div>
);

export const Thread: FC<ThreadProps> = ({
  components = EMPTY_COMPONENTS,
  autoFocus = true,
}) => {
  const isEmpty = useAuiState(isNewChatView);

  return (
    <ThreadComponentsContext.Provider value={components}>
      <ThreadRoot isEmpty={isEmpty} autoFocus={autoFocus} />
    </ThreadComponentsContext.Provider>
  );
};

const ThreadRoot: FC<{ isEmpty: boolean; autoFocus: boolean }> = ({
  isEmpty,
  autoFocus,
}) => {
  const { Welcome = ThreadWelcome } = useContext(ThreadComponentsContext);

  return (
    <ThreadPrimitive.Root
      className="aui-root aui-thread-root sf:bg-background sf:@container sf:flex sf:h-full sf:flex-col"
      style={{
        ["--thread-max-width" as string]: "44rem",
        ["--composer-bg" as string]:
          "color-mix(in oklab, var(--color-muted) 30%, transparent)",
        ["--composer-radius" as string]: "1rem",
        ["--composer-padding" as string]: "8px",
      }}
    >
      <ThreadPrimitive.Viewport
        turnAnchor="top"
        data-slot="aui_thread-viewport"
        className="sf:relative sf:flex sf:flex-1 sf:flex-col sf:overflow-x-auto sf:overflow-y-scroll sf:scroll-smooth"
      >
        <div
          className={cn(
            "sf:mx-auto sf:flex sf:w-full sf:max-w-(--thread-max-width) sf:flex-1 sf:flex-col sf:px-4 sf:pt-4",
            isEmpty && "sf:justify-center",
          )}
        >
          <AuiIf condition={isNewChatView}>
            <Welcome />
          </AuiIf>
          <AuiIf condition={isHistoryLoadingView}>
            <ThreadHistorySkeleton />
          </AuiIf>

          <ThreadLoadEarlier />

          <div
            data-slot="aui_message-group"
            // Seaforms: read out as it comes.
            role="log"
            aria-live="polite"
            aria-label="Conversation"
            className="sf:mb-14 sf:flex sf:flex-col sf:gap-y-6 sf:empty:hidden"
          >
            <ThreadPrimitive.Messages>
              {() => <ThreadMessage />}
            </ThreadPrimitive.Messages>
          </div>

          <ThreadPrimitive.ViewportFooter
            className={cn(
              "aui-thread-viewport-footer sf:bg-background sf:flex sf:flex-col sf:gap-4 sf:overflow-visible sf:pb-4 sf:md:pb-6",
              !isEmpty &&
                "sf:sticky sf:bottom-0 sf:mt-auto sf:rounded-t-(--composer-radius)",
            )}
          >
            <ThreadScrollToBottom />
            <ThreadFollowupSuggestions />
            <Composer autoFocus={autoFocus} />
            <AuiIf condition={(s) => isNewChatView(s) && s.composer.isEmpty}>
              <ThreadSuggestions />
            </AuiIf>
          </ThreadPrimitive.ViewportFooter>
        </div>
      </ThreadPrimitive.Viewport>
    </ThreadPrimitive.Root>
  );
};

const ThreadMessage: FC = () => {
  const { AssistantMessage: AssistantMessageComponent = AssistantMessage } =
    useContext(ThreadComponentsContext);
  const role = useAuiState((s) => s.message.role);
  const isEditing = useAuiState((s) => s.message.composer.isEditing);
  const isSpoken = useAuiState((s) => s.message.metadata.modality === "voice");

  if (isEditing) return <EditComposer />;
  if (isSpoken) return <SpokenMessage />;
  if (role === "user") return <UserMessage />;
  return <AssistantMessageComponent />;
};

type VoiceRunPosition = "single" | "start" | "middle" | "end";

const useVoiceRunPosition = (): VoiceRunPosition =>
  useAuiState((s) => {
    const before =
      s.thread.messages[s.message.index - 1]?.metadata.modality === "voice";
    const after =
      s.thread.messages[s.message.index + 1]?.metadata.modality === "voice";
    if (before) return after ? "middle" : "end";
    return after ? "start" : "single";
  });

const SpokenText: TextMessagePartComponent = ({ text }) => (
  <p className="aui-spoken-message-text sf:m-0">{text}</p>
);

const SpokenMessage: FC = () => {
  const role = useAuiState((s) => s.message.role);
  const position = useVoiceRunPosition();
  const isSpeaking = useAuiState(
    (s) =>
      s.message.role === "assistant" && s.message.status?.type === "running",
  );
  const opensExchange = position === "start" || position === "single";

  return (
    <MessagePrimitive.Root
      data-slot="aui_spoken-message-root"
      data-role={role}
      data-voice-run={position}
      className={cn(
        "aui-spoken-message sf:bg-muted/40 sf:mx-2 sf:px-3 sf:py-1.5 sf:[contain-intrinsic-size:auto_48px] sf:[content-visibility:auto]",
        position === "single" && "sf:rounded-xl sf:py-2",
        position === "start" && "sf:rounded-t-xl sf:pt-2",
        position === "middle" && "sf:-mt-6",
        position === "end" && "sf:-mt-6 sf:rounded-b-xl sf:pb-2",
      )}
    >
      {opensExchange && (
        <div
          data-slot="aui_spoken-exchange-header"
          className="sf:text-muted-foreground sf:mb-1.5 sf:flex sf:items-center sf:gap-1.5 sf:text-xs"
        >
          <PhoneIcon className="sf:size-3" aria-hidden />
          <span>Voice conversation</span>
        </div>
      )}
      <div
        data-slot="aui_spoken-message-content"
        className="sf:text-foreground sf:flex sf:items-start sf:gap-2 sf:text-sm sf:leading-relaxed"
      >
        <span className="sf:text-muted-foreground sf:mt-1 sf:shrink-0" aria-hidden>
          {role === "user" ? (
            <MicIcon className="sf:size-3.5" />
          ) : (
            <AudioLinesIcon className="sf:size-3.5" />
          )}
        </span>
        <span className="sf:sr-only">
          {role === "user" ? "You said" : "Assistant said"}
        </span>
        <div className="sf:min-w-0 sf:flex-1 sf:wrap-break-word">
          <MessagePrimitive.Parts components={{ Text: SpokenText }} />
          {isSpeaking && (
            <span
              data-slot="aui_spoken-message-indicator"
              role="status"
              className="sf:text-muted-foreground sf:ms-1 sf:animate-pulse sf:font-sans"
              aria-label="Assistant is speaking"
            >
              ●
            </span>
          )}
        </div>
        <SpokenActionBar />
      </div>
    </MessagePrimitive.Root>
  );
};

const SpokenActionBar: FC = () => {
  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      autohide="always"
      className="aui-spoken-action-bar sf:text-muted-foreground sf:flex sf:shrink-0 sf:gap-1"
    >
      <ActionBarPrimitive.Copy asChild>
        <TooltipIconButton tooltip="Copy" className="sf:size-6">
          <AuiIf condition={(s) => s.message.isCopied}>
            <CheckIcon className="sf:animate-in sf:zoom-in-50 sf:fade-in sf:duration-200 sf:ease-out" />
          </AuiIf>
          <AuiIf condition={(s) => !s.message.isCopied}>
            <CopyIcon className="sf:animate-in sf:zoom-in-75 sf:fade-in sf:duration-150" />
          </AuiIf>
        </TooltipIconButton>
      </ActionBarPrimitive.Copy>
    </ActionBarPrimitive.Root>
  );
};

const FOCUSABLE_SELECTOR =
  "a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1']):not([disabled])";

const nextFocusable = (start: Element) => {
  for (
    let element = start.nextElementSibling;
    element;
    element = element.nextElementSibling
  ) {
    const target = element.matches(FOCUSABLE_SELECTOR)
      ? element
      : element.querySelector(FOCUSABLE_SELECTOR);
    if (target instanceof HTMLElement) return target;
  }
  return null;
};

const ThreadLoadEarlier: FC = () => {
  const visible = useAuiState(
    (s) => s.thread.hasEarlier || s.thread.isLoadingEarlier,
  );
  const loading = useAuiState((s) => s.thread.isLoadingEarlier);
  const slotRef = useRef<HTMLDivElement>(null);
  const focusedRef = useRef<Element | null>(null);

  // The last page removes the button; a keyboard user on it continues from the
  // next control in tab order rather than from the document body.
  useLayoutEffect(() => {
    const focused = focusedRef.current;
    const slot = slotRef.current;
    if (visible || !focused || focused.isConnected || !slot) return;
    focusedRef.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    nextFocusable(slot)?.focus();
  }, [visible]);

  return (
    <div
      ref={slotRef}
      className="sf:contents"
      onFocus={(event) => {
        focusedRef.current = event.target;
      }}
    >
      <span role="status" className="sf:sr-only">
        {loading ? "Loading earlier messages" : ""}
      </span>
      {visible && (
        <ThreadPrimitive.LoadEarlier asChild>
          <Button
            variant="ghost"
            size="sm"
            data-slot="aui_thread-load-earlier"
            className="aui-thread-load-earlier sf:text-muted-foreground sf:mb-6 sf:self-center sf:rounded-full"
          >
            <span
              className={cn(loading && "sf:shimmer sf:motion-reduce:animate-none")}
            >
              {loading ? "Loading earlier messages" : "Load earlier messages"}
            </span>
          </Button>
        </ThreadPrimitive.LoadEarlier>
      )}
    </div>
  );
};

const ThreadScrollToBottom: FC = () => {
  return (
    <ThreadPrimitive.ScrollToBottom asChild>
      <TooltipIconButton
        tooltip="Scroll to bottom"
        variant="outline"
        className="aui-thread-scroll-to-bottom sf:dark:border-border sf:dark:bg-background sf:dark:hover:bg-accent sf:absolute sf:-top-12 sf:z-10 sf:self-center sf:rounded-full sf:p-4 sf:disabled:invisible"
      >
        <ArrowDownIcon />
      </TooltipIconButton>
    </ThreadPrimitive.ScrollToBottom>
  );
};

const ThreadWelcome: FC = () => {
  return (
    <div className="aui-thread-welcome-root sf:mb-6 sf:flex sf:flex-col sf:px-2">
      <p className="aui-thread-welcome-message-inner sf:fade-in sf:slide-in-from-bottom-1 sf:animate-in sf:fill-mode-both sf:text-2xl sf:font-medium sf:tracking-tight sf:duration-200">
        How can I help you today?
      </p>
    </div>
  );
};

const ThreadSuggestions: FC = () => {
  return (
    <div className="aui-thread-welcome-suggestions sf:flex sf:w-full sf:flex-col">
      <ThreadPrimitive.Suggestions>
        {() => <ThreadSuggestionItem />}
      </ThreadPrimitive.Suggestions>
    </div>
  );
};

const ThreadSuggestionItem: FC = () => {
  return (
    <div className="aui-thread-welcome-suggestion-display sf:fade-in sf:slide-in-from-bottom-2 sf:animate-in sf:fill-mode-both sf:duration-200">
      <SuggestionPrimitive.Trigger send asChild>
        <button
          type="button"
          className="aui-thread-welcome-suggestion sf:group sf:hover:bg-foreground/[0.03] sf:focus-visible:ring-ring/50 sf:flex sf:w-full sf:items-baseline sf:gap-2.5 sf:rounded-md sf:px-2 sf:py-2 sf:text-start sf:text-sm sf:transition-colors sf:outline-none sf:focus-visible:ring-1 sf:motion-reduce:transition-none"
        >
          <span
            aria-hidden
            className="sf:text-muted-foreground/60 sf:group-hover:text-foreground sf:font-mono sf:text-xs sf:transition-colors sf:motion-reduce:transition-none"
          >
            {">"}
          </span>
          <span className="sf:min-w-0 sf:flex-1 sf:truncate">
            <SuggestionPrimitive.Title className="aui-thread-welcome-suggestion-text-1 sf:text-foreground" />{" "}
            <SuggestionPrimitive.Description className="aui-thread-welcome-suggestion-text-2 sf:text-muted-foreground sf:empty:hidden" />
          </span>
        </button>
      </SuggestionPrimitive.Trigger>
    </div>
  );
};

const Composer: FC<{ autoFocus: boolean }> = ({ autoFocus }) => {
  return (
    <ComposerPrimitive.Root className="aui-composer-root sf:relative sf:flex sf:w-full sf:flex-col">
      <ComposerPrimitive.AttachmentDropzone asChild>
        <div
          data-slot="aui_composer-shell"
          className="sf:border-foreground/10 sf:focus-within:border-foreground/25 sf:data-[dragging=true]:border-ring sf:flex sf:w-full sf:cursor-text sf:flex-col sf:gap-2 sf:rounded-(--composer-radius) sf:border sf:bg-(--composer-bg) sf:p-(--composer-padding) sf:transition-[border-color] sf:data-[dragging=true]:border-dashed sf:data-[dragging=true]:bg-[color-mix(in_oklab,var(--color-accent)_50%,var(--color-background))]"
        >
          <ComposerAttachments />
          <ComposerPrimitive.Input
            placeholder="Ask for a change…" // Seaforms: what it's for
            className="aui-composer-input sf:caret-primary sf:placeholder:text-muted-foreground/60 sf:max-h-48 sf:min-h-10 sf:w-full sf:resize-none sf:bg-transparent sf:px-2.5 sf:py-1 sf:text-base sf:leading-6 sf:outline-none"
            rows={1}
            autoFocus={autoFocus}
            enterKeyHint="send"
            aria-label="Ask AI to change this form" // Seaforms: what it's for
          />
          <ComposerAction />
        </div>
      </ComposerPrimitive.AttachmentDropzone>
    </ComposerPrimitive.Root>
  );
};

const ComposerAction: FC = () => {
  const { ComposerExtra } = useContext(ThreadComponentsContext);
  // The stop control only cancels the send while no run it could stop is going.
  const isSending = useAuiState(
    (s) =>
      s.composer.submission !== undefined &&
      !(s.thread.isRunning && s.thread.capabilities.cancel),
  );

  return (
    <div className="aui-composer-action-wrapper sf:relative sf:flex sf:items-center sf:justify-between">
      {ComposerExtra ? (
        <div className="aui-composer-action-start sf:flex sf:items-center sf:gap-1.5">
          <ComposerAddAttachment />
          <ComposerExtra />
        </div>
      ) : (
        <ComposerAddAttachment />
      )}
      <div className="sf:flex sf:items-center sf:gap-1.5">
        <AuiIf condition={(s) => s.thread.capabilities.dictation}>
          <AuiIf condition={(s) => s.composer.dictation == null}>
            <ComposerPrimitive.Dictate asChild>
              <TooltipIconButton
                tooltip="Voice input"
                side="bottom"
                type="button"
                variant="ghost"
                size="icon"
                className="aui-composer-dictate sf:text-muted-foreground sf:hover:text-foreground sf:size-7 sf:rounded-full"
                aria-label="Start voice input"
              >
                <MicIcon className="aui-composer-dictate-icon sf:size-4" />
              </TooltipIconButton>
            </ComposerPrimitive.Dictate>
          </AuiIf>
          <AuiIf condition={(s) => s.composer.dictation != null}>
            <ComposerPrimitive.StopDictation asChild>
              <TooltipIconButton
                tooltip="Stop dictation"
                side="bottom"
                type="button"
                variant="ghost"
                size="icon"
                className="aui-composer-stop-dictation sf:text-destructive sf:size-7 sf:rounded-full"
                aria-label="Stop voice input"
              >
                <SquareIcon className="aui-composer-stop-dictation-icon sf:size-3.5 sf:animate-pulse sf:fill-current" />
              </TooltipIconButton>
            </ComposerPrimitive.StopDictation>
          </AuiIf>
        </AuiIf>
        <AuiIf
          condition={(s) =>
            (!s.composer.canCancel ||
              (s.thread.voice !== undefined &&
                s.composer.submission === undefined)) &&
            !shouldShowComposerResume(s)
          }
        >
          <ComposerPrimitive.Send asChild>
            <TooltipIconButton
              tooltip="Send message"
              side="bottom"
              type="button"
              variant="default"
              size="icon"
              className="aui-composer-send sf:size-7 sf:rounded-full"
              aria-label="Send message"
            >
              <ArrowUpIcon className="aui-composer-send-icon sf:size-4" />
            </TooltipIconButton>
          </ComposerPrimitive.Send>
        </AuiIf>
        <AuiIf condition={shouldShowComposerResume}>
          <ComposerPrimitive.Resume asChild>
            <TooltipIconButton
              tooltip="Resume generating"
              side="bottom"
              type="button"
              variant="default"
              size="icon"
              className="aui-composer-resume sf:size-7 sf:rounded-full"
              aria-label="Resume generating"
            >
              <PlayIcon className="aui-composer-resume-icon sf:size-4" />
            </TooltipIconButton>
          </ComposerPrimitive.Resume>
        </AuiIf>
        <AuiIf
          condition={(s) =>
            s.composer.canCancel &&
            (s.thread.voice === undefined ||
              s.composer.submission !== undefined)
          }
        >
          <ComposerPrimitive.Cancel asChild>
            <Button
              type="button"
              variant="default"
              size="icon"
              className="aui-composer-cancel sf:size-7 sf:rounded-full"
              aria-label={isSending ? "Cancel sending" : "Stop generating"}
            >
              <SquareIcon className="aui-composer-cancel-icon sf:size-3.5 sf:fill-current" />
            </Button>
          </ComposerPrimitive.Cancel>
        </AuiIf>
      </div>
    </div>
  );
};

const MessageError: FC = () => {
  return (
    <MessagePrimitive.Error>
      <ErrorPrimitive.Root className="aui-message-error-root sf:group/error sf:border-destructive sf:bg-destructive/10 sf:text-destructive sf:dark:bg-destructive/5 sf:data-[run-state=in-progress]:border-border sf:data-[run-state=in-progress]:bg-muted/40 sf:data-[run-state=in-progress]:text-muted-foreground sf:mt-2 sf:flex sf:flex-wrap sf:items-center sf:gap-x-3 sf:gap-y-2 sf:rounded-md sf:border sf:p-3 sf:text-sm sf:data-[run-state=stale]:border-amber-500/40 sf:data-[run-state=stale]:bg-amber-500/10 sf:data-[run-state=stale]:text-amber-800 sf:dark:text-red-200 sf:dark:data-[run-state=stale]:bg-amber-500/5 sf:dark:data-[run-state=stale]:text-amber-200">
        <TriangleAlertIcon className="sf:hidden sf:size-4 sf:shrink-0 sf:group-data-[run-state=stale]/error:block" />
        <Loader2Icon className="sf:hidden sf:size-4 sf:shrink-0 sf:animate-spin sf:group-data-[run-state=in-progress]/error:block sf:motion-reduce:animate-none" />
        <ErrorPrimitive.Message className="aui-message-error-message sf:line-clamp-2 sf:min-w-0 sf:flex-1" />
        <ActionBarPrimitive.Resume asChild>
          <Button
            variant="outline"
            size="sm"
            className="sf:h-7 sf:gap-1.5 sf:border-amber-500/40 sf:bg-transparent sf:hover:bg-amber-500/15 sf:disabled:hidden sf:dark:border-amber-400/30"
          >
            <PlayIcon className="sf:size-3.5" />
            Resume
          </Button>
        </ActionBarPrimitive.Resume>
        {/* Seaforms: no Refresh: a reload runs the reply's form changes again. */}
      </ErrorPrimitive.Root>
    </MessagePrimitive.Error>
  );
};

const AssistantMessage: FC = () => {
  const {
    Indicator,
    ToolFallback: ToolFallbackComponent = ToolFallback,
    ToolGroup,
    ReasoningGroup,
    TaskGroup: TaskGroupComponent,
    ActionBar,
  } = useContext(ThreadComponentsContext);
  const groupBy = TaskGroupComponent ? taskAwareGroupBy : messageGroupBy;

  const ACTION_BAR_PT = "sf:pt-1.5";
  // Keep the action bar inside the contained root's paint box, then cancel its reserved space in flow.
  const ACTION_BAR_HEIGHT = `sf:min-h-7.5 ${ACTION_BAR_PT}`;

  return (
    <MessagePrimitive.Root
      data-slot="aui_assistant-message-root"
      data-role="assistant"
      className="sf:fade-in sf:slide-in-from-bottom-1 sf:animate-in sf:relative sf:-mb-7.5 sf:pb-7.5 sf:duration-150 sf:[contain-intrinsic-size:auto_200px] sf:[content-visibility:auto]"
    >
      <div
        data-slot="aui_assistant-message-content"
        className="sf:text-foreground sf:px-2 sf:leading-relaxed sf:wrap-break-word"
      >
        <MessagePrimitive.GroupedParts groupBy={groupBy}>
          {({ part, children }) => {
            switch (part.type) {
              case "group-chainOfThought":
                return <div data-slot="aui_chain-of-thought">{children}</div>;
              case "group-task":
                return TaskGroupComponent ? (
                  <TaskGroupComponent group={part} />
                ) : null;
              case "group-tool":
                if (ToolGroup) {
                  return <ToolGroup group={part}>{children}</ToolGroup>;
                }
                return (
                  <DefaultToolGroup group={part}>{children}</DefaultToolGroup>
                );
              case "group-reasoning": {
                if (ReasoningGroup) {
                  return (
                    <ReasoningGroup group={part}>{children}</ReasoningGroup>
                  );
                }
                const running = part.status.type === "running";
                return (
                  <ReasoningRoot streaming={running}>
                    <ReasoningTrigger
                      active={running}
                      duration={reasoningDuration(part.timing)}
                    />
                    <ReasoningContent aria-busy={running}>
                      <ReasoningText>{children}</ReasoningText>
                    </ReasoningContent>
                  </ReasoningRoot>
                );
              }
              case "text":
                return <MarkdownText />;
              case "reasoning":
                return <Reasoning {...part} />;
              case "tool-call":
                return part.toolUI ?? <ToolFallbackComponent {...part} />;
              case "data":
                return part.dataRendererUI;
              case "file":
                return (
                  <div data-slot="aui_assistant-message-file" className="sf:py-1">
                    <MessageFile {...part} />
                  </div>
                );
              case "image":
                return (
                  <div data-slot="aui_assistant-message-image" className="sf:py-1">
                    <MessageImage {...part} />
                  </div>
                );
              case "indicator":
                return Indicator ? (
                  <Indicator />
                ) : (
                  <span
                    data-slot="aui_assistant-message-indicator"
                    className="sf:animate-pulse sf:font-sans"
                    aria-label="Assistant is working"
                  >
                    {"●"}
                  </span>
                );
              default:
                return null;
            }
          }}
        </MessagePrimitive.GroupedParts>
        <MessageError />
      </div>

      <div
        data-slot="aui_assistant-message-footer"
        className={cn("sf:ms-2 sf:flex sf:items-center", ACTION_BAR_HEIGHT)}
      >
        {/* Seaforms: no branch picker (without edit or reload nothing makes a branch), and the action bar slot. */}
        {ActionBar ? <ActionBar /> : <AssistantActionBar />}
      </div>
    </MessagePrimitive.Root>
  );
};

const AssistantActionBar: FC = () => {
  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      autohide="not-last"
      className="aui-assistant-action-bar-root sf:text-muted-foreground sf:animate-in sf:fade-in sf:col-start-3 sf:row-start-2 sf:-ms-1 sf:flex sf:gap-1 sf:duration-200"
    >
      <ActionBarPrimitive.Copy asChild>
        <TooltipIconButton tooltip="Copy">
          <AuiIf condition={(s) => s.message.isCopied}>
            <CheckIcon className="sf:animate-in sf:zoom-in-50 sf:fade-in sf:duration-200 sf:ease-out" />
          </AuiIf>
          <AuiIf condition={(s) => !s.message.isCopied}>
            <CopyIcon className="sf:animate-in sf:zoom-in-75 sf:fade-in sf:duration-150" />
          </AuiIf>
        </TooltipIconButton>
      </ActionBarPrimitive.Copy>
      <AuiIf condition={(s) => s.thread.capabilities.feedback}>
        <ActionBarPrimitive.FeedbackPositive asChild>
          <TooltipIconButton
            tooltip="Helpful"
            className="sf:data-[submitted=true]:bg-accent sf:data-[submitted=true]:text-accent-foreground"
          >
            <ThumbsUpIcon />
          </TooltipIconButton>
        </ActionBarPrimitive.FeedbackPositive>
        <ActionBarPrimitive.FeedbackNegative asChild>
          <TooltipIconButton
            tooltip="Not helpful"
            className="sf:data-[submitted=true]:bg-accent sf:data-[submitted=true]:text-accent-foreground"
          >
            <ThumbsDownIcon />
          </TooltipIconButton>
        </ActionBarPrimitive.FeedbackNegative>
      </AuiIf>
      {/* Seaforms: no Refresh (a reload runs the reply's form changes again) and no More → Export. */}
    </ActionBarPrimitive.Root>
  );
};

const MessageFile: FileMessagePartComponent = (part) => {
  const image =
    typeof part.mimeType === "string" &&
    typeof part.data === "string" &&
    part.mimeType.toLowerCase().startsWith("image/")
      ? getFileHref(part.data, part.mimeType, part.sourceType)
      : null;
  if (!image) return <File {...part} />;
  return (
    <MessageImage
      type="image"
      image={image}
      status={part.status}
      {...(typeof part.filename === "string" && { filename: part.filename })}
    />
  );
};

const UserFilePart: FileMessagePartComponent = (part) => (
  <div data-slot="aui_user-message-file" className="sf:py-1">
    <MessageFile {...part} />
  </div>
);

const UserImagePart: ImageMessagePartComponent = (part) => (
  <div data-slot="aui_user-message-image" className="sf:py-1">
    <MessageImage {...part} />
  </div>
);

const UserMessage: FC = () => {
  return (
    <MessagePrimitive.Root
      data-slot="aui_user-message-root"
      className="sf:fade-in sf:slide-in-from-bottom-1 sf:animate-in sf:grid sf:auto-rows-auto sf:grid-cols-[minmax(72px,1fr)_auto] sf:content-start sf:gap-y-2 sf:px-2 sf:duration-150 sf:[contain-intrinsic-size:auto_200px] sf:[content-visibility:auto] sf:[&:where(>*)]:col-start-2"
      data-role="user"
    >
      <UserMessageAttachments />

      <div className="aui-user-message-content-wrapper sf:relative sf:col-start-2 sf:min-w-0">
        <div className="aui-user-message-content sf:peer sf:bg-muted sf:text-foreground sf:rounded-(--composer-radius) sf:px-4 sf:py-2 sf:wrap-break-word sf:empty:hidden">
          <MessagePrimitive.Parts
            components={{ File: UserFilePart, Image: UserImagePart }}
          />
        </div>
        {/* Seaforms: no Edit, and so no branch picker: the server keeps the chat and doesn't rewind. */}
      </div>
    </MessagePrimitive.Root>
  );
};

const UserActionBar: FC = () => {
  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      autohide="not-last"
      className="aui-user-action-bar-root sf:flex sf:flex-col sf:items-end"
    >
      <ActionBarPrimitive.Edit asChild>
        <TooltipIconButton tooltip="Edit" className="aui-user-action-edit">
          <PencilIcon />
        </TooltipIconButton>
      </ActionBarPrimitive.Edit>
    </ActionBarPrimitive.Root>
  );
};

const EditComposer: FC = () => {
  return (
    <MessagePrimitive.Root
      data-slot="aui_edit-composer-wrapper"
      className="sf:flex sf:flex-col sf:px-2 sf:[contain-intrinsic-size:auto_200px] sf:[content-visibility:auto]"
    >
      <ComposerPrimitive.Root className="aui-edit-composer-root sf:border-foreground/10 sf:focus-within:border-foreground/25 sf:ms-auto sf:flex sf:w-full sf:max-w-[85%] sf:cursor-text sf:flex-col sf:rounded-(--composer-radius) sf:border sf:bg-(--composer-bg) sf:transition-[border-color]">
        <ComposerPrimitive.Input
          className="aui-edit-composer-input sf:text-foreground sf:min-h-14 sf:w-full sf:resize-none sf:bg-transparent sf:px-4 sf:pt-3 sf:pb-1 sf:text-base sf:outline-none"
          autoFocus
        />
        <div className="aui-edit-composer-footer sf:mx-2.5 sf:mb-2.5 sf:flex sf:items-center sf:gap-1.5 sf:self-end">
          <ComposerPrimitive.Cancel asChild>
            <Button variant="ghost" size="sm" className="sf:h-8 sf:px-3">
              Cancel
            </Button>
          </ComposerPrimitive.Cancel>
          <ComposerPrimitive.Send asChild>
            <Button size="sm" className="sf:h-8 sf:px-3">
              Update
            </Button>
          </ComposerPrimitive.Send>
        </div>
      </ComposerPrimitive.Root>
    </MessagePrimitive.Root>
  );
};

const BranchPicker: FC<BranchPickerPrimitive.Root.Props> = ({
  className,
  ...rest
}) => {
  return (
    <BranchPickerPrimitive.Root
      hideWhenSingleBranch
      className={cn(
        "aui-branch-picker-root sf:text-muted-foreground sf:-ms-2 sf:me-2 sf:inline-flex sf:items-center sf:text-xs",
        className,
      )}
      {...rest}
    >
      <BranchPickerPrimitive.Previous asChild>
        <TooltipIconButton tooltip="Previous">
          <ChevronLeftIcon />
        </TooltipIconButton>
      </BranchPickerPrimitive.Previous>
      <span className="aui-branch-picker-state sf:font-medium">
        <BranchPickerPrimitive.Number /> / <BranchPickerPrimitive.Count />
      </span>
      <BranchPickerPrimitive.Next asChild>
        <TooltipIconButton tooltip="Next">
          <ChevronRightIcon />
        </TooltipIconButton>
      </BranchPickerPrimitive.Next>
    </BranchPickerPrimitive.Root>
  );
};

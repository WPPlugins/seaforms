/**
 * Ask AI: the chat in the editor's right column (Side.tsx), made of assistant-ui's Elements (src/ui/aui,
 * from its registry by scripts/aui-add.ts) inside `.sfb-ui`, where shadcn's tokens wear the builder's
 * skin (tailwind.css). Thread is the chat; ours are only its slots: each change as a row with Show,
 * the reply's action bar (Undo for the whole reply, Copy), the welcome and New chat. adapter.ts is
 * the bridge to our server and the editor.
 *
 * Loaded the first time it's opened. It lives as long as the form is open and draws itself into
 * whichever column shows it (Build's or Logic's) through a portal, so switching tabs or back to the
 * question never loses the conversation or a reply that's still coming.
 */
import { ActionBarPrimitive, AssistantRuntimeProvider, AuiConfig, Suggestions, useAui, useAuiState, useLocalRuntime, type ThreadMessageLike, type ToolCallMessagePartComponent } from "@assistant-ui/react";
import { nextPlan, type AiAllowance } from "@seaforms/core";
import { CheckIcon, CopyIcon, Redo2Icon, SquarePenIcon, Undo2Icon, XIcon } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { EmptyState, EmptyStateGreeting } from "#ui/aui/assistant-ui/elements/empty-state.tsx";
import { ErrorState } from "#ui/aui/assistant-ui/elements/error-state.tsx";
import { StoppedRun } from "#ui/aui/assistant-ui/elements/stopped-run.tsx";
import { ShimmerLabel } from "#ui/aui/assistant-ui/elements/surfaces.tsx";
import { Thread, type ThreadComponents } from "#ui/aui/assistant-ui/elements/thread.aui.tsx";
import { TooltipIconButton } from "#ui/aui/assistant-ui/elements/tooltip-icon-button.tsx";
import { TypingIndicator } from "#ui/aui/assistant-ui/elements/typing-indicator.tsx";
import { useCopyToClipboard } from "#ui/aui/hooks/use-copy-to-clipboard.ts";
import { cn } from "#ui/aui/lib/utils.ts";
import { Button } from "#ui/aui/ui/button.tsx";
import { ApiProblem, type SeaformsApi } from "../../api.ts";
import { locate } from "../../model.ts";
import { UpgradeLink, usePlan } from "../plan.tsx";
import type { Editor } from "../useEditor.ts";
import { chatModel, replyUndo, threadOf, type Change, type ToolShown } from "./adapter.ts";

interface Ctx { ed: Editor; changes: Map<string, Change>; onNew: () => void }
const ChatCtx = createContext<Ctx | null>(null);
const useChat = () => useContext(ChatCtx)!;

type Loaded = { chatId: string | undefined; messages: ThreadMessageLike[]; allowance: AiAllowance | null } | { error: string };

const SUGGESTIONS = ["Add a phone number question", "Make the wording friendlier", "Split it into two steps"];

/** The chat's own layer: shadcn's tokens and the reset (tailwind.css), filling the column. */
const Layer = ({ children }: { children: ReactNode }) => <div className="sfb-ui sfb-chat sf:flex sf:min-h-0 sf:flex-1 sf:flex-col">{children}</div>;

export default function Chat({ ed, api, target }: { ed: Editor; api: SeaformsApi; /** Where it's drawn: the open column's Ask AI body, or nowhere. */ target: HTMLElement | null }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [tries, setTries] = useState(0);
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    let live = true;
    api.latestChat(ed.formId).then(
      (r) => { if (live) setLoaded({ chatId: r.chat?.id, messages: r.chat ? threadOf(r.chat.messages) : [], allowance: r.allowance }); },
      (e: unknown) => { if (live) setLoaded({ error: e instanceof ApiProblem ? e.message : "Couldn't reach Seaforms. Check your connection and try again." }); },
    );
    return () => { live = false; };
  }, [api, ed.formId, tries]);
  // Until it's loaded the column says so (Side.tsx).
  if (!loaded) return null;
  if ("error" in loaded) {
    return target ? createPortal(
      <Layer><div className="sf:p-4"><ErrorState title="Ask AI didn't open" detail={loaded.error} retrying={false} onRetry={() => { setLoaded(null); setTries((n) => n + 1); }} /></div></Layer>,
      target,
    ) : null;
  }
  // A new chat starts from nothing; the one before stays on the server.
  const start = fresh ? { chatId: undefined, messages: [] } : loaded;
  return <Conversation key={fresh} ed={ed} api={api} target={target} chatId={start.chatId} initial={start.messages} allowance={loaded.allowance} onNew={() => setFresh((n) => n + 1)} />;
}

const config = AuiConfig({ suggestions: Suggestions(SUGGESTIONS) });

function Conversation({ ed, api, target, chatId, initial, allowance: first, onNew }: { ed: Editor; api: SeaformsApi; target: HTMLElement | null; chatId: string | undefined; initial: ThreadMessageLike[]; allowance: AiAllowance | null; onNew: () => void }) {
  const edRef = useRef(ed);
  edRef.current = ed;
  const [allowance, setAllowance] = useState(first);
  const changes = useRef(new Map<string, Change>()).current;
  const id = useRef(chatId);
  const model = useMemo(() => chatModel({
    chat: (body, signal) => api.chat(body, signal), formId: ed.formId, editor: () => edRef.current, chatId: id, onAllowance: setAllowance, changes,
  }), [api, ed.formId, changes]);
  const runtime = useLocalRuntime(model, { initialMessages: initial });
  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      <ChatCtx.Provider value={{ ed, changes, onNew }}>
        {target && createPortal(
          <Layer>
            {allowance?.available === false ? (
              <EmptyState className="sf:m-auto sf:p-4"><EmptyStateGreeting className="sf:text-sm">Ask AI isn't switched on here yet.</EmptyStateGreeting></EmptyState>
            ) : (
              <>
                <div className="sf:min-h-0 sf:flex-1"><Thread autoFocus={false} components={COMPONENTS} /></div>
                {allowance && <Allowance a={allowance} />}
              </>
            )}
          </Layer>,
          target,
        )}
      </ChatCtx.Provider>
    </AssistantRuntimeProvider>
  );
}

// ── Thread's slots ───────────────────────────────────────────────────────────────

function Welcome() {
  return (
    <EmptyState className="sf:mx-auto sf:mb-4 sf:gap-2 sf:px-2 sf:text-center">
      <EmptyStateGreeting className="sf:text-base sf:font-semibold">Change this form by asking</EmptyStateGreeting>
      <p className="sf:text-muted-foreground">Say what you'd like and it's done in the form as you watch. Undo takes back a whole reply.</p>
    </EmptyState>
  );
}

/** A change it made, as the Tool call element draws a call (its label shimmering while it runs, a tick or a cross), with Show. */
const ChangeRow: ToolCallMessagePartComponent = ({ result }) => {
  const { ed } = useChat();
  const r = result as ToolShown | undefined;
  const there = !!r?.ref && !!locate(ed.doc.def, r.ref);
  return (
    <div data-slot="tool-call" data-state={!r ? "running" : r.ok ? "done" : "error"} className="sf:flex sf:w-full sf:min-w-0 sf:items-center sf:gap-2 sf:py-1 sf:text-muted-foreground">
      <ShimmerLabel active={!r} className="sf:min-w-0 sf:flex-1 sf:truncate">{r?.said ?? "Working on it…"}</ShimmerLabel>
      {there && <Button variant="ghost" size="xs" onClick={() => ed.select({ kind: "block", id: r.ref! })}>Show</Button>}
      <span className="sf:flex sf:w-4 sf:shrink-0 sf:items-center sf:justify-end">
        {!r ? null : r.ok
          ? <CheckIcon className="sf:fade-in sf:zoom-in-90 sf:animate-in sf:size-3.5 sf:text-emerald-500 sf:duration-200" />
          : <XIcon role="img" aria-label="Didn't fit" className="sf:fade-in sf:zoom-in-90 sf:animate-in sf:size-3.5 sf:text-red-500 sf:duration-200" />}
      </span>
    </div>
  );
};

/** A reply's changes, one under another (Thread's own folds them into a closed "N tool calls" row). */
const Changes: ThreadComponents["ToolGroup"] = ({ children }) => <div data-slot="tool-group" className="sf:my-1 sf:flex sf:flex-col">{children}</div>;

/** While the reply is coming and no words are, the Typing indicator (a status). */
const Indicator = () => <TypingIndicator variant="bare" className="sf:py-2" />;

/**
 * Under each reply: Undo for the whole reply (one step) while the form is just as it left it, then
 * Redo; and Copy for its words. On the last reply always, on earlier ones while hovered or focused.
 * Thread keeps its room whether it shows or not, so neither the reply ending nor a hover moves anything.
 * assistant-ui's autohide isn't used: it takes the bar out of the page and listens only to the
 * mouse, so the keyboard could never reach an earlier reply's. After a stop, Stopped run's Continue.
 */
function ReplyActions() {
  const aui = useAui();
  const last = useAuiState((s) => s.message.isLast);
  const hovering = useAuiState((s) => s.message.isHovering);
  const hasText = useAuiState((s) => s.message.content.some((p) => p.type === "text" && p.text.trim() !== ""));
  const stopped = useAuiState((s) => s.message.status?.type === "incomplete" && s.message.status.reason === "cancelled");
  return (
    <>
      <ActionBarPrimitive.Root hideWhenRunning data-slot="reply-actions" className={cn("sf:-ms-1 sf:flex sf:items-center sf:gap-1 sf:text-muted-foreground sf:transition-opacity", !last && !hovering && "sf:pointer-fine:not-focus-within:opacity-0")}>
        <ReplyUndo />
        {hasText && <CopyReply />}
      </ActionBarPrimitive.Root>
      {/* Continue asks for the rest as a new message: assistant-ui's reload would run the reply's changes again. */}
      {stopped && last && <StoppedRun words={[]} reason="Stopped" onContinue={() => aui.thread().append("go on")} className="sf:ms-auto sf:w-auto" />}
    </>
  );
}

function ReplyUndo() {
  const { ed, changes } = useChat();
  const content = useAuiState((s) => s.message.content);
  const u = replyUndo(changes, content.flatMap((p) => (p.type === "tool-call" ? [p.toolCallId] : [])), ed.doc);
  if (!u) return null;
  if (u.can === "undo") return <TooltipIconButton tooltip="Undo this reply’s changes" onClick={ed.undo}><Undo2Icon /></TooltipIconButton>;
  if (u.can === "redo") return <TooltipIconButton tooltip="Redo this reply’s changes" onClick={ed.redo}><Redo2Icon /></TooltipIconButton>;
  return <span className="sf:px-1 sf:text-xs sf:text-muted-foreground">Your edits split this into {u.steps} undo steps</span>;
}

/** The reply's words (not its change rows), through the kit's copy hook (it falls back where a framed panel has no clipboard API). */
function CopyReply() {
  const aui = useAui();
  const { isCopied, copyToClipboard } = useCopyToClipboard({ copiedDuration: 2000 });
  return (
    <TooltipIconButton tooltip={isCopied ? "Copied" : "Copy"} onClick={() => copyToClipboard(aui.message().getCopyText())}>
      {isCopied ? <CheckIcon className="sf:animate-in sf:zoom-in-50 sf:fade-in sf:duration-200 sf:ease-out" /> : <CopyIcon className="sf:animate-in sf:zoom-in-75 sf:fade-in sf:duration-150" />}
    </TooltipIconButton>
  );
}

/** Beside the composer: a new chat (the one before stays on the server). */
function NewChat() {
  const { onNew } = useChat();
  const empty = useAuiState((s) => s.thread.isEmpty);
  const running = useAuiState((s) => s.thread.isRunning);
  return (
    <TooltipIconButton tooltip="New chat" side="bottom" className="sf:size-7 sf:rounded-full sf:text-muted-foreground" disabled={empty || running} onClick={onNew}>
      <SquarePenIcon className="sf:size-4" />
    </TooltipIconButton>
  );
}

const COMPONENTS: ThreadComponents = { Welcome, ToolFallback: ChangeRow, ToolGroup: Changes, Indicator, ActionBar: ReplyActions, ComposerExtra: NewChat };

/**
 * How many AI messages are left: one quiet line under the composer, there from the chat's first
 * paint so it moves nothing. Upgrade only once none are left and the host knows the way to Billing.
 */
function Allowance({ a }: { a: AiAllowance }) {
  const { id } = usePlan();
  const left = Math.max(0, a.limit - a.used);
  // The plan with more: the next one up (none above the top plan).
  const more = id ? nextPlan(id) : null;
  return (
    <p data-slot="allowance" className="sf:flex-none sf:flex sf:items-center sf:gap-2 sf:px-4 sf:pb-3 sf:text-xs sf:text-muted-foreground">
      {left === 1 ? "1 AI message left" : `${left} AI messages left`}{a.per === "month" ? " this month" : ""}
      {more && left === 0 && <UpgradeLink to={more} className="sf:font-medium sf:text-primary sf:hover:underline" />}
    </p>
  );
}

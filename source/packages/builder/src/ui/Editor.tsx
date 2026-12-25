/**
 * The editor: the form's name and the way back, the tabs, where the form stands ("2 changes not on
 * the page"), undo and redo, Ask AI, and Update page. Build shows the outline, the preview and the
 * right column: the inspector, or Ask AI (Side.tsx).
 */
import { SiteNoticeCard } from "./SiteNoticeCard.tsx";
import { deriveFeatures } from "@seaforms/core";
import { lazy, Suspense, useEffect, useState } from "react";
import type { SeaformsApi } from "../api.ts";
import { addNewsletterOptIn, deleteBlock } from "../model.ts";
import { RemovedAnswers } from "./ConditionEditor.tsx";
import { useBuilderRoot } from "./aui/portal.tsx";
import { Button, BackIcon, IconButton, RedoIcon, UndoIcon } from "./controls.tsx";
import type { BuilderHost, Look } from "./host.ts";
import { Live } from "./Live.tsx";
import { Logic } from "./Logic.tsx";
import { Outline } from "./Outline.tsx";
import { PlanProvider, usePlan } from "./plan.tsx";
import { Preview, stepOf } from "./Preview.tsx";
import { deletedWith, words } from "./words.ts";
import { Settings } from "./Settings.tsx";
import { AskButton, SideColumn, type Side } from "./Side.tsx";
import { Submissions } from "./Submissions.tsx";
import type { Editor as Ed } from "./useEditor.ts";
import { ConflictBanner, type SaveState } from "./autosave.tsx";

export type EditorTab = "build" | "logic" | "settings" | "integrations" | "submissions";
type Tab = EditorTab;
const TABS: { id: Tab; label: string }[] = [{ id: "build", label: "Build" }, { id: "logic", label: "Logic" }, { id: "settings", label: "Settings" }, { id: "integrations", label: "Integrations" }, { id: "submissions", label: "Submissions" }];

// Ask AI, with assistant-ui, loads the first time it's opened.
const Chat = lazy(() => import("./chat/Chat.tsx"));

export const title = (name: string) => name.split("-").join(" ").replace(/^./, (c) => c.toUpperCase());

function saveWords(s: SaveState<unknown>): string | null {
  switch (s.kind) {
    case "saving": return "Saving…";
    case "pending": return "Saving…";
    case "invalid": return `Not saved yet: ${s.message}`;
    case "offline": return "Offline: saving when you're back";
    case "conflict": return "Someone else changed this form";
    case "error": return `Not saved: ${s.message}`;
    default: return null;
  }
}

export function EditorView(props: EditorViewProps) {
  const payments = usePaymentsOffered(props.api, props.siteId);
  return <PlanProvider payments={payments} {...(props.plan ? { plan: props.plan } : {})} {...(props.billing ? { billing: props.billing } : {})} {...(props.openLink ? { open: props.openLink } : {})}><EditorBody {...props} /></PlanProvider>;
}

/** Whether this server takes payments in forms yet (it can connect owners' own Stripe accounts); no until it says. */
export function usePaymentsOffered(api: SeaformsApi, siteId: string | null | undefined): boolean {
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    if (!siteId) return;
    let live = true;
    // Not offered when the list can't be read (a sign-in without connections, a stand-in API).
    Promise.resolve().then(() => api.connections(siteId)).then((r) => { if (live) setOffered(!!r.stripe); }, () => undefined);
    return () => { live = false; };
  }, [api, siteId]);
  return offered;
}

type EditorViewProps = Parameters<typeof EditorBody>[0];

function EditorBody({ ed, api, look, plan, connections, pickSheet, siteId, tab: wanted, tabs, onTab, onSubmissions, onSignedOut, onBack, back = "all forms", ask = false, onAsk }: {
  ed: Ed; api: SeaformsApi; look: Look | null; plan?: string; connections?: string; pickSheet?: BuilderHost["pickSheet"]; /** The app's Billing page, for upgrading. */ billing?: string;
  /** Opens a page the host's way (a panel inside a site builder); without it, links open a new tab. */ openLink?: (url: string) => void; siteId: string; tab?: Tab;
  /** The tabs shown, in their usual order (all unless a host asks for fewer). */ tabs?: Tab[];
  onTab?: (tab: Tab) => void; onSubmissions?: () => void; onSignedOut: () => void; onBack: () => void;
  /** Where the way back goes, in words ("all forms" unless a host says). */ back?: string;
  /** Opens with Ask AI showing (a draft just made, whose chat carries on). */ ask?: boolean;
  /** Told when Ask AI is shown or put away, so a host can keep it in its address. */ onAsk?: (open: boolean) => void;
}) {
  const shown = tabs ? TABS.filter((t) => tabs.includes(t.id)) : TABS;
  // A tab the host left out opens on Build.
  const asked = wanted && shown.some((t) => t.id === wanted) ? wanted : undefined;
  const [tab, setTab] = useState<Tab>(asked ?? "build");
  // A host that keeps the tab in its address (the app) can move it, e.g. on Back.
  useEffect(() => { if (asked) setTab(asked); }, [asked]);
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [preview, setPreview] = useState(false);
  const [faint, setFaint] = useState(false);
  // The right column, and the chat once it's been opened (it stays, so its conversation does).
  const [side, setSideState] = useState<Side>(ask ? "ask" : "question");
  const [chatOn, setChatOn] = useState(ask);
  const [mount, setMount] = useState<HTMLElement | null>(null);
  const [logicOpen, setLogicOpen] = useState(0);
  const setSide = (s: Side) => { setSideState(s); if (s === "ask") setChatOn(true); onAsk?.(s === "ask"); };
  /** The header's button and ⌘K: Ask AI in the column, on Build unless Logic's showing. */
  const toggleAsk = () => {
    const showing = side === "ask" && (tab === "build" || tab === "logic");
    if (showing) return setSide("question");
    if (tab !== "build" && tab !== "logic") { setTab("build"); onTab?.("build"); }
    if (tab === "logic") setLogicOpen((n) => n + 1);
    setSide("ask");
  };
  const { def } = ed.doc;
  const step = stepOf(def, ed.selection);
  // Update page refused for the plan: the upgrade window, listing what this form uses that the plan doesn't have.
  const planNow = usePlan();
  useEffect(() => {
    if (!ed.planRefused || !planNow.id) return;
    const over = deriveFeatures(def).filter((f) => !planNow.has(f));
    planNow.ask(over.length ? over : ["calculations"]);
  }, [ed.planRefused]);  // eslint-disable-line react-hooks/exhaustive-deps

  // From the keyboard, except while typing (a text box has its own): undo and redo, and Delete or
  // Backspace deletes the selected question on Build, as its bin does (Undo brings it back). Not
  // where the host rules shortcuts out (Webflow): there the buttons do it. Heard on the builder's own
  // root, so only what's typed in the builder counts.
  const keys = useBuilderRoot();
  useEffect(() => {
    if (!ed.keyboardShortcuts || !keys) return;
    const key = (e: KeyboardEvent) => {
      // ⌘K/Ctrl+K opens and closes Ask AI from anywhere, text boxes included: none of the builder's
      // fields gives ⌘K a meaning of its own (no rich text, no link shortcut), so nothing is taken away.
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); toggleAsk(); return; }
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) ed.redo(); else ed.undo();
        return;
      }
      const sel = ed.selection;
      if ((e.key === "Delete" || e.key === "Backspace") && !e.metaKey && !e.ctrlKey && !e.altKey && tab === "build" && sel?.kind === "block") {
        e.preventDefault();
        ed.apply((d) => {
          const r = deleteBlock(d, sel.id);
          const said = deletedWith(r);
          if (said) ed.say(said);
          return { doc: r.doc, select: null };
        });
      }
    };
    keys.addEventListener("keydown", key);
    return () => keys.removeEventListener("keydown", key);
  }, [ed, tab, side, keys]);  // eslint-disable-line react-hooks/exhaustive-deps

  const errors = ed.problems.filter((p) => p.severity === "error").length;
  const saving = saveWords(ed.save);
  const w = words(ed.where);
  const status = ed.publishing ? { tone: "busy", text: w.updating }
    : ed.save.kind === "invalid" || ed.save.kind === "error" || ed.save.kind === "conflict" ? { tone: "error", text: saving! }
    : errors ? { tone: "error", text: `${errors} ${errors === 1 ? "problem" : "problems"} to fix` }
    : !ed.onPage ? { tone: "pending", text: w.notHere }
    : ed.changes ? { tone: "pending", text: w.changes(ed.changes) }
    : ed.stale ? { tone: "pending", text: w.improved, title: w.improvedTitle }
    : { tone: "ok", text: saving ?? w.on };
  const statusTitle = "title" in status ? status.title : undefined;

  return (
    <RemovedAnswers.Provider value={ed.answerLabel}>
      <header className="sfb-head">
        <button type="button" className="sfb-back" onClick={onBack} data-tip={back.replace(/^./, (c) => c.toUpperCase())} aria-label={`Back to ${back} (editing ${ed.name})`}><BackIcon /><span>{title(ed.name)}</span></button>
        <div className="sfb-tabs" role="tablist" aria-label="Editor">
          {shown.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => { if (t.id === "submissions" && onSubmissions) return onSubmissions(); setTab(t.id); onTab?.(t.id); }}>{t.label}</button>)}
        </div>
        <span className="sf:flex-1" />
        <span className="sfb-status" data-tone={status.tone} aria-live="polite" data-tip={statusTitle ? `${status.text}. ${statusTitle}` : status.text}><span className="sfb-status-text">{status.text}</span></span>
        <AskButton open={side === "ask" && (tab === "build" || tab === "logic")} shortcut={ed.keyboardShortcuts} onClick={toggleAsk} />
        <IconButton label={ed.undoesToPublished ? `Undo ${ed.changes === 1 ? "the change" : `all ${ed.changes} changes`}: back to ${ed.where === "live" ? "what's published" : `what's on the ${ed.where}`}` : "Undo"} disabled={!ed.canUndo} onClick={ed.undo}><UndoIcon /></IconButton>
        <IconButton label="Redo" disabled={!ed.canRedo} onClick={ed.redo}><RedoIcon /></IconButton>
        <Button kind="primary" busy={ed.publishing} disabled={errors > 0 || ed.save.kind === "invalid" || ed.save.kind === "conflict" || (!!ed.onPage && ed.changes === 0 && ed.save.kind === "saved" && !ed.stale)}
          data-tip={errors ? "Fix the problems marked in red first" : undefined} onClick={() => void ed.updatePage()}>
          {ed.onPage ? w.update : w.add}
        </Button>
      </header>
      {ed.save.kind === "conflict" && <ConflictBanner onResolve={ed.resolveConflict}>{ed.save.by ?? "Someone"} saved this form while you were editing it.</ConflictBanner>}
      <div className="sfb-body" data-tab={tab === "build" ? undefined : tab} data-preview={preview ? "on" : undefined}>
        {tab === "build" && (
          <>
            <Outline ed={ed} />
            <section className="sfb-stage" aria-label="Preview">
              <div className="sfb-stage-head">
                <div className="sfb-stepper">
                  {def.steps.map((s, i) => (
                    <button key={s.id} type="button" aria-pressed={i === step && ed.selection?.kind !== "ending"} onClick={() => ed.select({ kind: "step", id: s.id })}>{i + 1}. {s.title || "Step"}</button>
                  ))}
                </div>
                <div className="sfb-seg" role="radiogroup" aria-label="Preview width" style={{ flex: "none" }}>
                  <button type="button" role="radio" aria-checked={device === "desktop"} onClick={() => setDevice("desktop")}>Desktop</button>
                  <button type="button" role="radio" aria-checked={device === "phone"} onClick={() => setDevice("phone")}>Phone</button>
                </div>
              </div>
              <Preview def={ed.priced} look={look} selection={ed.selection} onSelect={ed.select} device={device} step={step} onFaint={setFaint} />
              {look && faint && (
                <p className="sfb-outlined-note">{look.picture
                  ? "Your page puts a picture behind this form, which the preview can't show, so the answer boxes are outlined here."
                  : "The answer boxes barely show against this background, so they're outlined here. Their colour comes from your site's field class."}</p>
              )}
            </section>
            <SideColumn ed={ed} side={side} onSide={setSide} mount={setMount} />
            <button type="button" className="sfb-button sfb-quiet sfb-preview-toggle" onClick={() => setPreview(!preview)}>{preview ? "Back to editing" : "Preview"}</button>
          </>
        )}
        {tab === "logic" && <Logic ed={ed} side={<SideColumn ed={ed} side={side} onSide={setSide} mount={setMount} />} opened={logicOpen} />}
        {tab === "settings" && <Settings ed={ed} api={api} />}
        {tab === "integrations" && <Live api={api} formId={ed.formId} siteId={siteId} def={ed.priced} frozen={ed.frozen} saveForm={ed.saveNow} onAddOptIn={async () => {
          let key = "";
          ed.apply((d) => { const r = addNewsletterOptIn(d, ed.frozen); key = r.ref; return r.doc; });
          await ed.saveNow();   // the server checks a live setting against the saved form
          return key;
        }} formName={ed.name} {...(pickSheet ? { pickSheet } : {})} {...(connections ? { connections } : {})} {...(plan ? { plan } : {})} onSignedOut={onSignedOut} />}
        {tab === "submissions" && <Submissions api={api} formId={ed.formId} def={def} />}
      </div>
      {chatOn && <Suspense fallback={null}><Chat ed={ed} api={api} target={mount} /></Suspense>}
      {ed.message && <div className="sfb-toast" role="status">{ed.message}</div>}
      {ed.notice && <SiteNoticeCard notice={ed.notice} logo={ed.platform} onChange={ed.showNotice} onClose={() => ed.showNotice(null)} />}
    </RemovedAnswers.Provider>
  );
}

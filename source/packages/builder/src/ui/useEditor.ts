/**
 * One form being edited: the document with undo and redo, saving as you go (a draft on our
 * server, never the live form), and "Update page": publish a revision, then put it on the page.
 *
 * Saving waits until the form's shape is right (a question with no label can't be saved yet) and
 * says so. Someone else saving meanwhile is caught by the draft's ETag and offered, never lost.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { currencyFor, currencyOf, withSiteCurrency, type FormDefinition } from "@seaforms/core";
import { ApiProblem, SignedOut, type SeaformsApi, type Draft, type FormSummary } from "../api.ts";
import { Arriving } from "../arriving.ts";
import { changesBetween } from "../changes.ts";
import * as History from "../history.ts";
import { EditError, fromDraft, frozenBy, locate, toDraft, type Doc, type Frozen } from "../model.ts";
import { measure, shrink, type Pictures } from "../pictures.ts";
import { problems, publishable, saveable, type Problem } from "../problems.ts";
import { remember, type Answers } from "../references.ts";
import { useAutosave, type SaveState } from "./autosave.tsx";
import type { EditorHost, SiteNotice } from "./host.ts";
import type { Where } from "./words.ts";
import { plain } from "./words.ts";

export type Selection = { kind: "block"; id: string } | { kind: "step"; id: string } | { kind: "ending"; id: string } | null;

/** What's saved as the draft. */
export type DraftBody = ReturnType<typeof toDraft>;

export interface Editor {
  formId: string;
  name: string;
  /** Its file name in a site's code. */
  slug: string;
  /** Changes its name, its file name or both, on the server at once. */
  rename: (input: { name?: string; slug?: string }) => Promise<void>;
  /** The site is built with code, so the file name matters. */
  code: boolean;
  /** The keyboard undoes, redoes, deletes and zooms the map as well as the buttons (not where the host rules it out). */
  keyboardShortcuts: boolean;
  doc: Doc;
  /** The form as it would publish: with the site's currency when it shows or charges money and has none of its own (schema §5.2). Previews and checks use this. */
  priced: FormDefinition;
  /** The site's currency, and the one the form is priced in (its own, else the site's). */
  siteCurrency: string;
  /** Where the site is, once it's known: what its new forms start with. */
  siteLocale: string | null;
  siteTimezone: string | null;
  currency: string;
  frozen: Frozen;
  problems: Problem[];
  selection: Selection;
  /** Changes when a different thing is picked (not when the picked question is renamed). */
  focus: number;
  select(s: Selection): void;
  /**
   * Runs an edit; a refused one (an EditError) is said, not thrown. `merge` joins it to the step
   * before: a key for typing (while it keeps up), or a group (one Ask AI reply's edits, all undone
   * together). True when the change started a new undo step (false when it joined the last, or
   * changed nothing).
   */
  apply(edit: (doc: Doc) => Doc | { doc: Doc; ref?: string; select?: Selection }, merge?: History.Merge): boolean;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  /** Undo would go back to what's published (nothing left from this visit to step back through). */
  undoesToPublished: boolean;
  canRedo: boolean;
  save: SaveState<DraftBody>;
  /** The revision on the page, if any, and how many things differ from it. */
  onPage: FormDefinition | null;
  changes: number;
  publishing: boolean;
  /** Goes up each time Update page is refused for the plan: the editor opens the upgrade window. */
  planRefused: number;
  /** The page's copy was drawn by an older version of Seaforms (Update page redraws it). */
  stale: boolean;
  /** Where forms go, for the builder's wording. */
  where: Where;
  /** The site builder the form is for, whose mark its notices carry (none on a site built with code). */
  platform: EditorHost["platform"];
  updatePage(): Promise<void>;
  /** Saves the draft now, if anything's waiting; false when it can't be saved as it is. */
  saveNow(): Promise<boolean>;
  resolveConflict(keep: "mine" | "theirs"): void;
  message: string | null;
  say(m: string): void;
  /** What the site itself still needs now the form is on it (Webflow: its script). */
  notice: SiteNotice | null;
  showNotice(n: SiteNotice | null): void;
  /**
   * What a choice's answer that's no longer there was called, so a rule still using it names it as
   * the owner knew it: its label when it was taken out, or in the draft as opened or what's
   * published. Undefined when none of them has it.
   */
  answerLabel(key: string, value: string): string | undefined;
  /** Where pictures for answers and picture blocks come from. */
  pictures: Pictures;
  /** Those on their way, each followed to what it's for. */
  arriving: Arriving;
}

export interface EditorOptions {
  api: SeaformsApi;
  /** The form being edited. */
  form: Pick<FormSummary, "id" | "name" | "slug"> & { siteId?: string };
  /** Its draft as opened. */
  draft: Draft;
  /** Its latest published revision, if it has one: what can't change any more, and the answers it had. */
  published: FormDefinition | null;
  /** The revision on the page, if the form is there; it can change while the editor is open. */
  placed: FormDefinition | null;
  /** The page's copy was drawn by an older version of Seaforms. */
  placedStale?: boolean;
  host: EditorHost;
  onSignedOut: () => void;
  /** The form just went on the page (Add or Update page): the builder checks the site's addresses again. */
  onPlaced?: () => void;
}

export function useEditor({ api, form, draft: first, published: latest, placed, placedStale = false, host, onSignedOut, onPlaced }: EditorOptions): Editor {
  const { id: formId, siteId } = form;
  const [name, setName] = useState(form.name);
  const [slug, setSlug] = useState(form.slug);
  const rename = useCallback(async (input: { name?: string; slug?: string }) => {
    const form = await api.updateForm(formId, input);
    setName(form.name);
    setSlug(form.slug);
    host.renamed?.();
  }, [api, formId, host]);
  const [doc, setDoc] = useState<Doc>(() => fromDraft(first.definition));
  // The site's currency, which publishing writes into a form that shows or charges money and has none
  // of its own (schema §5.2), and the form's name, which it writes into every revision (§1.7), so a
  // rename counts as a change to put on the page.
  const siteCurrency = first.siteCurrency ?? currencyFor(first.definition.locale);
  const asPublished = useCallback((d: FormDefinition) => ({ ...withSiteCurrency(d, siteCurrency), name }), [siteCurrency, name]);
  /** How many things differ from what's on the page, with the currency and name as publishing would write them. */
  const differ = useCallback((d: FormDefinition) => (onPageRef.current ? changesBetween(onPageRef.current, asPublished(d)) : 0), [asPublished]);
  /** The same, leaving the name aside: what undo can take back (a rename isn't an edit to the form). */
  const edited = useCallback((d: FormDefinition) => (onPageRef.current ? changesBetween(onPageRef.current, { ...asPublished(d), name: onPageRef.current.name }) : 0), [asPublished]);
  // Undo and redo: snapshots of the document (each edit makes a new one, so they're cheap). Its
  // present is the document as it is now, ahead of React's state, so edits in a row build on each other.
  const hist = useRef<History.History<Doc>>(History.begin(doc));
  const [selection, setSelection] = useState<Selection>(() => {
    const b = first.definition.steps[0]?.blocks[0];
    return b ? { kind: "block", id: b.kind === "field" ? b.key : b.id } : null;
  });
  /**
   * Which thing the inspector shows, as a number that changes only when a different thing is picked.
   * A question renamed by its label (its key follows) is still the same question: the inspector
   * stays put and the text box keeps its focus.
   */
  const [focus, setFocus] = useState(0);
  const select = useCallback((s: Selection) => { setSelection(s); setFocus((n) => n + 1); }, []);
  const [frozen, setFrozen] = useState<Frozen>(() => frozenBy(latest));
  const [onPage, setOnPage] = useState<FormDefinition | null>(placed);
  const onPageRef = useRef(onPage);
  onPageRef.current = onPage;
  /** The page's copy was drawn by an older version of Seaforms. */
  const [stale, setStale] = useState(placedStale && !!placed);
  // The page can change under the editor (another page opened, the form deleted from the canvas).
  // Follow whether the form is there; a copy that is keeps the revision we know, so our own update
  // never shows as a change.
  useEffect(() => {
    setOnPage((now) => (placed ? now ?? placed : null));
    if (!placed) setStale(false);
  }, [placed]);
  const [publishing, setPublishing] = useState(false);
  const [planRefused, setPlanRefused] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  const say = useCallback((m: string) => { setMessage(m); }, []);
  // What the site itself still needs once the form is on it. Never in the way of the form being placed.
  const [notice, setNotice] = useState<SiteNotice | null>(null);
  const showNotice = useCallback((n: SiteNotice | null) => {
    if (n?.tone === "ok") { setNotice(null); setMessage(n.text); } else setNotice(n);
  }, []);
  // A form already on the page: if the site still lacks what it needs, say so, since Update page has
  // nothing to do until the form changes. Once when it's opened.
  useEffect(() => {
    if (!placed || !host.siteNeeds || !siteId) return;
    let live = true;
    host.siteNeeds({ api, siteId }).then((n) => { if (live && n) setNotice(n); }, () => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const placedNow = useRef(onPlaced);
  placedNow.current = onPlaced;
  const afterPlace = useCallback(async () => {
    placedNow.current?.();
    if (!host.afterPlace || !siteId) return;
    showNotice(await host.afterPlace({ api, siteId }).catch(() => ({ tone: "needs" as const, text: "Your form is on the page, but Seaforms couldn't finish setting up your site. Press Update page to try again." })));
  }, [api, host, siteId, showNotice]);
  // Up for as long as it takes to read: a few words for three seconds, two sentences for about eight.
  useEffect(() => { if (!message) return; const t = setTimeout(() => setMessage(null), Math.max(3200, message.length * 60)); return () => clearTimeout(t); }, [message]);

  // Every answer's label as the owner last saw it, so one taken out is still named by it: from
  // what's published, then the draft as opened, then each version of the form just before it changed.
  const answers = useRef<Answers | null>(null);
  answers.current ??= remember(remember(new Map(), latest), first.definition);
  const [arriving] = useState(() => new Arriving());
  /** What's there now changes: the editor shows it, and saving follows. */
  const show = useCallback((h: History.History<Doc>) => {
    remember(answers.current!, hist.current.present.def);
    arriving.follow(hist.current.present.def, h.present.def);
    hist.current = h;
    setDoc(h.present);
  }, [arriving]);

  // The draft, saved as it changes; someone else's saved meanwhile is offered (the conflict banner).
  const autosave = useAutosave({
    first, current: () => hist.current.present, body: toDraft, onSignedOut,
    problem: (d: Doc) => {
      if (saveable(d)) return null;
      const wrong = problems(d).find((p) => p.severity === "error");
      return wrong?.message ? plain(wrong.message) : "Fix the highlighted problem to save.";
    },
    send: (body: DraftBody, etag: string) => api.saveDraft(formId, body, etag),
    adopt: (theirs: DraftBody) => { const d = fromDraft(theirs.definition); show(History.replaced(hist.current, d)); return d; },
  });
  const { changed, flush, resolve: resolveConflict, etag: draftTag } = autosave;
  // Save a moment after each change (to the document, never on the save status's own updates).
  useEffect(() => { changed(); }, [doc, changed]);

  const apply = useCallback((edit: (d: Doc) => Doc | { doc: Doc; ref?: string; select?: Selection }, merge?: History.Merge): boolean => {
    let out: ReturnType<typeof edit>;
    const prev = hist.current.present;
    try {
      out = edit(prev);
    } catch (e) {
      if (e instanceof EditError) { say(e.message); return false; }
      throw e;
    }
    const next = "def" in out ? out : out.doc;
    if (next === prev) return false;
    const h = History.record(hist.current, next, merge, Date.now());
    const started = h.past !== hist.current.past;
    show(h);
    if (!("def" in out)) {
      if (out.select !== undefined) select(out.select);
      else if (out.ref) {
        // The selected question renamed (its old key is gone): same question, new name. Otherwise it's a new one.
        const renamed = selection?.kind === "block" && selection.id !== out.ref && !locate(next.def, selection.id) && !!locate(prev.def, selection.id);
        if (renamed) setSelection({ kind: "block", id: out.ref }); else if (selection?.kind !== "block" || selection.id !== out.ref) select({ kind: "block", id: out.ref });
      }
    }
    return started;
  }, [say, select, selection, show]);

  // What's published, as a document to edit: undo's last step once this visit's history runs out.
  // The draft keeps its own revision and hash (they say what it was drafted from).
  const published = useCallback((): Doc | null => {
    if (!onPage || edited(hist.current.present.def) === 0) return null;
    // Publishing wrote the site's currency and the form's name into it: as a draft again, that's no
    // currency of its own, and the name stays the form's.
    const { revision: _r, hash: _h, name: _n, currency, ...rest } = structuredClone(onPage);
    const { revision, hash } = hist.current.present.def;
    return fromDraft({ ...rest, ...(currency && currency !== siteCurrency ? { currency } : {}), revision, ...(hash ? { hash } : {}) });
  }, [onPage, edited, siteCurrency]);
  // Nothing left to undo from this visit (a reload starts fresh), but changes since the last
  // publish: undo goes back to what's published, one step, and redo brings the changes back.
  const undo = useCallback(() => { const h = History.undo(hist.current, published); if (h) show(h); }, [published, show]);
  const redo = useCallback(() => { const h = History.redo(hist.current); if (h) show(h); }, [show]);

  const answerLabel = useCallback((key: string, value: string) => answers.current!.get(key)?.get(value), []);

  const priced = useMemo(() => asPublished(doc.def), [doc, asPublished]);
  // Checked as it would publish, so a price's decimals are checked against the currency it's charged in.
  const list = useMemo(() => problems({ def: priced }, answerLabel), [priced, answerLabel]);

  const updatePage = useCallback(async () => {
    setPublishing(true);
    try {
      if (!publishable(list)) { say("Fix the problems marked in red first."); return; }
      if (!(await flush())) { if (!saveable(hist.current.present)) say("Fix the problems marked in red first."); return; }
      // Make sure it can go on the page (somewhere to put a new one, the host letting us) before publishing.
      if (host.ready) { const first = await host.ready({ onPage: !!onPage }); if (first) { say(first); host.notify?.("info", first); return; } }
      // Nothing changed, only drawn by an older Seaforms: redraw the same revision, no new one.
      if (onPage && stale && differ(hist.current.present.def) === 0) {
        const text = await host.place(onPage, { name });
        setStale(false);
        say(text);
        host.notify?.("success", text);
        await afterPlace();
        return;
      }
      const rev = await api.publish(formId, draftTag());
      const text = await host.place(rev.definition, { name });
      setOnPage(rev.definition);
      setStale(false);
      setFrozen(frozenBy(rev.definition));
      say(text);
      host.notify?.("success", text);
      await afterPlace();
    } catch (e) {
      if (e instanceof ApiProblem && e.code === "invalid_document") say(e.issues[0]?.message ? plain(e.issues[0].message) : "The form has a problem to fix first.");
      else if (e instanceof ApiProblem && e.code === "plan_required") { say(e.message); setPlanRefused((n) => n + 1); }
      else if (e instanceof SignedOut) onSignedOut();
      else {
        // Never a silent failure: an error with no words of its own (a host's API can throw one) still
        // says something, in the panel and in the host's own notices, which stay longer than our toast.
        const said = (e as { message?: unknown } | null)?.message;
        const text = typeof said === "string" && said.trim() ? said : "Couldn't update the page. Try again, or select a different box on the canvas.";
        say(text);
        host.notify?.("error", text);
      }
    } finally {
      setPublishing(false);
    }
  }, [api, flush, draftTag, formId, host, list, say, onSignedOut, onPage, stale, name, afterPlace, differ]);

  const pictures = useMemo<Pictures>(() => ({
    measure,
    add: async (file, longest) => {
      const { data, still } = await shrink(file, longest);
      try { return { ...(await api.addPicture(formId, data)), still }; } catch (e) { if (e instanceof SignedOut) onSignedOut(); throw e; }
    },
  }), [api, formId, onSignedOut]);

  return {
    pictures, arriving,
    where: host.where ?? "page",
    platform: host.platform,
    formId, name, slug, rename, code: !!host.code, keyboardShortcuts: host.keyboardShortcuts !== false, doc, priced, siteCurrency, siteLocale: first.siteLocale ?? null, siteTimezone: first.siteTimezone ?? null, currency: currencyOf(priced), frozen, problems: list, selection, focus, select, apply, undo, redo, planRefused,
    canUndo: hist.current.past.length > 0 || (!!onPage && edited(doc.def) > 0),
    undoesToPublished: hist.current.past.length === 0 && !!onPage && edited(doc.def) > 0,
    canRedo: hist.current.future.length > 0, save: autosave.state,
    onPage, stale, changes: differ(doc.def), publishing, updatePage, saveNow: flush, resolveConflict, message, say, notice, showNotice, answerLabel,
  };
}

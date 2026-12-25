/** @jsxRuntime classic */
/** @jsx el */
/** @jsxFrag Fragment */
/**
 * The Seaforms block in the page editor. Empty, it offers the site's forms and "Make a form"; with a
 * form, it shows it as the page will (WordPress draws the block on the server, in the theme's look),
 * and "Edit form" opens the builder over the editor (site.ts): Update page stores the form's HTML and
 * puts the block on the page.
 *
 * Everything here is drawn with WordPress's own React (`wp.element`, through the pragmas above), never
 * ours: the editor checks elements are its own. The builder is the exception: it runs on its own React
 * in a layer of its own on the page (`builderLayer`), outside the editor's tree, so the editor's
 * keyboard shortcuts and a modal's focus trap never see what's typed in it.
 */
import type { Block } from "./wp.d.ts";
import { openBuilder, placedFrom, siteLook, storedForms, storeForm, type Side, type Stored } from "./site.ts";

const { createElement: el, Fragment, useEffect, useState } = wp.element;
const { registerBlockType, createBlock } = wp.blocks;
const { useBlockProps, InspectorControls, BlockControls } = wp.blockEditor;
const { Placeholder, PanelBody, Button, SelectControl, ToolbarGroup, ToolbarButton } = wp.components;
const ServerSideRender = wp.serverSideRender;
const { __ } = wp.i18n;

/** The porthole on its cobalt tile: our mark, as the block's icon. */
const icon = (
  <svg width="24" height="24" viewBox="0 0 26 26" aria-hidden="true">
    <rect x="1" y="1" width="24" height="24" rx="5" fill="#1f4fd8" />
    <g transform="translate(13 13) scale(.65) translate(-12 -12)">
      <path fill="#38bdf8" d="M3.85 13 Q7.93 10 12 13 T20.15 13 A8.2 8.2 0 0 1 3.85 13 Z" />
      <circle cx="12" cy="12" r="9.9" fill="none" stroke="#fafafa" strokeWidth="4.3" />
    </g>
  </svg>
);

type Attrs = { formId: string };

const editor = () => wp.data.select("core/block-editor");
/** Every Seaforms block on the page, nested ones too. */
function ours(): Block[] {
  const out: Block[] = [];
  const walk = (list: Block[]) => { for (const b of list) { if (b.name === "seaforms/form") out.push(b); walk(b.innerBlocks); } };
  walk(editor().getBlocks());
  return out;
}
/** What the panel cares about on the page: our blocks, their forms, and what's selected. */
const pageKey = () => JSON.stringify([ours().map((b) => [b.clientId, b.attributes.formId]), editor().getSelectedBlockClientId()]);

/** Blocks draw a form again when its stored HTML changes (the server's copy is new; the attributes aren't). */
let version = 0;
const redraws = new Set<() => void>();
const redrawAll = () => { version++; for (const f of redraws) f(); };
function useVersion() {
  const [v, setV] = useState(version);
  useEffect(() => { const f = () => setV(version); redraws.add(f); return () => { redraws.delete(f); }; }, []);
  return v;
}

/** WordPress's answers for the builder opened from block `from`. */
function editorSide(from: string): Side {
  return {
    mode: "editor",
    async placed() {
      const sel = editor().getSelectedBlockClientId();
      const chosen = new Map<string, boolean>();
      for (const b of ours()) {
        const id = String(b.attributes.formId ?? "");
        if (id) chosen.set(id, (chosen.get(id) ?? false) || b.clientId === from || b.clientId === sel);
      }
      return placedFrom((await storedForms()).filter((f) => chosen.has(f.id)), (id) => chosen.get(id) ?? false);
    },
    look: siteLook,
    async place(sent) {
      const { def } = await storeForm(sent);
      const here = ours().filter((b) => b.attributes.formId === def.id);
      if (here.length) {
        redrawAll();
        return here.length > 1 ? `Updated the form in ${here.length} places here, and on every other page with it.` : "Updated the form. Every page with it shows the change now.";
      }
      const blocks = wp.data.dispatch("core/block-editor");
      const opened = ours().find((b) => b.clientId === from && !b.attributes.formId);
      if (opened) blocks.updateBlockAttributes(opened.clientId, { formId: def.id });
      else {
        const sel = editor().getSelectedBlockClientId() as string | null;
        const block = createBlock("seaforms/form", { formId: def.id });
        if (sel) blocks.insertBlocks(block, editor().getBlockIndex(sel) + 1, editor().getBlockRootClientId(sel) ?? undefined, false);
        else blocks.insertBlocks(block, undefined, undefined, false);
      }
      return "Added the form to the page. Save the page when you're ready.";
    },
    notify(kind, message) {
      wp.data.dispatch("core/notices").createNotice(kind === "error" ? "error" : kind === "success" ? "success" : "info", message, { type: "snackbar", isDismissible: true });
    },
    // The page's forms or the selection changed (bursts settle into one).
    watch(changed) {
      let key = pageKey();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stop = wp.data.subscribe(() => {
        const now = pageKey();
        if (now === key) return;
        key = now;
        clearTimeout(timer);
        timer = setTimeout(changed, 250);
      });
      return () => { clearTimeout(timer); stop(); };
    },
  };
}

/**
 * The builder over the editor, full screen, for the block it was opened from: a layer of our own on the
 * page (admin.css), its title bar like WordPress's own full-screen windows. Returns a way to close it.
 */
function builderLayer(from: string, onClose: () => void): () => void {
  const layer = document.createElement("div");
  layer.className = "seaforms-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", __("Seaforms", "seaforms"));
  const head = document.createElement("div");
  head.className = "seaforms-layer-head";
  const title = document.createElement("h1");
  title.className = "seaforms-layer-title";
  title.textContent = __("Seaforms", "seaforms");
  const close = document.createElement("button");
  close.type = "button";
  close.className = "components-button has-icon seaforms-layer-close";
  close.setAttribute("aria-label", __("Close", "seaforms"));
  close.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="m13.06 12 6.47-6.47-1.06-1.06L12 10.94 5.53 4.47 4.47 5.53 10.94 12l-6.47 6.47 1.06 1.06L12 13.06l6.47 6.47 1.06-1.06L13.06 12Z"></path></svg>';
  close.addEventListener("click", onClose);
  const body = document.createElement("div");
  body.className = "seaforms-layer-body";
  head.append(title, close);
  layer.append(head, body);
  document.body.append(layer);
  document.body.classList.add("seaforms-layer-open");
  const was = document.activeElement as HTMLElement | null;
  close.focus();

  let unmount: (() => void) | null = null;
  let gone = false;
  void openBuilder(body, editorSide(from)).then((u) => { if (gone) u(); else unmount = u; });
  return () => {
    gone = true;
    unmount?.();
    layer.remove();
    document.body.classList.remove("seaforms-layer-open");
    was?.focus?.();
  };
}

const formTitle = (f: Stored) => f.def?.steps[0]?.title ?? f.id;

function Edit({ attributes, setAttributes, clientId }: { attributes: Attrs; setAttributes: (a: Partial<Attrs>) => void; clientId: string }) {
  const props = useBlockProps();
  const [open, setOpen] = useState(false);
  const [forms, setForms] = useState<Stored[] | null>(null);
  const v = useVersion();
  useEffect(() => { if (!attributes.formId) storedForms().then(setForms, () => setForms([])); }, [attributes.formId, v]);
  useEffect(() => (open ? builderLayer(clientId, () => setOpen(false)) : undefined), [open, clientId]);
  const label = attributes.formId ? __("Edit form", "seaforms") : __("Make a form", "seaforms");
  const toolbar = <BlockControls><ToolbarGroup><ToolbarButton onClick={() => setOpen(true)}>{label}</ToolbarButton></ToolbarGroup></BlockControls>;

  if (!attributes.formId) {
    const some = !!forms?.length;
    return (
      <Fragment>
        {toolbar}
        <div {...props}>
          <Placeholder icon={icon} label={__("Seaforms form", "seaforms")}
            instructions={some ? __("Choose one of this site's forms, or make a new one.", "seaforms") : __("Make a form for this page: start from a template or a blank one.", "seaforms")}>
            {some && (
              <SelectControl label={__("Form", "seaforms")} value="" onChange={(formId: string) => setAttributes({ formId })} __next40pxDefaultSize __nextHasNoMarginBottom
                options={[{ label: __("Choose a form…", "seaforms"), value: "", disabled: true }, ...forms!.map((f) => ({ label: formTitle(f), value: f.id }))]} />
            )}
            <Button variant={some ? "secondary" : "primary"} onClick={() => setOpen(true)} __next40pxDefaultSize>{some ? __("Make a new form", "seaforms") : __("Make a form", "seaforms")}</Button>
          </Placeholder>
        </div>
      </Fragment>
    );
  }
  return (
    <Fragment>
      {toolbar}
      <InspectorControls>
        <PanelBody title={__("Form", "seaforms")}>
          <Button variant="secondary" onClick={() => setOpen(true)} __next40pxDefaultSize>{__("Edit form", "seaforms")}</Button>
        </PanelBody>
      </InspectorControls>
      <div {...props}>
        {/* The form as the page shows it, inert: clicks select the block, and selecting it never focuses a text box. */}
        <div ref={(el: HTMLDivElement | null) => el?.setAttribute("inert", "")}>
          <ServerSideRender block="seaforms/form" attributes={attributes} urlQueryArgs={{ v }} />
        </div>
      </div>
    </Fragment>
  );
}

registerBlockType("seaforms/form", { icon, edit: Edit, save: () => null });

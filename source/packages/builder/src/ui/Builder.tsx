/**
 * The builder app, as each panel mounts it: sign in, find this site's forms, then edit one. A form
 * already on the page (or in what's selected) opens straight away; otherwise the form list shows
 * this site's forms and a new one, blank or from a template.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { formTakes, type FormDefinition } from "@seaforms/core";
import { keepAddresses, newAddresses } from "../addresses.ts";
import { ApiProblem, SignedOut, type Draft, type FormSummary, type Me, type SavedTemplate, type SeaformsApi, type Site, type StartFrom } from "../api.ts";
import { PortalLayer } from "./aui/portal.tsx";
import { Tips } from "./controls.tsx";
import { EditorView, usePaymentsOffered, type EditorTab } from "./Editor.tsx";
import { Button } from "./controls.tsx";
import type { BuilderHost, EditorHost, Look, PlacedForm, SiteNotice } from "./host.ts";
import { Home, SignInScreen } from "./Screens.tsx";
import { SiteNoticeCard } from "./SiteNoticeCard.tsx";
import { useEditor } from "./useEditor.ts";

export interface Template { slug: string; def: FormDefinition }

/** Which look the builder wears: a site builder's, or the Seaforms app's own. */
export type Skin = "webflow" | "framer" | "wordpress" | "seaforms";

export interface BuilderProps {
  host: BuilderHost;
  api: SeaformsApi;
  /** Which builder's look to wear. */
  skin: Skin;
  theme?: "light" | "dark";
  /** Offered for a new form. */
  templates: Template[];
  /**
   * For a host with a menu of its own (Framer's plugin header): a way to sign out while someone's
   * signed in, the same as the builder's own Sign out, and null once nobody is.
   */
  onAccount?: (account: { signOut(): Promise<void> } | null) => void;
}

/** A form open in the editor; `ask` when it opens on Ask AI (a draft just made: its chat carries on). */
type Opened = { form: FormSummary; draft: Draft; latest: FormDefinition | null; stale: boolean; ask?: boolean };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The builder's root in the host's look, with its tooltips and the layer its popovers portal into. */
function Root({ skin, theme, children }: { skin: Skin; theme?: "light" | "dark" | undefined; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // When what had focus goes from under it (the question just deleted with Delete, the bin that went
  // with it), the browser drops focus on the body, out of the builder, and its shortcuts (⌘Z to bring
  // the question back) stop hearing keys. Focus comes back to the root instead, unless the person
  // put it elsewhere themselves: pressed outside the builder, or left the window.
  useEffect(() => {
    const root = box.current;
    if (!root) return;
    let pressedOutside = 0;
    const press = (e: PointerEvent) => { if (!root.contains(e.target as Node)) pressedOutside = e.timeStamp; };
    const lost = (e: FocusEvent) => {
      if (e.relatedTarget || e.timeStamp - pressedOutside < 1000) return;
      queueMicrotask(() => {
        const now = document.activeElement;
        if (document.hasFocus() && (now === document.body || now === null)) root.focus({ preventScroll: true });
      });
    };
    document.addEventListener("pointerdown", press, true);
    root.addEventListener("focusout", lost);
    return () => { document.removeEventListener("pointerdown", press, true); root.removeEventListener("focusout", lost); };
  }, []);
  // Focusable (never by Tab), so a click anywhere in it keeps focus, and its keyboard shortcuts, in it.
  return <div ref={box} className="sfb" tabIndex={-1} data-skin={skin} {...(theme ? { "data-theme": theme } : {})}><PortalLayer>{children}<Tips /></PortalLayer></div>;
}

export function Builder({ host, api, skin, theme, templates, onAccount }: BuilderProps) {
  const [signedIn, setSignedIn] = useState(api.signedIn);
  const [me, setMe] = useState<Me | null>(null);
  // Just signed in here: Home says which workspace, in case the code approved was someone else's.
  const [justSignedIn, setJustSignedIn] = useState(false);
  const [site, setSite] = useState<Site | null>(null);
  const [forms, setForms] = useState<FormSummary[] | null>(null);
  /** The workspace's own templates (Agency), offered first in New form on every site. */
  const [saved, setSaved] = useState<SavedTemplate[]>([]);
  const [placed, setPlaced] = useState<PlacedForm[]>([]);
  /** Names of forms on the page that belong to another of this account's sites. */
  const [names, setNames] = useState<Record<string, string>>({});
  const [look, setLook] = useState<Look | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [error, setError] = useState("");
  /** A form on the page that isn't in this account: said only while it's still on the page. */
  const [missing, setMissing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The site was found by its id but opened at an address it doesn't have: asked before it's added. */
  const [newAddress, setNewAddress] = useState<{ site: Site; add: string[]; here: PlacedForm[] } | null>(null);
  /** What the host offers for this site as it opens (Webflow: connect the install they made there), over the forms. */
  const [offer, setOffer] = useState<SiteNotice | null>(null);
  // Templates that take a payment only once this server takes payments in forms.
  const payments = usePaymentsOffered(api, site?.id);
  const offeredTemplates = payments ? templates : templates.filter((t) => !formTakes(t.def).includes("payment"));

  const signedOut = useCallback(() => { setSignedIn(false); setJustSignedIn(false); setOpened(null); setMe(null); setSite(null); setForms(null); setNewAddress(null); }, []);
  const signOut = useCallback(() => api.signOut().then(signedOut), [api, signedOut]);
  useEffect(() => { onAccount?.(signedIn ? { signOut } : null); }, [onAccount, signedIn, signOut]);

  // Read again for each form opened: it can sit on another colour than the last one did.
  const openId = opened?.form.id;
  useEffect(() => {
    let live = true;
    host.look(openId).then((l) => { if (live) setLook(l); }, () => { if (live) setLook((was) => was ?? { css: "" }); });
    return () => { live = false; };
  }, [host, openId]);

  /**
   * This builder site's Seaforms site: found by its address, made the first time. One at a time: a
   * call while one runs (the mount effect run twice, as React's StrictMode does while developing, or
   * Try again pressed meanwhile) joins it, so the site is never looked for twice at once and made twice.
   */
  const loading = useRef<Promise<void> | null>(null);
  const load = useCallback(() => (loading.current ??= (async () => {
    setError("");
    try {
      const [who, info, sites, here] = await Promise.all([api.me(), host.site(), api.sites(), host.placed()]);
      setMe(who);
      setPlaced(here);
      // By the builder's own id first (addresses change), then by an address it shares (unless the
      // host says only its id counts).
      const ours = sites.filter((s) => s.platform === host.platform);
      if (host.siteById && !info.id) throw new Error("This site didn't say which site it is. Open Seaforms from its admin again.");
      // Made the first time. The server gives the one there is if it was made meanwhile (another panel
      // open on this site), as it is: its addresses are checked below like a site found.
      const mine = (info.id ? ours.find((s) => s.platformSiteId === info.id) : undefined)
        ?? (host.siteById ? undefined : ours.find((s) => (!info.id || !s.platformSiteId) && s.domains.some((d) => info.domains.includes(d))))
        ?? await api.createSite({ name: info.name, platform: host.platform, ...(info.id ? { platformSiteId: info.id } : {}), domains: info.domains });
      const add = newAddresses(mine, info.domains);
      const link = !!info.id && !mine.platformSiteId;
      // Found by the id the site gave (WordPress): a new address is asked about, not added, since any
      // install can claim an id it has seen (sign-in audit, 21 Nov).
      if (add.length && host.siteById) { setNewAddress({ site: mine, add, here }); return; }
      await carryOn(add.length || link ? await api.updateSite(mine.id, { ...(add.length ? { addDomains: add } : {}), ...(link ? { platformSiteId: info.id! } : {}) }) : mine, here);
    } catch (e) {
      if (e instanceof SignedOut) signedOut(); else setError(message(e));
    }
  })().finally(() => { loading.current = null; })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [api, host, signedOut]);

  /** With this site settled: its forms, and a form in what's selected opens straight away. */
  async function carryOn(mine: Site, here: PlacedForm[]) {
    setSite(mine);
    // Anything the host offers for this site (Webflow: an install approved on its own pages, which
    // becomes the site's connection only when they press), alongside the list.
    const [list, own, offered] = await Promise.all([api.forms(mine.id), api.templates().catch(() => [] as SavedTemplate[]), host.siteOpened?.({ api, siteId: mine.id }).catch(() => null)]);
    setSaved(own);
    setForms(list);
    setOffer(offered ?? null);
    const chosen = here.find((p) => p.selected);
    if (chosen) await open(chosen.def.id, here);
  }

  async function answerNewAddress(addIt: boolean) {
    if (!newAddress) return;
    const { site: found, add, here } = newAddress;
    setBusy(true); setError("");
    try {
      const mine = addIt ? await api.updateSite(found.id, { addDomains: add }) : found;
      setNewAddress(null);
      await carryOn(mine, here);
    } catch (e) {
      if (e instanceof SignedOut) signedOut(); else setError(message(e));
    } finally { setBusy(false); }
  }

  useEffect(() => { if (signedIn) void load(); }, [signedIn, load]);

  // The site's addresses stay current while the panel is open: published for the first time (a new
  // Framer project has no address until then), a custom domain added. Not where sites are found only
  // by id (WordPress): a new address there is asked about when the panel opens, never added quietly.
  const siteNow = useRef<Site | null>(null);
  siteNow.current = site;
  const refreshAddresses = useCallback(async () => {
    // Only onto a site already settled: while it's being found (or made) the load adds them itself.
    const current = siteNow.current;
    if (!current || host.siteById || loading.current) return;
    try {
      const info = await host.site();
      if (info.id && current.platformSiteId && info.id !== current.platformSiteId) return;
      const kept = await keepAddresses(api, current, info.domains);
      if (kept && siteNow.current?.id === kept.id) setSite(kept);
    } catch (e) {
      // Tried again at the next publish or open; nothing the person needs to do now.
      if (e instanceof SignedOut) signedOut();
    }
  }, [api, host, signedOut]);
  useEffect(() => {
    if (!signedIn || !site || !host.watchAddresses) return;
    return host.watchAddresses(() => void refreshAddresses());
    // Once per site: refreshAddresses reads the latest copy itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, site?.id, host, refreshAddresses]);

  // The list (and an open form's status) follows the page: another page opened, a form deleted.
  useEffect(() => {
    if (!signedIn || !host.watch) return;
    let live = true;
    const stop = host.watch(() => { void host.placed().then((here) => { if (live) setPlaced(here); }, () => {}); });
    return () => { live = false; stop(); };
  }, [signedIn, host]);

  // Forms on the page from another of this account's sites go by their own name (looked up once).
  useEffect(() => {
    if (!forms) return;
    const strays = placed.filter((p) => !forms.some((f) => f.id === p.def.id) && !(p.def.id in names));
    if (!strays.length) return;
    void Promise.all(strays.map((p) => api.form(p.def.id).then((f) => [p.def.id, f.name] as const, () => [p.def.id, ""] as const)))
      .then((found) => setNames((n) => ({ ...n, ...Object.fromEntries(found) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, forms, placed]);

  async function open(formId: string, here = placed, ask = false) {
    setBusy(true); setError(""); setMissing(null);
    try {
      const form = await api.form(formId);
      const [draft, latest] = await Promise.all([api.draft(formId), form.latestRevision ? api.revision(formId, form.latestRevision).then((r) => r.definition) : Promise.resolve(null)]);
      setOpened({ form, draft, latest, stale: here.some((x) => x.def.id === formId && x.stale), ask });
    } catch (e) {
      if (e instanceof SignedOut) signedOut();
      else if (e instanceof ApiProblem && e.status === 404) setMissing(formId);
      else setError(message(e));
    } finally { setBusy(false); }
  }

  async function create(name: string, from: StartFrom) {
    if (!site) return;
    setBusy(true); setError("");
    try {
      const form = await api.createForm({ siteId: site.id, name, from });
      setForms((l) => [form, ...(l ?? [])]);
      await open(form.id);
    } catch (e) {
      if (e instanceof SignedOut) signedOut(); else setError(message(e));
    } finally { setBusy(false); }
  }

  async function describeForm(description: string) {
    if (!site) return;
    setBusy(true); setError("");
    try {
      const made = await api.draftForm({ siteId: site.id, description });
      setForms(await api.forms(site.id));
      await open(made.form.id, placed, true);
    } catch (e) {
      if (e instanceof SignedOut) signedOut(); else setError(message(e));
    } finally { setBusy(false); }
  }

  /**
   * Remove Seaforms from this site: once the site's connection is over, this panel's sign-in ends too
   * (here and on our server), and the panel goes back to Sign in when they close what it said.
   */
  async function removeFromSite(removal: NonNullable<BuilderHost["removeFromSite"]>, siteId: string): Promise<SiteNotice> {
    const { removed, ...said } = await removal.run({ api, siteId });
    if (!removed) return said;
    const ended = await api.signOut();
    return { ...said, text: `${said.text} ${ended ? "You're signed out of Seaforms here." : "You're signed out of Seaforms here. Seaforms couldn't end the sign-in on its side just now, so it ends on its own within a day."}` };
  }

  const root = (children: React.ReactNode) => <Root skin={skin} theme={theme}>{children}</Root>;

  if (!signedIn) return root(<SignInScreen api={api} host={host} look={look} templates={templates} onDone={() => { setJustSignedIn(true); setSignedIn(true); }} />);
  if (newAddress) {
    const hostOf = (d: string) => { try { return new URL(d).host; } catch { return d; } };
    const name = newAddress.site.name;
    return root(
      <div className="sfb-screen">
        <div className="sfb-ask" role="alertdialog" aria-labelledby="sfb-new-address">
          <h2 id="sfb-new-address">Add {newAddress.add.map(hostOf).join(" and ")} to {name}?</h2>
          <p className="sfb-muted">This site is already in Seaforms as {name}{newAddress.site.domains.length ? `, at ${newAddress.site.domains.map(hostOf).join(", ")}` : ""}. Its forms only take submissions from its own addresses.</p>
          <p className="sfb-muted">Only add it if this is the same site at a new address.</p>
          {error && <p className="sfb-error" role="alert">{error}</p>}
          <div className="sfb-actions">
            <Button kind="primary" busy={busy} onClick={() => void answerNewAddress(true)}>Add {hostOf(newAddress.add[0]!)}</Button>
            <Button kind="quiet" disabled={busy} onClick={() => void answerNewAddress(false)}>Not now</Button>
          </div>
        </div>
      </div>,
    );
  }
  if (opened) {
    return root(<OpenEditor key={opened.form.id} opened={opened} onPage={placed.find((p) => p.def.id === opened.form.id)?.def ?? null} api={api} host={host} look={look} plan={me?.account.plan} {...(me?.appOrigin ? { connections: `${me.appOrigin}/settings/connections`, billing: `${me.appOrigin}/settings/billing` } : {})} openLink={(url) => host.open(url)} onSignedOut={signedOut} onPlaced={() => void refreshAddresses()}
      onBack={() => { setOpened(null); void host.placed().then(setPlaced); void (site && api.forms(site.id).then(setForms)); void api.templates().then(setSaved, () => {}); }} />);
  }
  return root(
    <>
      <Home forms={forms} placed={placed} names={names} site={site} me={me} justSignedIn={justSignedIn} busy={busy} error={error || (missing && placed.some((p) => p.def.id === missing) ? "That form isn't in your Seaforms account. Sign in with the account that made it." : "")} templates={offeredTemplates} saved={saved}
        {...(host.where ? { where: host.where } : {})} {...(host.build ? { build: host.build } : {})} {...(host.placeHint ? { placeHint: host.placeHint } : {})}
        onOpen={(id) => void open(id)} onCreate={(n, f) => void create(n, f)} onDescribe={(d) => void describeForm(d)} onRetry={() => void load()}
        {...(host.removeFromSite && site ? { removal: { ...host.removeFromSite, run: () => removeFromSite(host.removeFromSite!, site.id), closed: () => { if (!api.signedIn) signedOut(); } } } : {})}
        onSignOut={() => void signOut()} openLink={(url) => host.open(url)} />
      {offer && <SiteNoticeCard notice={offer} logo={host.platform} onChange={setOffer} onClose={() => setOffer(null)} />}
    </>,
  );
}

function OpenEditor({ opened, onPage, api, host, look, plan, connections, billing, openLink, tab, tabs, onTab, onSubmissions, onBack, back, onSignedOut, onPlaced, ask, onAsk }: { opened: Opened; onPage: FormDefinition | null; api: SeaformsApi; host: EditorHost; look: Look | null; plan?: string; connections?: string; billing?: string; openLink?: (url: string) => void; tab?: EditorTab; tabs?: EditorTab[]; onTab?: (tab: EditorTab) => void; onSubmissions?: () => void; onBack: () => void; back?: string; onSignedOut: () => void; onPlaced?: () => void; ask?: boolean; onAsk?: (open: boolean) => void }) {
  const ed = useEditor({ api, form: opened.form, draft: opened.draft, published: opened.latest, placed: onPage, placedStale: opened.stale, host, onSignedOut, ...(onPlaced ? { onPlaced } : {}) });
  return <EditorView ed={ed} api={api} look={look} siteId={opened.form.siteId} onSignedOut={onSignedOut} {...(host.pickSheet ? { pickSheet: host.pickSheet } : {})} {...(plan ? { plan } : {})} {...(connections ? { connections } : {})} {...(billing ? { billing } : {})} {...(openLink ? { openLink } : {})} {...(tab ? { tab } : {})} {...(tabs ? { tabs } : {})} {...(onTab ? { onTab } : {})} {...(onSubmissions ? { onSubmissions } : {})} onBack={onBack} {...(back ? { back } : {})} ask={ask ?? opened.ask ?? false} {...(onAsk ? { onAsk } : {})} />;
}

export interface FormEditorProps {
  api: SeaformsApi;
  formId: string;
  host: EditorHost;
  skin: Skin;
  theme?: "light" | "dark";
  /** The workspace's plan, for what the editor offers. */
  plan?: string;
  /** The tab it opens on (Build unless asked), e.g. Integrations from "Nobody is told about new submissions". */
  tab?: EditorTab;
  /** The tabs it shows (all unless asked): the app leaves out Submissions, which has pages of its own there. */
  tabs?: EditorTab[];
  /** Told when the person changes tab, so a host can keep it in its address for sharing. */
  onTab?: (tab: EditorTab) => void;
  /** A host with its own submissions screen (the app) opens it from the Submissions tab instead. */
  onSubmissions?: () => void;
  onBack: () => void;
  /** Where onBack goes, in words for its tooltip and label ("all forms" unless said), e.g. "the form’s page". */
  back?: string;
  onSignedOut: () => void;
  /** Opens with Ask AI showing, e.g. a draft just made from a description. */
  ask?: boolean;
  /** Told when Ask AI is shown or put away, so a host can keep it in its address. */
  onAsk?: (open: boolean) => void;
}

/**
 * One form in the editor, opened by its id: the Seaforms app's form page. The latest published
 * revision stands for what's "on the page", so the editor counts the changes not yet published.
 */
export function FormEditor({ api, formId, host, skin, theme, plan, tab, tabs, onTab, onSubmissions, onBack, back, onSignedOut, ask, onAsk }: FormEditorProps) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [error, setError] = useState("");
  const [look, setLook] = useState<Look | null>(null);
  useEffect(() => { host.look().then(setLook, () => setLook({ css: "" })); }, [host]);
  useEffect(() => {
    let live = true;
    setOpened(null);
    setError("");
    (async () => {
      const form = await api.form(formId);
      const [draft, latest] = await Promise.all([api.draft(formId), form.latestRevision ? api.revision(formId, form.latestRevision).then((r) => r.definition) : Promise.resolve(null)]);
      if (live) setOpened({ form, draft, latest, stale: false });
    })().catch((e: unknown) => {
      if (!live) return;
      if (e instanceof SignedOut) onSignedOut();
      else setError(e instanceof ApiProblem && e.status === 404 ? "This form isn't in this workspace." : message(e));
    });
    return () => { live = false; };
  }, [api, formId, onSignedOut]);
  const root = (children: React.ReactNode) => <Root skin={skin} theme={theme}>{children}</Root>;
  if (error) {
    return root(
      <div className="sfb-screen">
        <div className="sfb-problem" role="alert">
          <div><h2>This form didn't open</h2><p className="sfb-muted">{error}</p></div>
          <div className="sfb-actions"><button type="button" className="sfb-button sfb-primary" onClick={onBack}>Back to forms</button></div>
        </div>
      </div>,
    );
  }
  if (!opened) return root(<div className="sfb-screen" aria-busy="true" aria-label="Opening the form"><div className="sfb-form-row sfb-skeleton" aria-hidden="true"><span className="sfb-form-glyph" /><span className="sfb-form-text"><b /><span /></span></div></div>);
  return root(<OpenEditor key={opened.form.id} opened={opened} onPage={opened.latest} api={api} host={host} look={look} {...(plan ? { plan } : {})} connections="/settings/connections" billing="/settings/billing" {...(tab ? { tab } : {})} {...(tabs ? { tabs } : {})} {...(onTab ? { onTab } : {})} {...(onSubmissions ? { onSubmissions } : {})} onBack={onBack} {...(back ? { back } : {})} onSignedOut={onSignedOut} {...(ask ? { ask } : {})} {...(onAsk ? { onAsk } : {})} />);
}

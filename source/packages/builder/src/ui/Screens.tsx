/**
 * The builder's screens around the editor: the welcome and sign-in, and this site's forms (loading,
 * empty, a problem, the list, a new form). They wear the host's kit like everything else; the brand
 * shows as our wordmark and, before sign-in, a sample form already drawn in this site's look.
 */
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FormDefinition } from "@seaforms/core";
import { PLANS, TEMPLATES_PLAN, isPlan, questionCount } from "@seaforms/core";
import { UpgradeLink } from "./plan.tsx";
import { brand } from "@seaforms/brand";
import type { FormSummary, Me, SavedTemplate, SeaformsApi, SignIn, Site, StartFrom } from "../api.ts";
import { Wordmark } from "./Brand.tsx";
import { AlertIcon, Button, CheckIcon, ChevronIcon, FormIcon, PlusIcon } from "./controls.tsx";
import { title } from "./Editor.tsx";
import type { BuilderHost, Look, PlacedForm, SiteNotice } from "./host.ts";
import { Preview } from "./Preview.tsx";
import type { Template } from "./Builder.tsx";
import { words, type Where } from "./words.ts";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const describe = (def: FormDefinition) => {
  const q = questionCount(def);
  return `${q} ${q === 1 ? "question" : "questions"}${def.steps.length > 1 ? `, ${def.steps.length} steps` : ""}${def.presentation.mode === "conversational" ? ", one at a time" : ""}`;
};
/** The first templates offered when a site has no forms: the ones most sites start with. */
const STARTERS = ["contact", "newsletter-signup", "lead-qualifier"];

/** "edited 3 hours ago", in the person's own language. */
function edited(at: string): string {
  const s = (Date.parse(at) - Date.now()) / 1000;
  if (!Number.isFinite(s)) return "";
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, size] of [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]] as const) {
    if (Math.abs(s) >= size) return `edited ${rtf.format(Math.round(s / size), unit)}`;
  }
  return "edited just now";
}

/** Help, privacy and terms, on seaforms.io. */
const SITE = `https://${brand.domain}`;
const PRIVACY = `${SITE}/privacy`;
const FOOT_LINKS = [["Help", `${SITE}/docs`], ["Privacy", PRIVACY], ["Terms", `${SITE}/terms`]] as const;

/**
 * Help · Privacy · Terms: one quiet line at the foot of the panel, before and after signing in, opened
 * the host's own way. It sits outside what scrolls, so nothing above it ever moves it.
 */
function Foot({ open }: { open: (url: string) => void }) {
  return (
    <nav className="sfb-foot" aria-label="Help and policies">
      {FOOT_LINKS.map(([label, url], i) => (
        <Fragment key={label}>
          {i > 0 && <span aria-hidden="true">·</span>}
          <a href={url} target="_blank" rel="noopener noreferrer" onClick={(e) => { e.preventDefault(); open(url); }}>{label}</a>
        </Fragment>
      ))}
    </nav>
  );
}

// ─── Welcome and sign-in ──────────────────────────────────────────────────────────────────────────

export function SignInScreen({ api, host, look, templates, onDone }: { api: SeaformsApi; host: BuilderHost; look: Look | null; templates: Template[]; onDone: () => void }) {
  const [flow, setFlow] = useState<SignIn | null>(null);
  const [error, setError] = useState("");
  const [site, setSite] = useState<string | null>(null);
  useEffect(() => () => flow?.cancel(), [flow]);
  useEffect(() => { host.site().then((s) => setSite(s.name), () => {}); }, [host]);
  // A quote with choices: nothing a visitor could mistake for signing in.
  const sample = useMemo(() => (templates.find((t) => t.slug === "service-quote") ?? templates.find((t) => t.slug === "custom-order") ?? templates[0])?.def, [templates]);

  const start = async () => {
    setError("");
    try {
      const f = await api.startSignIn();
      setFlow(f);
      host.open(f.url);
      f.done.then(onDone, (e: unknown) => { setFlow(null); setError(message(e)); });
    } catch (e) { setError(message(e)); }
  };

  return (
    <>
      <div className="sfb-screen sfb-welcome">
        <div className="sfb-welcome-copy">
          <Wordmark height={22} />
          <h1>Forms made for {site ?? "this site"}</h1>
          <p className="sfb-lead">Build a form here and put it in any box on your page. It's drawn right into the page in your site's own fonts and colours, so it looks like you made it.</p>
          <ul className="sfb-points">
            <li><CheckIcon />There as soon as the page opens, nothing loading in late</li>
            <li><CheckIcon />Steps, logic and bookings</li>
            <li><CheckIcon />Every answer saved in Seaforms</li>
          </ul>
          <div className="sfb-welcome-act">
            {flow ? <CodeCard flow={flow} onCancel={() => { flow.cancel(); setFlow(null); }} /> : (
              <div className="sfb-welcome-go">
                <Button kind="primary" onClick={() => void start()}>Sign in to Seaforms</Button>
                <span className="sfb-faint">Opens in a new tab. Approve there, then come back.</span>
              </div>
            )}
            {error && <p className="sfb-error" role="alert">{error}</p>}
            {/* Framer's Marketplace team (10 Dec 2026): say it's free with paid extras. Which features are paid is shown where they're used (plan tags). */}
            <p className="sfb-disclose">
              Free to start. Some features need a paid plan.
            </p>
            {/* What leaves the builder, said before anyone signs in and beside the code (Framer's review, 8 Dec 2026). */}
            <p className="sfb-disclose">
              Seaforms saves the forms you make here in your Seaforms account, with this site's name and address, and their submissions go to your account too.{" "}
              <a className="sfb-link" href={PRIVACY} target="_blank" rel="noopener noreferrer" onClick={(e) => { e.preventDefault(); host.open(PRIVACY); }}>Privacy</a>
            </p>
          </div>
        </div>
        {sample && <Sample def={sample} look={look} site={site} />}
      </div>
      <Foot open={(url) => host.open(url)} />
    </>
  );
}

/** The code to check on the approval page, while we wait for it. */
function CodeCard({ flow, onCancel }: { flow: SignIn; onCancel: () => void }) {
  return (
    <div className="sfb-code-card" aria-live="polite">
      <p>A sign-in page opened in a new tab. Check it shows this code, then approve it there.</p>
      <span className="sfb-code" role="img" aria-label={`Code ${flow.code.split("").join(" ")}`}>
        {flow.code.split("").map((c, i) => (c === "-" ? <span key={i} className="sfb-code-gap">-</span> : <span key={i} className="sfb-code-char">{c}</span>))}
      </span>
      <p className="sfb-waiting"><span className="sfb-pulse" aria-hidden="true" />Waiting for you to approve it</p>
      <div className="sfb-actions">
        <a className="sfb-link" href={flow.url} target="_blank" rel="noopener noreferrer">Open the page again</a>
        <Button kind="quiet" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

/** A real form, drawn the way it would be on this site: an illustration, not something to fill in. */
function Sample({ def, look, site }: { def: FormDefinition; look: Look | null; site: string | null }) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (frame.current) frame.current.inert = true; }, []);
  return (
    <figure className="sfb-sample">
      <figcaption className="sfb-sample-head"><span className="sfb-sample-tag">Preview</span>A sample quote form, as it would look on {site ? <b>{site}</b> : "this site"}</figcaption>
      <div ref={frame} className="sfb-sample-frame">
        <Preview def={def} look={look} selection={null} onSelect={() => {}} device="desktop" step={0} />
      </div>
      <p className="sfb-sample-note">{look?.css ? "Yours take the same fonts, colours, buttons and fields." : "Yours take your site's fonts and colours."}</p>
    </figure>
  );
}

// ─── This site's forms ────────────────────────────────────────────────────────────────────────────

export function Home({ forms, placed, names, site, me, justSignedIn, busy, error, templates, saved = [], where: whereForms, placeHint, removal, build, onOpen, onCreate, onDescribe, onRetry, onSignOut, openLink }: {
  forms: FormSummary[] | null; placed: PlacedForm[]; names: Record<string, string>; site: Site | null; me: Me | null; justSignedIn?: boolean; busy: boolean; error: string; templates: Template[];
  /** The workspace's own templates (Agency), offered first. */
  saved?: SavedTemplate[]; where?: Where; placeHint?: string;
  /** Taking Seaforms off this site, for a host that can (Webflow): at the foot, asked in the panel. */
  removal?: Removal;
  /** Which build of the panel this is, said on the wordmark's hover (BuilderHost.build). */
  build?: string;
  onOpen: (id: string) => void; onCreate: (name: string, from: StartFrom) => void; onDescribe: (description: string) => void; onRetry: () => void; onSignOut: () => void;
  /** Opens a page in a new tab, the host's way (help, privacy and terms). */ openLink: (url: string) => void;
}) {
  const [making, setMaking] = useState(false);
  const [name, setName] = useState("");
  const onPage = useMemo(() => new Set(placed.map((p) => p.def.id)), [placed]);
  // Forms on this page that belong to another site of the same account still open.
  const extra = placed.filter((p) => !(forms ?? []).some((f) => f.id === p.def.id));
  const here = (forms ?? []).filter((f) => onPage.has(f.id));
  const rest = (forms ?? []).filter((f) => !onPage.has(f.id));
  const where = site?.name ?? "this site";
  const w = words(whereForms);

  const body = (() => {
    if (error && !forms) return <Problem error={error} onRetry={onRetry} onSignOut={onSignOut} />;
    if (!forms) return <Loading />;
    if (making) return <><Describe label="Describe your form" busy={busy} onDescribe={onDescribe} /><NewForm name={name} setName={setName} templates={templates} saved={saved} me={me} busy={busy} onCreate={onCreate} openLink={openLink} /></>;
    if (!here.length && !rest.length && !extra.length) return <><FirstForm where={where} templates={templates} saved={startsFromSaved(me) ? saved : []} busy={busy} onCreate={onCreate} onMore={() => setMaking(true)} /><Describe label="Or describe it" busy={busy} onDescribe={onDescribe} /></>;
    return (
      <>
        {(here.length > 0 || extra.length > 0) && (
          <section className="sfb-forms" aria-label={w.here}>
            <h2>{w.here}</h2>
            <div className="sfb-list">
              {extra.map((p) => <Row key={p.def.id} name={names[p.def.id] ? names[p.def.id]! : p.def.steps[0]?.title ?? "Form"} status={w.here} tone="here" onOpen={() => onOpen(p.def.id)} />)}
              {here.map((f) => <Row key={f.id} form={f} name={f.name} status={w.here} tone="here" busy={busy} onOpen={() => onOpen(f.id)} />)}
            </div>
          </section>
        )}
        {rest.length > 0 && (
          <section className="sfb-forms" aria-label={`Forms for ${where}`}>
            <h2>{here.length || extra.length ? `More forms for ${where}` : `Forms for ${where}`}</h2>
            <div className="sfb-list">
              {rest.map((f) => <Row key={f.id} form={f} name={f.name} status={f.latestRevision ? "Published" : "Draft"} tone={f.latestRevision ? "ok" : "draft"} busy={busy} onOpen={() => onOpen(f.id)} />)}
            </div>
          </section>
        )}
      </>
    );
  })();

  return (
    <div className="sfb-home">
      <header className="sfb-home-bar">
        <Wordmark height={15} {...(build ? { title: `Seaforms build ${build}` } : {})} />
        {me && (
          <span className="sfb-account">
            <span className="sfb-avatar" aria-hidden="true">{(me.user.name ?? me.user.email).trim().charAt(0).toUpperCase()}</span>
            <span className="sfb-account-email" data-tip={`Signed in as ${me.user.email}`}>{me.account.name}</span>
            <button type="button" className="sfb-link" onClick={onSignOut}>Sign out</button>
          </span>
        )}
      </header>
      <div className="sfb-screen sfb-home-body">
        <div className="sfb-page-head">
          <div>
            <h1>{making ? "New form" : "Forms"}</h1>
            {!making && site && <p className="sfb-muted">{site.name}</p>}
            {making && <p className="sfb-muted">{placeHint ?? w.placeHint}</p>}
          </div>
          {making ? <Button kind="quiet" onClick={() => setMaking(false)}>Cancel</Button>
            : <Button kind="primary" disabled={!forms} onClick={() => setMaking(true)}>New form</Button>}
        </div>
        {/* Right after signing in, which workspace it is: a code approved from someone else's would
            put this panel in theirs. Its space is there from the start, so nothing moves. */}
        {justSignedIn && (
          <p className="sfb-signed-in" role="status">
            <span>Signed in to <b>{me?.account.name ?? "your workspace"}</b>{me ? ` as ${me.user.email}` : ""}</span>
            <span className="sfb-muted">Not the workspace you meant? <button type="button" className="sfb-link" onClick={onSignOut}>Sign out</button> and approve the code from the right one.</span>
          </p>
        )}
        {error && forms && <p className="sfb-error" role="alert">{error}</p>}
        {body}
        {removal && forms && !making && <RemoveFromSite removal={removal} where={where} />}
      </div>
      <Foot open={openLink} />
    </div>
  );
}

/** `closed`: they closed what it said (the builder goes back to Sign in if removing signed it out). */
type Removal = Omit<NonNullable<BuilderHost["removeFromSite"]>, "run"> & { run(): Promise<SiteNotice>; closed?: () => void };

/**
 * Remove Seaforms from this site, before uninstalling the app: a quiet line at the foot, then the
 * question in the panel (no browser dialog), saying what it does and when it goes live.
 */
function RemoveFromSite({ removal, where }: { removal: Removal; where: string }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<SiteNotice | null>(null);
  const go = async () => {
    setBusy(true);
    try { setDone(await removal.run()); } finally { setBusy(false); }
  };
  if (!asking) {
    return (
      <p className="sfb-site-foot">
        <span className="sfb-muted">Uninstalling Seaforms?</span>
        <button type="button" className="sfb-link sfb-link-danger" onClick={() => { setDone(null); setAsking(true); }}>{removal.label}</button>
      </p>
    );
  }
  return (
    <div className="sfb-ask sfb-remove" role="alertdialog" aria-labelledby="sfb-remove-title" aria-describedby="sfb-remove-text">
      <h2 id="sfb-remove-title">{done ? (done.tone === "ok" ? "Seaforms is off this site" : "Remove Seaforms from this site") : `Remove Seaforms from ${where}?`}</h2>
      {done
        ? <p id="sfb-remove-text" className={done.tone === "ok" ? "sfb-muted" : undefined} role="status">{done.text}</p>
        : <p id="sfb-remove-text" className="sfb-muted">{removal.ask}</p>}
      <div className="sfb-actions">
        {done
          ? <Button kind="quiet" onClick={() => { setAsking(false); setDone(null); removal.closed?.(); }}>Close</Button>
          : <>
              <Button kind="danger" busy={busy} onClick={() => void go()}>{busy ? "Removing…" : removal.confirm}</Button>
              <Button kind="quiet" disabled={busy} onClick={() => setAsking(false)}>Cancel</Button>
            </>}
      </div>
    </div>
  );
}

function Row({ form, name, status, tone, busy, onOpen }: { form?: FormSummary; name: string; status: string; tone: "here" | "ok" | "draft"; busy?: boolean; onOpen: () => void }) {
  const when = form ? edited(form.updatedAt) : "";
  return (
    <button type="button" className="sfb-form-row" data-tone={tone} disabled={busy} onClick={onOpen}>
      <span className="sfb-form-glyph"><FormIcon /></span>
      <span className="sfb-form-text">
        <b>{name}</b>
        <span className="sfb-form-meta"><span className="sfb-dot" />{status}{when && <span className="sfb-faint"> · {when}</span>}</span>
      </span>
      <span className="sfb-form-go"><ChevronIcon /></span>
    </button>
  );
}

function Loading() {
  return (
    <div className="sfb-list" aria-busy="true" aria-label="Loading your forms">
      {[0, 1, 2].map((i) => (
        <div key={i} className="sfb-form-row sfb-skeleton" style={{ animationDelay: `${i * 120}ms` }} aria-hidden="true">
          <span className="sfb-form-glyph" /><span className="sfb-form-text"><b /><span /></span>
        </div>
      ))}
    </div>
  );
}

function Problem({ error, onRetry, onSignOut }: { error: string; onRetry: () => void; onSignOut: () => void }) {
  return (
    <div className="sfb-problem" role="alert">
      <span className="sfb-problem-icon"><AlertIcon /></span>
      <div>
        <h2>Your forms didn't load</h2>
        <p className="sfb-muted">{error}</p>
      </div>
      <div className="sfb-actions"><Button kind="primary" onClick={onRetry}>Try again</Button><Button kind="quiet" onClick={onSignOut}>Sign out</Button></div>
    </div>
  );
}

/** An AI draft: describe the form and it opens, ready to change. */
function Describe({ label, busy, onDescribe }: { label: string; busy: boolean; onDescribe: (description: string) => void }) {
  const [text, setText] = useState("");
  const [asked, setAsked] = useState(false);
  useEffect(() => { if (!busy) setAsked(false); }, [busy]);
  return (
    <form className="sfb-describe" onSubmit={(e) => { e.preventDefault(); setAsked(true); onDescribe(text.trim()); }}>
      <label className="sfb-row sfb-row-stack">
        <span className="sfb-row-label">{label}</span>
        <textarea className="sfb-input" rows={3} maxLength={2000} value={text} disabled={busy} onChange={(e) => setText(e.target.value)}
          placeholder="A quote form for a landscaping business: what they need, garden size, budget and contact details." />
      </label>
      <div className="sfb-actions">
        <Button type="submit" kind="primary" disabled={text.trim().length < 10} busy={busy && asked}>{busy && asked ? "Drafting…" : "Draft it"}</Button>
        {busy && asked && <span className="sfb-muted">This takes about a minute.</span>}
      </div>
    </form>
  );
}

/** Whether the workspace's plan starts forms from its own templates (Agency; no plan known yet: yes, the server decides). */
const startsFromSaved = (me: Me | null) => !me || !isPlan(me.account.plan) || PLANS[me.account.plan].templates;

/** What one of the workspace's own templates asks, in a few words. */
const savedSays = (t: SavedTemplate) => `${t.overview.questions} ${t.overview.questions === 1 ? "question" : "questions"}${t.overview.steps > 1 ? `, ${t.overview.steps} steps` : ""}${t.overview.mode === "conversational" ? ", one at a time" : ""}`;

/** No forms here yet: the workspace's own templates first (an agency's new site), then the usual starting points, one click each. */
function FirstForm({ where, templates, saved, busy, onCreate, onMore }: { where: string; templates: Template[]; saved: SavedTemplate[]; busy: boolean; onCreate: (name: string, from: StartFrom) => void; onMore: () => void }) {
  const starters = STARTERS.map((s) => templates.find((t) => t.slug === s)).filter((t): t is Template => !!t);
  return (
    <section className="sfb-first" aria-label="Your first form">
      <h2>Your first form for {where}</h2>
      <p className="sfb-muted">Select a box on your page, then pick a starting point. You can change every part of it after.</p>
      {saved.length > 0 && (
        <>
          <h3 className="sfb-subhead">Your templates</h3>
          <div className="sfb-grid">
            {saved.map((t) => (
              <button key={t.id} type="button" className="sfb-tile" disabled={busy} onClick={() => onCreate(t.name, { savedTemplate: t.id })}>
                <b>{t.name}</b><span>{savedSays(t)}</span>
              </button>
            ))}
          </div>
          <h3 className="sfb-subhead">Or start from</h3>
        </>
      )}
      <div className="sfb-grid">
        {starters.map((t) => (
          <button key={t.slug} type="button" className="sfb-tile" disabled={busy} onClick={() => onCreate(title(t.slug), { template: t.slug })}>
            <b>{title(t.slug)}</b><span>{describe(t.def)}</span>
          </button>
        ))}
        <button type="button" className="sfb-tile sfb-tile-blank" disabled={busy} onClick={() => onCreate("Form", { blank: true })}>
          <b><PlusIcon />Blank</b><span>Name and email, to start</span>
        </button>
      </div>
      {templates.length > starters.length && <button type="button" className="sfb-link" onClick={onMore}>See all {templates.length} templates</button>}
    </section>
  );
}

function NewForm({ name, setName, templates, saved, me, busy, onCreate, openLink }: { name: string; setName: (n: string) => void; templates: Template[]; saved: SavedTemplate[]; me: Me | null; busy: boolean; onCreate: (name: string, from: StartFrom) => void; openLink: (url: string) => void }) {
  // Your own templates are Agency's: there they're offered first (or how to make one); on other
  // plans, a line saying so, with the way to Billing in the app.
  const offered = startsFromSaved(me);
  return (
    <>
      <label className="sfb-row sfb-row-stack sfb-name">
        <span className="sfb-row-label">Name</span>
        <input className="sfb-input" autoFocus value={name} placeholder="Contact" onChange={(e) => setName(e.target.value)} maxLength={60} />
      </label>
      <section className="sfb-saved" aria-label="Your templates">
        <h3 className="sfb-subhead">Your templates</h3>
        {offered && saved.length > 0 ? (
          <div className="sfb-grid">
            {saved.map((t) => (
              <button key={t.id} type="button" className="sfb-tile" disabled={busy} onClick={() => onCreate(name || t.name, { savedTemplate: t.id })}>
                <b>{t.name}</b><span>{savedSays(t)}</span>
              </button>
            ))}
          </div>
        ) : offered ? (
          <p className="sfb-muted">Save a form as a template in its Settings, and it’s here on every one of your sites.</p>
        ) : (
          <p className="sfb-muted">Start new forms from your own templates, on any site. That’s on {PLANS[TEMPLATES_PLAN].name}.{me?.appOrigin && <> <UpgradeLink to={TEMPLATES_PLAN} className="sfb-link" billing={`${me.appOrigin}/settings/billing`} open={openLink} /></>}</p>
        )}
        <h3 className="sfb-subhead">Or start from</h3>
      </section>
      <div className="sfb-grid">
        <button type="button" className="sfb-tile sfb-tile-blank" disabled={busy} onClick={() => onCreate(name || "Form", { blank: true })}>
          <b><PlusIcon />Blank</b><span>Name and email, to start</span>
        </button>
        {templates.map((t) => (
          <button key={t.slug} type="button" className="sfb-tile" disabled={busy} onClick={() => onCreate(name || title(t.slug), { template: t.slug })}>
            <b>{title(t.slug)}</b><span>{describe(t.def)}</span>
          </button>
        ))}
      </div>
    </>
  );
}

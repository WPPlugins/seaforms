/**
 * Who hears about a submission in Integrations: the owner's emails, Slack, Discord and Teams, and the
 * thank-you the visitor gets. What an alert says and when it's sent is one set of options for them all.
 */
import { addsUp, questionHeaders, slackMention, type FormDefinition, type LiveConfig } from "@seaforms/core";
import { useState, type ReactNode } from "react";
import type { Connection } from "../../api.ts";
import { fields } from "../../model.ts";
import { Segmented, Select, Setting, Text, TickList, Toggle } from "../controls.tsx";
import { WithAnswers } from "../Inspector.tsx";
import { ListInput } from "../ListInput.tsx";
import { plain } from "../words.ts";
import { Fold, SendWhen, UseHead, useLiveForm, withWhen, withWho, type Use } from "./parts.tsx";

export type Note = NonNullable<LiveConfig["notifications"]>[number];
export type EmailNote = Note & { channel: Extract<Note["channel"], { type: "email" }> };
export type Confirmation = NonNullable<LiveConfig["confirmations"]>[number];
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
/** An address as it's kept: a pasted "mailto:" link or <brackets> dropped. */
const cleanAddress = (raw: string) => raw.trim().replace(/^mailto:/i, "").replace(/^<(.*)>$/, "$1");
const addressProblem = (a: string) => (EMAIL.test(a) ? undefined : `“${a}” isn’t a whole email address. Write it like you@business.com.`);

/** The form's questions as a tick list, with the hidden ones where they're sent too. */
const ticks = (def: FormDefinition, hidden: boolean) => [
  ...questionHeaders(def).filter((q) => q.field.type !== "payment").map((q) => ({ id: q.key, label: plain(q.header) })),
  ...(hidden ? [...fields(def)].filter((f) => f.type === "hidden").map((f) => ({ id: f.key, label: `${plain(f.dataLabel || f.label || f.key)} (hidden)` })) : []),
];

/** What's picked but isn't in a list any more, so it can still be seen and taken out. */
export const leftOver = (def: FormDefinition, listed: readonly { id: string }[], picked: readonly string[]) => picked.filter((k) => !listed.some((x) => x.id === k)).map((k) => {
  const f = [...fields(def)].find((x) => x.key === k);
  return { id: k, label: f ? `${plain(f.dataLabel || f.label || f.key)} (${f.type === "hidden" ? "hidden" : "can’t be sent"})` : `“${k}” (not in the form any more)` };
});

/** Which answers are sent: all of them, questions added later too, or only the ones ticked. */
export function Includes({ value, onChange, none, hidden = false }: { value: "all" | string[]; onChange: (v: "all" | string[]) => void; /** What it means with none ticked. */ none: string; hidden?: boolean }) {
  const { def } = useLiveForm();
  const every = ticks(def, hidden), items = value === "all" ? every : [...every, ...leftOver(def, every, value)];
  const only = value !== "all";
  return (
    <Setting title="Includes" description={!only ? "Every answer, and any question you add later." : value.length ? "Only the answers you tick." : none} wide={only}>
      <div className="sfb-stack">
        <Segmented label="Answers it includes" value={only ? "some" : "all"} onChange={(v) => onChange(v === "all" ? "all" : items.map((x) => x.id))} options={[{ value: "all", label: "Every answer" }, { value: "some", label: "Only these" }]} />
        {only && <TickList label="Answers to include" items={items} value={value} onChange={onChange} />}
      </div>
    </Setting>
  );
}

const PRICE = { usual: "With every answer", on: "Always", off: "Never" } as const;
const PERSON = "person", NOBODY = "nobody";

/**
 * When an alert is sent and what it says, the same for an email and a chat message. `onChange` takes
 * why it can't be saved yet, if it can't (half a member ID).
 */
export function AlertOptions({ n, onChange }: { n: Note; onChange: (next: Note, ready?: string) => void }) {
  const { def, formName } = useLiveForm();
  const email = n.channel.type === "email";
  const set = (patch: Partial<Note>) => {
    const next = { ...n, ...patch } as Note;
    if (!next.title) delete next.title;
    if (next.includeSummary === undefined) delete next.includeSummary;
    onChange(next);
  };
  return (
    <>
      <SendWhen value={n.when} description={email ? "Like sales enquiries to sales@ and the rest to you." : "Like only the urgent ones."} onChange={(when) => onChange(withWhen(n, when))} />
      <Fold title="What it says" set={!!n.title || n.include !== "all" || n.includeSummary !== undefined || (n.channel.type === "slack" && !!n.channel.mention)}>
        <WithAnswers def={def} label={email ? "Subject" : "Heading"} value={n.title ?? ""} onChange={(title) => set({ title: title.trim() ? title : undefined })} setting={{ description: `Empty: “New submission: ${formName}”.` }} />
        <Includes value={n.include} none="None of the answers: it only says that someone sent the form." onChange={(include) => set({ include })} />
        {(addsUp(def) || n.includeSummary !== undefined) && (
          <Setting title="Include the price" description="Each line and the total.">
            <Select label="Include the price" value={n.includeSummary === undefined ? "usual" : n.includeSummary ? "on" : "off"} options={(["usual", "on", "off"] as const).map((v) => ({ value: v, label: PRICE[v] }))} onChange={(v) => set({ includeSummary: v === "usual" ? undefined : v === "on" })} />
          </Setting>
        )}
        {n.channel.type === "slack" && <Mentions value={n.channel.mention} onChange={(mention, ready) => {
          const { mention: _, ...channel } = n.channel as Extract<Note["channel"], { type: "slack" }>;
          onChange({ ...n, channel: mention ? { ...channel, mention } : channel }, ready);
        }} />}
      </Fold>
    </>
  );
}

/** Who a Slack alert calls: nobody, those online, the whole channel, or one person. */
function Mentions({ value, onChange }: { value: string | undefined; onChange: (mention: string | undefined, ready?: string) => void }) {
  const who = value?.trim().replace(/^@/, "") ?? "";
  const [person, setPerson] = useState(!!who && who !== "here" && who !== "channel");
  return (
    <>
      <Setting title="Mentions" description="Who Slack tells about it.">
        <Select label="Who it mentions" value={person ? PERSON : who || NOBODY} options={[{ value: NOBODY, label: "Nobody" }, { value: "here", label: "Everyone online" }, { value: "channel", label: "The whole channel" }, { value: PERSON, label: "A person" }]}
          onChange={(v) => { setPerson(v === PERSON); onChange(v === PERSON || v === NOBODY ? undefined : v); }} />
      </Setting>
      {person && (
        <Setting title="Their member ID" description="In Slack, open their profile, then the three dots, then Copy member ID.">
          <Text ariaLabel="Slack member ID" mono value={who === "here" || who === "channel" ? "" : who} placeholder="U012AB3CD" autoFocus={!who} onChange={(v) => {
            const id = v.trim();
            if (!id) return onChange(undefined);
            if (slackMention(id) && !/^@?(here|channel)$/.test(id)) return onChange(id);
            onChange(value, "A Slack member ID starts with U, like U012AB3CD. Copy it from their Slack profile.");
          }} />
        </Setting>
      )}
    </>
  );
}

const NO_REPLY = "__none";
/** Why an alert with nobody to email isn't saved. */
export const NO_ADDRESS = "Add an address to email, or stop emailing these.";

/** One of the owner's email alerts: who gets it, where replies go, and its options. */
export function OwnerEmail({ n, onChange, onRemove }: { n: EmailNote; onChange: (next: Note, ready?: string) => void; onRemove: () => void }) {
  const { def } = useLiveForm();
  const { to, replyToField } = n.channel;
  const emails = [...fields(def)].filter((f) => f.type === "email");
  const set = (patch: Partial<EmailNote["channel"]>, ready?: string) => {
    const channel = { ...n.channel, ...patch };
    if (!channel.replyToField) delete channel.replyToField;
    onChange({ ...n, channel }, ready);
  };
  return (
    <div className="sfb-owner" role="group" aria-label={`Email ${to.join(", ") || "someone"}`}>
      <Setting title="Send to" description="One or more addresses. New ones get a quick email to confirm.">
        <ListInput label="Send to" values={to} placeholder="you@business.com" clean={cleanAddress} problem={addressProblem} onChange={(next) => set({ to: next }, next.length ? undefined : NO_ADDRESS)} />
      </Setting>
      {(emails.length > 0 || replyToField) && (
        <Setting title="Replies go to" description="Where it goes when you press reply in your inbox.">
          <Select label="Reply goes to" value={replyToField ?? NO_REPLY} options={[...emails.map((f) => ({ value: f.key, label: `Them (${f.label || f.key})` })), { value: NO_REPLY, label: "Seaforms (no reply)" },
            ...(replyToField && !emails.some((f) => f.key === replyToField) ? [{ value: replyToField, label: "A question that’s gone", disabled: true }] : [])]} onChange={(k) => set({ replyToField: k === NO_REPLY ? undefined : k })} />
        </Setting>
      )}
      <AlertOptions n={n} onChange={onChange} />
      <div className="sfb-group-foot sfb-owner-foot"><button type="button" className="sfb-link sfb-link-danger" onClick={onRemove}>Stop emailing these</button></div>
    </div>
  );
}

export type ChatApp = "slack" | "discord" | "teams";
const CHATS: Record<ChatApp, string> = { slack: "Slack", discord: "Discord", teams: "Microsoft Teams" };
export const isChatApp = (p: string): p is ChatApp => p in CHATS;
/** An alert to a connected channel as it's first switched on: every submission, every answer. */
export const chatNote = (c: Connection, id: string): Note => ({ id, channel: c.provider === "slack" ? { type: "slack", connectionId: c.id, channel: c.name } : { type: c.provider as "discord" | "teams", connectionId: c.id }, include: "all" });

/** An alert to a connected channel. */
export function ChatRow({ c, n, use, onChange }: { c: Connection; n: Note | undefined; use: Use; onChange: (next: Note | null, ready?: string) => void }) {
  return (
    <>
      <UseHead use={use} logo={c.provider} title={c.name} description={withWho(CHATS[c.provider as ChatApp], c)} plan={`integration:${c.provider}`} label={`Send submissions to ${c.name}`} on={!!n} onToggle={(on) => onChange(on ? chatNote(c, `${c.provider}_${c.id.slice(-8).toLowerCase()}`) : null)} />
      {n && <div className="sfb-subsettings"><AlertOptions n={n} onChange={onChange} /></div>}
    </>
  );
}

/** The sender's own name, without what a name in an email can't hold. */
const senderName = (v: string) => v.replace(/[<>"\\]/g, "");

/** A thank-you as it's first switched on. */
export const thankYou = (def: FormDefinition, id: string): Confirmation => ({
  id, toField: [...fields(def)].find((f) => f.type === "email")!.key, subject: "Thanks for getting in touch", body: "We’ve got your message and we’ll be in touch soon.", includeAnswers: true, ...(addsUp(def) ? { includeSummary: true } : {}),
});

/** One thank-you email to the person who filled the form in. */
export function ThankYou({ c, use, businessName, ownerAddress, onChange }: { c: Confirmation | undefined; use: Use; businessName: string; /** Where replies go unless it says. */ ownerAddress: string | undefined; onChange: (next: Confirmation | null, ready?: string) => void }) {
  const { def } = useLiveForm();
  const emails = [...fields(def)].filter((f) => f.type === "email");
  const set = (patch: Partial<Confirmation>) => {
    const next = { ...c!, ...patch };
    for (const k of ["fromName", "replyTo", "includeAnswers", "includeSummary"] as const) if (!next[k]) delete next[k];
    onChange(next);
  };
  /** The email question it goes to isn't in the form any more. */
  const lost = !!c && !emails.some((f) => f.key === c.toField);
  const says = (text: ReactNode) => (use.count > 1 ? <>{text} Each one that fits is sent, so someone can get more than one.</> : text);
  return (
    <>
      <UseHead use={use} title="Send a thank-you" again="Another thank-you" label="Email the person who filled it in" on={!!c} onToggle={(on) => onChange(on ? thankYou(def, "visitor") : null)} />
      {c && (
        <>
          {(emails.length > 1 || (lost && emails.length > 0)) && <Setting title="To" description={lost ? "The question it went to isn’t in the form any more, so nobody gets it. Choose another." : "Which email question it goes to."}><Select label="Which email question" value={lost ? "" : c.toField} placeholder={lost ? "Choose a question" : undefined} options={emails.map((f) => ({ value: f.key, label: f.label || f.key }))} onChange={(toField) => set({ toField })} /></Setting>}
          <Setting title="From" description="The name they see. It comes from our address, so it always arrives."><Text value={c.fromName ?? ""} placeholder={businessName || "Your business"} maxLength={60} onChange={(v) => set({ fromName: senderName(v).trim() ? senderName(v) : undefined })} /></Setting>
          <Setting title="Replies go to" description={ownerAddress ? `Empty: ${ownerAddress}.` : "Where it goes when they press reply."}><Text value={c.replyTo ?? ""} placeholder={ownerAddress ?? "you@business.com"} onChange={(v) => {
            const replyTo = v.trim();
            if (!replyTo || EMAIL.test(replyTo)) set({ replyTo: replyTo || undefined });
            else onChange(c, "Check the address replies go to: it isn’t complete yet.");
          }} /></Setting>
          <WithAnswers def={def} label="Subject" value={c.subject} onChange={(subject) => subject.trim() && set({ subject })} setting={{}} />
          <WithAnswers def={def} label="Message" multiline value={c.body} onChange={(body) => body.trim() && set({ body })} setting={{ wide: true }} />
          <Setting title="Include their answers" description="A copy of what they sent, under the message."><Toggle label="Include a copy of their answers" on={!!c.includeAnswers} onChange={(v) => set({ includeAnswers: v || undefined })} /></Setting>
          {(addsUp(def) || c.includeSummary) && <Setting title="Include the price" description="Each line and the total, as the form showed them."><Toggle label="Include the price" on={!!c.includeSummary} onChange={(v) => set({ includeSummary: v || undefined })} /></Setting>}
          <SendWhen value={c.when} empty="Everyone who sends the form" description={says("Like a different thank-you for a quote and a question.")} onChange={(when) => onChange(withWhen(c, when))} />
        </>
      )}
    </>
  );
}

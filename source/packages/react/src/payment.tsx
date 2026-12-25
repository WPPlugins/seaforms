/**
 * The payment question (schema §5.7, §11.5): the amount due, and a box of fixed size where the
 * provider's own fields load (Stripe's Payment Element). Pure, like the rest of the markup: what to
 * show comes in `v.pay`, worked out by the interactive layer, which also mounts Stripe's fields into
 * the empty `payment-element` box (React never renders anything inside it).
 *
 * Nothing in it changes size by itself (§11.8): while Stripe's fields load, and until the visitor
 * first uses them, the box keeps its height, the test-mode note sits inside it and the messages lie
 * over it. Once the visitor clicks or tabs into the card fields the box fits them (Link's "save my
 * details", a bank's extra fields), a change the visitor caused, like a question opening.
 */
import { currencyOf, formatMoney, type Field, type FormDefinition } from "@seaforms/core";
import type { ReactNode } from "react";
import type { Part } from "./parts.ts";

export interface PayView {
  /** waiting: no JavaScript yet. unavailable: no payment account connected, or no keys. demo: a form that sends nothing (FormProps.demo). preview: the builder's. */
  state: "waiting" | "loading" | "ready" | "failed" | "unavailable" | "demo" | "preview";
  testMode: boolean;
  /** The visitor has used Stripe's fields: the box fits them from now on, rather than scrolling. */
  open?: boolean;
}

type PaymentField = Extract<Field, { type: "payment" }>;
const LOADING: PayView = { state: "loading", testMode: false };
const nbsp = " ";

interface Ctx {
  def: FormDefinition;
  /** `<form id>-<key>`, with the copy's own suffix between on a page that has the form twice. */
  id: string;
  part: (p: Part) => { "data-sf": Part; className?: string };
  pay?: PayView | undefined;
  /** What will be charged, minor units (Stripe's minimum applied), or 0. */
  due: number;
  /** Say the amount here: left out when the Pay button already says it ("Pay {total}"), so it isn't said three times. */
  amountLine: boolean;
}

export function PaymentInput({ f, c }: { f: PaymentField; c: Ctx }): ReactNode {
  const cur = currencyOf(c.def);
  // The same first picture with or without JavaScript (nothing changes when it arrives, §11.1): it
  // says it's loading. Without JavaScript the page's no-script styles swap in the note that says why it can't.
  const p = c.pay ?? LOADING;
  const state = p.state;
  const amount = c.due > 0 ? formatMoney(c.due, cur, c.def.locale) : "";
  const note = state === "loading" ? "Loading secure payment…"
    : state === "failed" ? "The payment fields didn't load."
    : state === "unavailable" ? "This form can't take payments right now. Try again later."
    : state === "demo" ? "Card fields from your Stripe account show here. This is a demo: nothing is charged."
    : state === "preview" ? "Card fields from your Stripe account show here."
    : c.due <= 0 ? "Nothing to pay." : "";
  return (
    <div {...c.part("payment")} data-state={state} {...(c.due <= 0 ? { "data-due": "none" } : {})} {...(p.open && state === "ready" ? { "data-open": "" } : {})}>
      {c.amountLine && <p {...c.part("payment-amount")} aria-live="polite">{amount ? <>Due now: <strong>{amount}</strong></> : nbsp}</p>}
      <div {...c.part("payment-box")}>
        {p.testMode && <p {...c.part("payment-test-banner")}>Test mode: no real money moves. Use card 4242 4242 4242 4242, any future date and any CVC.</p>}
        <div {...c.part("payment-element")} id={`sf-pay-${c.id}`} />
        <p {...c.part("payment-note")} aria-live="polite" {...(!note ? { hidden: true } : {})}>
          <span data-sf-js="">{note || nbsp}</span>
          <span data-sf-nojs="">Paying needs JavaScript. If it's off in this browser, turn it on to pay here.</span>
          {state === "failed" && <>{" "}<button type="button" {...c.part("payment-retry")}>Try again</button></>}
        </p>
      </div>
    </div>
  );
}

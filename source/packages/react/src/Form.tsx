"use client";
/**
 * <Form schema={contact} />: a Seaforms form, rendered on the server as real HTML (schema §10.4),
 * styled by your site (§15), and brought to life in the browser (§11). The form is `FormBody`
 * (form-body.tsx); this is it with Stripe.js loaded from Stripe when a visitor nears a payment, and
 * Cloudflare Turnstile as its human check (turnstile.tsx).
 */
import { FormBody, type FormProps } from "./form-body.tsx";
import { loadStripeJs } from "./stripe-js.ts";
import { turnstile } from "./turnstile.tsx";

export { DEFAULT_API, prepareDefinition, SUPPORTED_FEATURES, unsupportedFeatures } from "./definition.ts";
export type { FormProps, StepChange, StepErrors, Submitted } from "./form-body.tsx";

export function Form(props: FormProps) {
  return <FormBody {...props} loadStripe={loadStripeJs} humanCheck={turnstile} />;
}

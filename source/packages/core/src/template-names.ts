/** The 16 site templates' names as people read them, by slug (fixtures/templates): New form's cards, and the draft a kept template becomes. */
export const TEMPLATE_NAMES: Readonly<Record<string, string>> = {
  "contact": "Contact",
  "lead-qualifier": "Lead qualifier",
  "project-enquiry": "Project enquiry",
  "demo-request": "Demo request",
  "service-quote": "Service quote",
  "consultation-booking": "Consultation booking",
  "event-tickets": "Event tickets",
  "custom-order": "Custom order",
  "wedding-photography": "Wedding photography",
  "workshop-registration": "Workshop registration",
  "newsletter-signup": "Newsletter sign-up",
  "beta-waitlist": "Beta waitlist",
  "job-application": "Job application",
  "bug-report": "Bug report",
  "client-onboarding": "Client onboarding",
  "website-brief": "Website brief",
};

/** A template's name, or null for anything that isn't one of ours (a slug from a link). */
export const templateName = (slug: string | null | undefined): string | null =>
  slug && Object.hasOwn(TEMPLATE_NAMES, slug) ? TEMPLATE_NAMES[slug]! : null;

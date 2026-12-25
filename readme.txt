=== Seaforms ===
Contributors: seaforms
Tags: forms, contact form, multi-step form, payments, booking
Requires at least: 6.6
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 0.1.6
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Forms drawn right into your pages, in your theme's own look: steps, logic, payments and bookings.

== Description ==

Seaforms puts forms on your pages as part of the page itself. They take your theme's fonts and colours, show up before any script loads, and don't make the page jump.

* Build in a builder that looks like WordPress: steps, questions, show-when and required-when logic.
* Put a form on a page with the Seaforms block, or anywhere with a shortcode.
* Submissions arrive in your Seaforms account, and you choose who's emailed.
* Take payments with your own Stripe account (no transaction fees from us), and bookings with Cal.com or Calendly.
* Spam protection, and forms that keep working when JavaScript is off.

You need a free Seaforms account. Paid plans add more forms, sites and features.

== Installation ==

1. Install and activate the plugin.
2. Open **Seaforms** in your dashboard and sign in (or make a free account).
3. Make a form, then add it to a page with the Seaforms block, or copy its shortcode.

== Frequently Asked Questions ==

= Does it work with my theme? =

Yes. The form takes its font and colours from where you place it, and its own styles stop at the form's edge, so your theme's styles for other inputs don't change it.

= Does it work with page caching? =

Yes. When you update a form, Seaforms clears the page caches of WP Rocket, W3 Total Cache, WP Super Cache, LiteSpeed Cache, WP Fastest Cache and SiteGround Optimizer.

= Is there a "Powered by" link? =

Only if you turn it on. It's off unless you choose it.

= Where is the source code for the scripts in build/? =

In the plugin itself: the `source` folder has the readable source of every minified file in `build/`, and the build that makes them (`source/README.md` says how to run it; it makes the same files).

== External services ==

This plugin uses Seaforms' own services to build forms and receive what people send:

* The builder in your dashboard ships with the plugin. When you sign in, build and publish a form, your site's server talks to api.seaforms.io for you. Your Seaforms sign-in is kept on your site, encrypted, for your WordPress user only. It works for this site's forms only, and anyone who controls the site can use it there.
* A picture you add to a form is kept by Seaforms, and your pages load it from files.seaforms.io, as they would any picture on another site.
* Each form on your pages sends its answers to api.seaforms.io (and files to files.seaforms.io) when a visitor sends it. A booking question asks api.seaforms.io for free times. A payment question loads Stripe's own card fields from js.stripe.com (Stripe's terms: https://stripe.com/legal, privacy: https://stripe.com/privacy). If the form's spam protection includes a human check, it runs in a frame from forms.seaforms.io that loads Cloudflare Turnstile from challenges.cloudflare.com (Cloudflare's terms: https://www.cloudflare.com/website-terms/, privacy: https://www.cloudflare.com/privacypolicy/).

Nothing is sent until you sign in and place a form, or a visitor sends one. Terms: https://seaforms.io/terms. Privacy: https://seaforms.io/privacy.

== Screenshots ==

1. Forms that wear your fonts, colours and buttons, whatever your theme looks like.
2. Your form right in the block editor, drawn in your theme's look.
3. Ask for a change and watch your form update.
4. See every path through your form, and who sees which step.
5. Quotes that add up as you go, bookings, one question at a time, event sign-ups.

== Changelog ==

= 0.1.6 =
* Forms are checked against what Seaforms draws when they're saved and again whenever they're shown, so a page only ever shows a Seaforms form.

= 0.1.5 =
* Every part of a form can be set in the editor: pictures, groups, checks, messages in your own words, price rules and calculations.
* Rules can mix all and any, say when not to, and read the price.
* Choose which submissions each email, app and calendar gets.
* Tag people in Mailchimp or Kit by what they picked.
* Test mode for one form's payments is a switch.

= 0.1.4 =
* Continue moves on within three seconds, even when an email address can't be checked.
* Paying is no longer marked as optional.

= 0.1.3 =
* Adding a form to a page never changes the colours of a form already there.
* The menu for adding a question shows every kind at once.

= 0.1.2 =
* Review answers lists what the visitor answered, with Edit beside each one.
* Forms hold still while the page loads, even when an answer is typed straight away.
* The current step's name is easy to read on dark themes.
* Each site has a region, so new forms start with the right currency, dates and tax name.
* Many fixes in the builder and in sending.

= 0.1.1 =
* Your Seaforms sign-in on a WordPress site now works for that site only, and the approval page names the WordPress user who asked.

= 0.1.0 =
* First release: the block, the shortcode, the Seaforms admin page and the builder.

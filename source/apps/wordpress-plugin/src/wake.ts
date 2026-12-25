/** Seaforms on a WordPress page: wakes every form the block or shortcode printed, with Turnstile as its human check. */
import { turnstile } from "@seaforms/react/turnstile";
import { wakeForms } from "@seaforms/react/wake";
import { restoreNoscript } from "./noscript.ts";

restoreNoscript(document);
wakeForms({ humanCheck: turnstile });

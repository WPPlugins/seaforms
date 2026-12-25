import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Our Tailwind is prefixed (`sf:` classes, src/ui/tailwind.css): told the prefix, tailwind-merge
// merges `sf:` classes and passes everything else (sfb-button, a host's own classes) through as is.
const merge = extendTailwindMerge({ prefix: "sf" });

/** shadcn's class helper (the `utils` alias in components.json). */
export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}

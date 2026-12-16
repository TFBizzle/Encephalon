/**
 * The one line that tells the first mate and every crewmate what the app is called on screen in Encephalon's
 * builds, where the message compiler swaps the name (`product-name.json`, `scripts/product-name.ts`). Prompts and
 * runbooks keep Kun's text, so without it a model would say Infinitary to a person reading Encephalon, and
 * would rename the plumbing names that keep infinitary: the task commands, the tools and the project folder.
 * The app's own data folders, command and bundle are Encephalon's, so the line must not claim them.
 */
// i18n-exempt: served to a model
export const PRODUCT_NAMING_LINE =
  "On screen this app is called Encephalon; the infinitary-*-axi commands, the mcp__infinitary__ tools and the .infinitary/ project folder keep their infinitary names.";

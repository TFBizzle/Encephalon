/**
 * The one line that tells the first mate and every crewmate what the app is called on screen in Encephalon's
 * builds, where the message compiler swaps the name (`product-name.json`, `scripts/product-name.ts`). Prompts and
 * runbooks keep Kun's text, so without it a model would say Infinitary to a person reading Encephalon, and
 * would rename the commands, tools and folders that keep their infinitary names.
 */
// i18n-exempt: served to a model
export const PRODUCT_NAMING_LINE =
  "On screen this app is called Encephalon; commands, tools and folders keep their infinitary names.";

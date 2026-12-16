import { join, resolve } from "node:path";
import type { Plugin } from "vite";
import { compileCatalogs, readCatalogs } from "./generate-messages.ts";
import { readProductName } from "./product-name.ts";

/** The environment setting that turns the product name on in a build; `package:mac` and `dist:mac` set it. */
export const ENCEPHALON_WORDS = "ENCEPHALON_WORDS";

/**
 * A Vite plugin that serves a build the compiled messages with the product name swapped in (`product-name.json`).
 * The compiled modules on disk always carry Kun's words, so the unit tests, the journeys' build, the typecheck and
 * the phone's generated bundles read Kun's English; only a build run with ENCEPHALON_WORDS=1, which is how the
 * app people install is made, says Encephalon. It serves the text in place, so no file is written and no import
 * changes. Without the rule file or the setting it does nothing.
 */
export function encephalonWords(root: string, env: Record<string, string | undefined> = process.env): Plugin {
  const rule = env[ENCEPHALON_WORDS] === "1" ? readProductName(root) : undefined;
  const served = new Map<string, string>();
  if (rule) {
    const named = compileCatalogs(readCatalogs(root), undefined, undefined, rule);
    served.set(resolve(root, "src/shared/i18n/messages.generated.ts"), named.output);
    for (const [path, text] of Object.entries(named.panels)) served.set(resolve(join(root, path)), text);
  }
  return {
    name: "encephalon-words",
    enforce: "pre",
    load: (id) => served.get(id.split("?")[0] ?? id),
  };
}

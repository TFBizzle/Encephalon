import { resolve } from "node:path";
import { normalizePath, type Plugin } from "vite";
import { compileCatalogs, COMPILED_PATH, readCatalogs } from "./generate-messages.ts";
import { readProductName } from "./product-name.ts";

/** The environment setting that turns the product name on in a build. */
export const ENCEPHALON_WORDS = "ENCEPHALON_WORDS";

/**
 * A Vite plugin that serves the desktop's compiled messages with the product name swapped in (`product-name.json`).
 * The compiled modules on disk always carry Kun's words, so the unit tests, the journeys' build, the typecheck and
 * the phone's generated bundles read Kun's English; only a build run with ENCEPHALON_WORDS=1 says Encephalon.
 * The installer scripts that make the app people install set it (`package:mac`, `dist:mac`); every other build of
 * an installer, release or package sets it too (docs/encephalon/3-infrastructure.md, "Builds and checks"), and the
 * journeys' `pnpm build` leaves it off. The text is served in place, so no file is written and no import changes.
 * Without the rule file or the setting it does nothing; with both, a build marked `required` (the app's main, preload and renderer builds, which all load it) that never loads the module fails, so a
 * path that did not match cannot ship Kun's words unnoticed. Vite hands ids with forward slashes on every system, so
 * the key is normalized the same way.
 * The app's own panels are compiled from the module on disk outside Vite; no panel message names the product, and
 * `tests/product-name.test.ts` fails if one starts to.
 */
export function encephalonWords(
  root: string,
  options: { required?: boolean; env?: Record<string, string | undefined> } = {},
): Plugin {
  const { required = false, env = process.env } = options;
  const rule = env[ENCEPHALON_WORDS] === "1" ? readProductName(root) : undefined;
  const key = normalizePath(resolve(root, COMPILED_PATH));
  const text = rule ? compileCatalogs(readCatalogs(root), undefined, undefined, rule).output : undefined;
  let served = false;
  return {
    name: "encephalon-words",
    enforce: "pre",
    load(id) {
      if (text === undefined || normalizePath(id.split("?")[0] ?? id) !== key) return undefined;
      served = true;
      return text;
    },
    buildEnd() {
      if (required && text !== undefined && !served) this.error(`${ENCEPHALON_WORDS}=1 is set but ${COMPILED_PATH} was never loaded`);
    },
  };
}

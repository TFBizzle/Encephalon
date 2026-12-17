import { dirname, resolve } from "node:path";
import { normalizePath, type Plugin } from "vite";
import { compileCatalogs, COMPILED_PATH, readCatalogs, translationFile } from "./generate-messages.ts";
import { readProductName } from "./product-name.ts";

/** The environment setting that turns the product name on in a build. */
export const ENCEPHALON_WORDS = "ENCEPHALON_WORDS";

/**
 * A Vite plugin that serves the desktop's compiled messages with the product name swapped in (`product-name.json`),
 * and swaps the page's own title the same way.
 * The compiled modules on disk always carry Kun's words, so the unit tests, the journeys' build, the typecheck and
 * the phone's generated bundles read Kun's English; only a build run with ENCEPHALON_WORDS=1 says Encephalon.
 * `package:mac`, `dist:mac` and the build steps of linux-packages.yml and windows.yml set it; a release's Mac build
 * must set it too (docs/encephalon/3-infrastructure.md, "Builds"), and the journeys' `pnpm build` leaves it off. The text is served
 * in place, so no file is written and no import changes. Each language's own module, which a process loads once it
 * speaks that language, is served the same way, so no language says Infinitary in a build.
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
  const compiled = rule ? compileCatalogs(readCatalogs(root), undefined, undefined, rule) : undefined;
  const text = compiled?.output;
  const translations = new Map(
    Object.entries(compiled?.translations ?? {}).map(([tag, module]) => [
      normalizePath(resolve(root, dirname(COMPILED_PATH), translationFile(tag))),
      module,
    ]),
  );
  let served = false;
  return {
    name: "encephalon-words",
    enforce: "pre",
    transformIndexHtml(html) {
      if (!rule) return html;
      return html.replace(`<title>${rule.from}</title>`, `<title>${rule.to}</title>`);
    },
    load(id) {
      if (text === undefined) return undefined;
      const file = normalizePath(id.split("?")[0] ?? id);
      if (file !== key) return translations.get(file);
      served = true;
      return text;
    },
    buildEnd() {
      if (required && text !== undefined && !served) this.error(`${ENCEPHALON_WORDS}=1 is set but ${COMPILED_PATH} was never loaded`);
    },
  };
}

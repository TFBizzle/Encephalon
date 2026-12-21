import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { ModuleKind, transpileModule } from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { ENCEPHALON_WORDS, encephalonWords } from "../scripts/encephalon-words";
import {
  COMPILED_PATH,
  compileCatalogs,
  PHONE_INFO_PLIST,
  readCatalogs,
  translationFile,
} from "../scripts/generate-messages";
import {
  KOREAN_AFTER_CONSONANT,
  PRODUCT_NAME_FILE,
  type ProductName,
  readProductName,
} from "../scripts/product-name";
import { inLanguage } from "../src/shared/i18n/current";
import { loadLanguage } from "../src/shared/i18n/load";
import { INBOX_WORDS } from "../src/shared/integrations";

// Source: docs/encephalon/4-conversion-and-interface.md, section D, decided 2026-12-09 (option 2): Kun's catalogs
// stay untouched and the compiler swaps the product name for the desktop only. Its open fact was that the swap
// never changes a link, Kun's project names, quoted history or a name the system reads, and that lowercase
// infinitary stays. The captain's choice on 2026-12-15 (card words-tests-choice): Kun's tests keep Kun's words and
// only the build the app is made from says Encephalon.
const rule = readProductName() as ProductName;
const sources = readCatalogs();
const infoPlist = readFileSync(PHONE_INFO_PLIST, "utf8");
const plain = compileCatalogs(sources, infoPlist);
const named = compileCatalogs(sources, infoPlist, undefined, rule);
const rewordedIds = Object.keys(rule.reword);

/** A compiled module cut into its message functions, by the message's name. */
function functionsOf(output: string): Map<string, string> {
  const cut = output.split(/^export function /m).slice(1);
  return new Map(cut.map((text) => [text.slice(0, text.indexOf("(")), text]));
}
const plainFunctions = functionsOf(plain.inline);
const namedFunctions = functionsOf(named.inline);

const links = (text: string) =>
  text.match(/https?:\/\/[^\s`"'<>)]+|\.infinitary\/[^\s`"'<>)]*/g) ?? [];
// The compiled text writes ar-XB's direction marks as the escape \u202e, which runs into a name as a letter would.
const swapped = (text: string) =>
  text.replaceAll(/\bInfinitary\b|(?<=\\u202[a-e])Infinitary\b/g, "Encephalon");
// The accented pseudo-language is made from the renamed English, so its letters differ from a swap of its text.
const PSEUDO_NAME = "Îñƒîñîţáŕý";
const PSEUDO_RENAMED = "Éñçéþĥáļöñ";
// Korean words join a particle to the name by its last sound, so a swap changes them too (see the Korean test).
const withoutPseudoOrKorean = (text: string) =>
  text
    .split("\n")
    .filter(
      (line) =>
        !/[가-힣]/.test(line) && !line.includes(PSEUDO_NAME) && !line.includes(PSEUDO_RENAMED),
    )
    .join("\n");
const KOREAN_PARTICLES = "가를는로와라";

const served = (root: string, env: Record<string, string>, id: string) =>
  (encephalonWords(root, { env }).load as (id: string) => string | undefined)(id);

describe("the product name rule on the compiled messages", () => {
  const tempFolders: string[] = [];
  afterEach(() => {
    for (const folder of tempFolders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });
  const tempFolder = () => {
    const folder = mkdtempSync(join(tmpdir(), "product-name-"));
    tempFolders.push(folder);
    return folder;
  };

  it("is on in this checkout and names Encephalon", () => {
    expect(rule).toMatchObject({ from: "Infinitary", to: "Encephalon" });
    expect(Object.keys(sources).sort()).toEqual([
      "ar",
      "de",
      "en",
      "es",
      "fr",
      "ja",
      "ko",
      "pl",
      "pt-BR",
      "ru",
      "vi",
      "zh-Hans",
      "zh-Hant",
    ]);
  });

  it("changes every message's whole word Infinitary, and nothing else, but for the messages it keeps or rewords", () => {
    expect(plain.inline).not.toContain("Encephalon");
    const changed: string[] = [];
    for (const [id, before] of plainFunctions) {
      const after = namedFunctions.get(id) ?? "";
      if (rewordedIds.includes(id)) continue;
      if (rule.keep.includes(id)) {
        expect(after).toBe(before);
        continue;
      }
      expect(withoutPseudoOrKorean(after), id).toBe(swapped(withoutPseudoOrKorean(before)));
      expect(after, id).not.toContain(PSEUDO_NAME);
      if (after !== before) changed.push(id);
    }
    expect(plainFunctions.size).toBe(namedFunctions.size);
    expect(changed.length).toBeGreaterThan(300);
  });

  it("keeps lowercase infinitary, as a command or an account, exactly where it was", () => {
    const lowercase = (text: string) => text.match(/infinitary/g)?.length ?? 0;
    expect(lowercase(plain.inline)).toBeGreaterThan(20);
    expect(lowercase(named.inline)).toBe(lowercase(plain.inline));
  });

  it("changes no link, no .infinitary folder and no message's own name", () => {
    expect(links(named.inline)).toEqual(links(plain.inline));
    expect(links(plain.inline).length).toBeGreaterThan(50);
    expect([...namedFunctions.keys()]).toEqual([...plainFunctions.keys()]);
    expect(named.inline).toContain("refuseInfinitaryCouldNotConfirmHowThisCopy");
  });

  it("brands the Settings command heading and switch in every language while ordinary catalogs keep their words (ENCE-129)", async () => {
    const expected: Record<string, string> = {
      ar: "أمر Infinitary",
      de: "Infinitary-Befehl",
      en: "Infinitary command",
      es: "Comando de Infinitary",
      fr: "Commande Infinitary",
      ja: "Infinitary コマンド",
      ko: "Infinitary 명령",
      pl: "Polecenie Infinitary",
      "pt-BR": "Comando do Infinitary",
      ru: "Команда Infinitary",
      vi: "Lệnh Infinitary",
      "zh-Hans": "Infinitary 命令",
      "zh-Hant": "Infinitary 指令",
    };
    const invoke = (functions: Map<string, string>, language: string): string => {
      const source = `export function ${functions.get("settingsIntegrationsCommandTitle")}`;
      const js = transpileModule(source, {
        compilerOptions: { module: ModuleKind.CommonJS },
      }).outputText;
      const exports: { settingsIntegrationsCommandTitle?: () => string } = {};
      runInNewContext(js, { exports, currentLanguage: () => language });
      return exports.settingsIntegrationsCommandTitle?.() ?? "";
    };
    for (const [language, words] of Object.entries(expected)) {
      expect(invoke(plainFunctions, language), language).toBe(words);
      expect(invoke(namedFunctions, language), language).toBe(
        words.replace("Infinitary", "Encephalon"),
      );
      await loadLanguage(language);
      expect(
        inLanguage(language, () => INBOX_WORDS.title),
        language,
      ).toBe(words);
      expect(
        inLanguage(language, () => INBOX_WORDS.toggle),
        language,
      ).toBe(words);
    }
  });

  it("puts the particle after the name that Encephalon's ending takes in Korean", () => {
    const attached = new RegExp(`Infinitary(?:[${KOREAN_PARTICLES}]|예요)`, "g");
    const ordinary = (functions: Map<string, string>) =>
      [...functions]
        .filter(([id]) => !rewordedIds.includes(id) && !rule.keep.includes(id))
        .map(([, text]) => text)
        .join("\n");
    const attachedCount = ordinary(plainFunctions).match(attached)?.length;
    expect(attachedCount).toBeGreaterThan(200);
    expect(ordinary(namedFunctions)).not.toMatch(
      new RegExp(`Encephalon(?:[${KOREAN_PARTICLES}]|예요)`),
    );
    expect(
      ordinary(namedFunctions).match(/Encephalon(이에요|이라|이|을|은|으로|과)/g)?.length,
    ).toBe(attachedCount);
    // Typed from the catalog's Korean "… Infinitary는 작업을 보내지 않았어요." line.
    expect(plainFunctions.get("accountsAntigravityModelUnconfirmed")).toContain("Infinitary는");
    expect(namedFunctions.get("accountsAntigravityModelUnconfirmed")).toContain("Encephalon은");
  });

  it("fails when a Korean catalog attaches a particle to the name that the swap neither handles nor knows to be neutral", () => {
    const NEUTRAL = ["의", "에", "에서", "처럼", "만"];
    const handled = Object.keys(KOREAN_AFTER_CONSONANT);
    const after = new Set<string>();
    for (const match of (sources.ko ?? "").matchAll(/Infinitary([가-힣]+)/g))
      after.add(match[1] as string);
    const unknown = [...after].filter(
      (word) =>
        !NEUTRAL.some((particle) => word.startsWith(particle)) &&
        !handled.some((particle) => word.startsWith(particle)),
    );
    expect(unknown).toEqual([]);
  });

  it("leaves no panel message naming the product, since panels are compiled outside the rename", () => {
    expect(Object.keys(plain.panels).length).toBeGreaterThan(0);
    for (const [path, text] of Object.entries(plain.panels))
      expect(text, path).not.toMatch(/\bInfinitary\b/);
  });

  it("words the update check as true while the release feed receives nothing, in every language (D4)", () => {
    expect(plain.inline).toContain("Infinitary Labs");
    expect(named.inline).not.toContain("Labs");
    const update = namedFunctions.get("settingsSharingUpdateCheck") ?? "";
    for (const tag of Object.keys(sources)) {
      const words = rule.reword.settingsSharingUpdateCheck?.words[tag] ?? "";
      expect(words, tag).not.toMatch(/Labs|TFBizzle|counted/);
      expect(update, tag).toContain(`return \`${words.replaceAll("Infinitary", "Encephalon")}\``);
    }
    expect(update).toContain(
      "return `Whatever Diagnostics says, the update check sends nothing about this computer while Encephalon has no update feed.`",
    );
  });

  it("refuses a reworded line with no words for a language, or written against English that changed", () => {
    const base = rule.reword.settingsSharingUpdateCheck;
    const without = {
      ...rule,
      reword: { settingsSharingUpdateCheck: { ...base, words: { en: "Words" } } },
    } as ProductName;
    expect(() => compileCatalogs(sources, infoPlist, undefined, without)).toThrow(
      /needs its words in ar/,
    );
    const stale = {
      ...rule,
      reword: { settingsSharingUpdateCheck: { ...base, against: "An older line." } },
    } as ProductName;
    expect(() => compileCatalogs(sources, infoPlist, undefined, stale)).toThrow(
      /changed in English/,
    );
  });

  it("checks the renamed words as a catalog is checked, so a rule that adds a blank is refused", () => {
    expect(named.problems).toEqual([]);
    // A message that fills a {name}: words written with no blank for it are a problem in every language.
    const catalog = JSON.parse(sources.en ?? "{}") as Record<string, unknown>;
    const id = Object.keys(catalog).find(
      (key) =>
        typeof catalog[key] === "string" && /^[^{}]*\{\w+\}[^{}]*$/.test(catalog[key] as string),
    ) as string;
    const words = Object.fromEntries(
      Object.keys(sources).map((tag) => [tag, "Words with no blank"]),
    );
    const bad = {
      ...rule,
      reword: { [id]: { against: catalog[id] as string, words } },
    } as ProductName;
    const problems = compileCatalogs(sources, infoPlist, undefined, bad).problems;
    expect(problems.length).toBeGreaterThan(0);
  });

  it("leaves the phone's files and the parity facts as Kun words them", () => {
    expect(named.phone).toEqual(plain.phone);
    expect(named.facts).toEqual(plain.facts);
    expect(JSON.stringify(named.phone)).not.toContain("Encephalon");
  });

  it("leaves the module on disk, which tests and the phone's bundles read, in Kun's words", () => {
    expect(readFileSync(COMPILED_PATH, "utf8")).not.toContain("Encephalon");
    for (const bundle of [
      "ios/Infinitary/InfinitaryApp/CardAssets/CardHost.generated.js",
      "ios/Infinitary/InfinitaryApp/CardAssets/PanelHost.generated.js",
      "ios/Infinitary/InfinitaryApp/SettingsWords.generated.js",
    ])
      expect(readFileSync(bundle, "utf8"), bundle).not.toContain("Encephalon");
  });

  it("serves a build the renamed module only when ENCEPHALON_WORDS is 1 and the rule file exists", () => {
    const root = resolve(".");
    const id = resolve(root, COMPILED_PATH);
    expect(served(root, {}, id)).toBeUndefined();
    const renamedModule = served(root, { [ENCEPHALON_WORDS]: "1" }, id);
    expect(renamedModule).toBe(named.output);
    // A language's own module loads on its own once a process speaks that language (docs/i18n.md, "The catalog").
    const german = resolve(root, dirname(COMPILED_PATH), translationFile("de"));
    expect(served(root, {}, german)).toBeUndefined();
    expect(named.translations.de).toContain("Encephalon");
    expect(plain.translations.de).not.toContain("Encephalon");
    expect(served(root, { [ENCEPHALON_WORDS]: "1" }, german)).toBe(named.translations.de);
    const bare = tempFolder();
    expect(served(bare, { [ENCEPHALON_WORDS]: "1" }, id)).toBeUndefined();
  });

  it("supplies the initial page title only to branded builds (ENCE-129)", () => {
    const html = readFileSync("src/renderer/index.html", "utf8");
    const transform = (env: Record<string, string>) =>
      (encephalonWords(resolve("."), { env }).transformIndexHtml as (html: string) => string)(html);
    expect(transform({})).toBe(html);
    expect(transform({ [ENCEPHALON_WORDS]: "1" })).toContain("<title>Encephalon</title>");
    expect(transform({ [ENCEPHALON_WORDS]: "1" })).not.toContain("<title>Infinitary</title>");
  });

  it("fails a required build that never loaded the module, and one that did load it passes", () => {
    const end = (required: boolean, load: boolean) => {
      const plugin = encephalonWords(resolve("."), { required, env: { [ENCEPHALON_WORDS]: "1" } });
      if (load) (plugin.load as (id: string) => string | undefined)(resolve(COMPILED_PATH));
      const error = (message: string) => {
        throw new Error(message);
      };
      (plugin.buildEnd as (this: { error: typeof error }) => void).call({ error });
    };
    expect(() => end(true, false)).toThrow(/was never loaded/);
    expect(() => end(true, true)).not.toThrow();
    expect(() => end(false, false)).not.toThrow();
  });

  it("reads no rule where the file is absent, as in Kun's own builds", () => {
    const folder = tempFolder();
    expect(readProductName(folder)).toBeUndefined();
    writeFileSync(join(folder, PRODUCT_NAME_FILE), JSON.stringify({ from: "A", to: "B" }));
    expect(readProductName(folder)).toEqual({ from: "A", to: "B", keep: [], reword: {} });
  });
});

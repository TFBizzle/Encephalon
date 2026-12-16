import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { compileCatalogs, PHONE_INFO_PLIST, readCatalogs } from "../scripts/generate-messages";
import { PRODUCT_NAME_FILE, readProductName } from "../scripts/product-name";

// Source: docs/encephalon/4-conversion-and-interface.md, section D, decided 2026-12-09 (option 2): Kun's catalogs
// stay untouched and the compiler swaps the product name for the desktop only. Its open fact was that the swap
// never changes a link, Kun's project names, quoted history or a name the system reads, and that D7's two
// lowercase messages stay right.
const rule = readProductName();
const sources = readCatalogs();
const infoPlist = readFileSync(PHONE_INFO_PLIST, "utf8");
const plain = compileCatalogs(sources, infoPlist);
const named = compileCatalogs(sources, infoPlist, undefined, rule);

/** A compiled module cut into its message functions, by the message's name. */
function functionsOf(output: string): Map<string, string> {
  const cut = output.split(/^export function /m).slice(1);
  return new Map(cut.map((text) => [text.slice(0, text.indexOf("(")), text]));
}
const plainFunctions = functionsOf(plain.output);
const namedFunctions = functionsOf(named.output);

const links = (text: string) =>
  text.match(/https?:\/\/[^\s`"'<>)]+|\.infinitary\/[^\s`"'<>)]*/g) ?? [];
// The compiled text writes ar-XB's direction marks as the escape \u202e, which runs into a name as a letter would.
const swapped = (text: string) =>
  text.replaceAll(/\bInfinitary\b|(?<=\\u202[a-e])Infinitary\b/g, "Encephalon");
// The accented pseudo-language is made from the renamed English, so its letters differ from a swap of its text.
const PSEUDO_NAME = "Îñƒîñîţáŕý";
const PSEUDO_RENAMED = "Éñçéþĥáļöñ";
const withoutPseudoName = (text: string) =>
  text
    .split("\n")
    .filter((line) => !line.includes(PSEUDO_NAME) && !line.includes(PSEUDO_RENAMED))
    .join("\n");

describe("the product name rule on the compiled messages", () => {
  const tempFolders: string[] = [];
  afterEach(() => {
    for (const folder of tempFolders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });

  it("is on in this checkout and names Encephalon", () => {
    expect(rule).toMatchObject({ from: "Infinitary", to: "Encephalon" });
  });

  it("leaves Kun's own message check passing in every catalog language", () => {
    expect(Object.keys(sources).sort()).toEqual([
      "ar",
      "de",
      "en",
      "es",
      "fr",
      "ja",
      "ko",
      "pt-BR",
      "vi",
      "zh-Hans",
      "zh-Hant",
    ]);
    expect(plain.problems).toEqual([]);
    expect(named.problems).toEqual([]);
  });

  it("changes every message's whole word Infinitary, and nothing else, but for the messages it keeps or rewords", () => {
    expect(plain.output).not.toContain("Encephalon");
    const changed: string[] = [];
    for (const [id, before] of plainFunctions) {
      const after = namedFunctions.get(id) ?? "";
      if (Object.keys(rule?.reword ?? {}).includes(id)) continue;
      if (rule?.keep.includes(id)) {
        expect(after).toBe(before);
        continue;
      }
      expect(withoutPseudoName(after), id).toBe(swapped(withoutPseudoName(before)));
      expect(after, id).not.toContain(PSEUDO_NAME);
      if (after !== before) changed.push(id);
    }
    expect(plainFunctions.size).toBe(namedFunctions.size);
    expect(changed.length).toBeGreaterThan(300);
  });

  it("keeps lowercase infinitary as a command or an account, in every language (D7)", () => {
    for (const id of ["shellGateCommandsMac", "devicesHomeAccountAsk"]) {
      expect(namedFunctions.get(id), id).toBe(plainFunctions.get(id));
      expect(namedFunctions.get(id), id).toContain("infinitary");
      expect(namedFunctions.get(id), id).not.toContain("Encephalon");
    }
  });

  it("changes no link, no .infinitary folder and no message's own name", () => {
    expect(links(named.output)).toEqual(links(plain.output));
    expect(links(plain.output).length).toBeGreaterThan(50);
    expect([...namedFunctions.keys()]).toEqual([...plainFunctions.keys()]);
    expect(named.output).toContain("refuseInfinitaryCouldNotConfirmHowThisCopy");
  });

  it("keeps the Infinitary command's title, which names the command the system reads, in every language", () => {
    expect(namedFunctions.get("settingsIntegrationsCommandTitle")).toBe(
      plainFunctions.get("settingsIntegrationsCommandTitle"),
    );
    expect(
      namedFunctions.get("settingsIntegrationsCommandTitle")?.match(/Infinitary/g)?.length,
    ).toBe(12);
  });

  it("words the update check without naming who receives it, in every language (D4)", () => {
    expect(plain.output).toContain("Infinitary Labs");
    expect(named.output).not.toContain("Labs");
    const update = namedFunctions.get("settingsSharingUpdateCheck") ?? "";
    for (const tag of Object.keys(sources)) {
      expect(update, tag).toContain(
        `return \`${rule?.reword.settingsSharingUpdateCheck?.[tag]?.replaceAll("Infinitary", "Encephalon")}\``,
      );
      expect(rule?.reword.settingsSharingUpdateCheck?.[tag], tag).not.toMatch(/Labs|TFBizzle/);
    }
    expect(update).toContain(
      "return `Whatever Diagnostics says, the update check also marks whether Encephalon on this computer",
    );
  });

  it("refuses a reworded message with no words for a language", () => {
    const without = {
      ...rule,
      reword: { settingsSharingUpdateCheck: { en: "Words" } },
    } as NonNullable<typeof rule>;
    expect(() => compileCatalogs(sources, infoPlist, undefined, without)).toThrow(
      /needs its words in ar/,
    );
  });

  it("leaves the phone's files and the parity facts as Kun words them", () => {
    expect(named.phone).toEqual(plain.phone);
    expect(named.facts).toEqual(plain.facts);
    expect(JSON.stringify(named.phone)).not.toContain("Encephalon");
  });

  it("reads no rule where the file is absent, as in Kun's own builds", () => {
    const folder = mkdtempSync(join(tmpdir(), "product-name-"));
    tempFolders.push(folder);
    expect(readProductName(folder)).toBeUndefined();
    writeFileSync(join(folder, PRODUCT_NAME_FILE), JSON.stringify({ from: "A", to: "B" }));
    expect(readProductName(folder)).toEqual({ from: "A", to: "B", keep: [], reword: {} });
  });
});

/**
 * The product name Encephalon's builds show (docs/encephalon/4-conversion-and-interface.md, section D). Kun's
 * catalogs stay untouched, and so do the compiled modules on disk, which every test, the typecheck and the phone's
 * files read. Where `product-name.json` exists, a build run with ENCEPHALON_WORDS=1 (`scripts/encephalon-words.ts`)
 * gets the modules with the name swapped in, so a sync from Kun never conflicts on a catalog line or a test.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export type ProductName = {
  /** The name in Kun's catalogs. */
  from: string;
  /** The name Encephalon's builds show. */
  to: string;
  /** Messages that name something the system reads, such as the `infinitary` command, so they keep `from`. */
  keep: readonly string[];
  /**
   * Messages whose words say something false in Encephalon's builds, by message and language: the update check's
   * line names Kun's company as who receives the mark, and Encephalon's release feed receives nothing. `against`
   * is the English the words were written against; the compiler refuses a catalog whose English has since changed,
   * so a sync from Kun never leaves the old line standing in for new words. A word for each catalog language is
   * required, none has a blank, and the name is swapped in them as in any other message.
   */
  reword: Readonly<Record<string, { against: string; words: Readonly<Record<string, string>> }>>;
};

type Part = { text: string } | { placeholder: string };
type Shaped = { kind: "text"; parts: Part[] } | { kind: "plural"; selector: string; forms: Map<string, Part[]> };

export const PRODUCT_NAME_FILE = "product-name.json";

/** The rule in `root`'s `product-name.json`, or undefined where the file is absent (Kun's own builds). */
export function readProductName(root = "."): ProductName | undefined {
  let source: string;
  try {
    source = readFileSync(join(root, PRODUCT_NAME_FILE), "utf8");
  } catch {
    return undefined;
  }
  const rule = JSON.parse(source) as Partial<ProductName>;
  if (typeof rule.from !== "string" || typeof rule.to !== "string")
    throw new Error(`${PRODUCT_NAME_FILE} needs "from" and "to", each a name`);
  return { from: rule.from, to: rule.to, keep: rule.keep ?? [], reword: rule.reword ?? {} };
}

/**
 * Korean joins a particle to the name by the name's last sound: Infinitary ends in a vowel and Encephalon in a
 * consonant, so the particles after it change (Infinitary를 becomes Encephalon을). These seven cover every changing
 * particle the catalogs attach to the name; the ones attached there besides (의, 에, 에서, 처럼, 만) follow either ending
 * alike. Others also depend on the ending (나/이나, 랑/이랑, 야/아, 다/이다), so
 * `tests/product-name.test.ts` fails when a catalog attaches a particle that is in neither set.
 */
export const KOREAN_AFTER_CONSONANT: Readonly<Record<string, string>> = {
  가: "이",
  를: "을",
  는: "은",
  로: "으로",
  와: "과",
  라: "이라",
  예요: "이에요",
};

/**
 * `message`, worded in the language `tag`, with the name swapped in its words. A name is swapped only as a whole
 * word, so `infinitary` as a command or an account, a `.infinitary/` folder, an address and a message's own
 * name never change; a placeholder is never touched, so a fill such as a project's name or a quoted line stays
 * as it was. A reworded message takes its words from the rule; the rule throws where it has none for a language
 * or was written against English that has since changed, so no build ships Kun's words where the rule replaces
 * them, and none ships an old line for words Kun changed.
 */
export function renamed<M extends Shaped>(id: string, tag: string, message: M, rule: ProductName | undefined): M {
  if (!rule || rule.keep.includes(id)) return message;
  const own = rule.reword[id];
  if (own && !(tag in own.words)) throw new Error(`${PRODUCT_NAME_FILE}: ${id} needs its words in ${tag}`);
  if (own && tag === "en" && message.kind === "text") {
    const english = message.parts.map((part) => ("text" in part ? part.text : `{${part.placeholder}}`)).join("");
    if (english !== own.against)
      throw new Error(`${PRODUCT_NAME_FILE}: ${id} changed in English; reword it again and update "against"`);
  }
  const name = new RegExp(`\\b${rule.from}\\b(${Object.keys(KOREAN_AFTER_CONSONANT).join("|")})?`, "g");
  const swap = (parts: Part[]): Part[] =>
    (own ? [{ text: own.words[tag] as string }] : parts).map((part) =>
      "text" in part
        ? {
            text: part.text.replace(name, (_whole, particle?: string) =>
              tag === "ko" && particle ? `${rule.to}${KOREAN_AFTER_CONSONANT[particle]}` : `${rule.to}${particle ?? ""}`,
            ),
          }
        : part,
    );
  if (message.kind === "text") return { ...message, parts: swap(message.parts) };
  return { ...message, forms: new Map([...message.forms].map(([form, parts]) => [form, swap(parts)])) };
}

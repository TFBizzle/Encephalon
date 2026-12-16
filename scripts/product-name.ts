/**
 * The product name Encephalon's builds show (docs/encephalon/4-conversion-and-interface.md, section D). Kun's
 * catalogs stay untouched; when `product-name.json` exists, the message compiler swaps the name in the desktop's
 * compiled modules only, so a sync from Kun never conflicts on a catalog line. The phone's files and the parity
 * fixture keep Kun's words. A checkout without the file compiles Kun's words as they are.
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
   * line names Kun's company as who receives the mark. A word for each catalog language is required, and none
   * has a blank, so the screen shows it unchanged; the name is swapped in it as in any other message.
   */
  reword: Readonly<Record<string, Readonly<Record<string, string>>>>;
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
 * `message`, worded in the language `tag`, with the name swapped in its words. A name is swapped only as a whole
 * word, so `infinitary` as a command or an account, a `.infinitary/` folder, an address and a message's own
 * name never change; a placeholder is never touched, so a fill such as a project's name or a quoted line stays
 * as it was. A reworded message takes its words from the rule, which has none for a language it forgot: that
 * throws, so no build ships Kun's words where the rule replaces them.
 */
export function renamed<M extends Shaped>(id: string, tag: string, message: M, rule: ProductName | undefined): M {
  if (!rule || rule.keep.includes(id)) return message;
  const own = rule.reword[id];
  if (own && !(tag in own)) throw new Error(`${PRODUCT_NAME_FILE}: ${id} needs its words in ${tag}`);
  const swap = (parts: Part[]): Part[] =>
    (own ? [{ text: own[tag] as string }] : parts).map((part) =>
      "text" in part ? { text: part.text.replace(new RegExp(`\\b${rule.from}\\b`, "g"), rule.to) } : part,
    );
  if (message.kind === "text") return { ...message, parts: swap(message.parts) };
  return { ...message, forms: new Map([...message.forms].map(([form, parts]) => [form, swap(parts)])) };
}

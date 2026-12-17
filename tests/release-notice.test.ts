import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { releaseSource } from "../src/core/update/releaseSource";
import { HOMEPAGE, renderCask } from "../src/core/update/tapPublication";
import { buildUpdateTarget } from "../src/core/update/updateChannels";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

/**
 * The notice a release carries (docs/alpha.md, "The alpha notice"), read where
 * a person meets it first: the caveats Homebrew prints from each channel's
 * cask. A release's notes print the same file whole.
 */
describe("the release notice", () => {
  const notice = read("packaging/alpha-notice.txt");
  const target = buildUpdateTarget({
    version: "1.2.3",
    assetName: "Encephalon-1.2.3-universal.zip",
    sha256: "ab".repeat(32),
    sourceCommit: "c".repeat(40),
  });
  // The caveats fold the notice for the terminal, as their first paragraph.
  const disclosures = (["stable", "alpha"] as const).map((channel) => {
    const cask = renderCask(channel, target, notice);
    const caveats = /caveats <<~EOS\n([\s\S]*?)\n {2}EOS/.exec(cask)?.[1] ?? "";
    return (caveats.split("\n\n")[0] ?? "").replace(/\s+/g, " ").trim();
  });

  // The maintainer's ask: the notice names this build's own maker, home and
  // contact. The maker is the name the packages carry, and a report about a
  // build goes to the issues of the repository its releases come from, where
  // /feedback files too (docs/feedback.md).
  it("names this build's own maker, home and contact, and nobody else's", () => {
    const maker = (JSON.parse(read("package.json")) as { author: string }).author;
    const contact = `open an issue: https://github.com/${releaseSource.repository}/issues`;
    for (const disclosure of disclosures) {
      expect(disclosure).toContain(`a pre-release build made by ${maker},`);
      expect(disclosure).toContain(
        `The public home for Encephalon’s source code and releases is ${HOMEPAGE}.`,
      );
      // The contact comes last, with no trailing punctuation riding into the link.
      expect(disclosure.slice(-contact.length)).toBe(contact);
      expect(disclosure).not.toMatch(/Infinitary|discord|privacy policy/i);
    }
  });

  // The maintainer's ask: the notice says only what this build sends. What an
  // update check sends goes to the build's own feed and no one else
  // (docs/sharing.md, "The update check's active mark"), so the notice follows
  // the feed packaging/release-source.json names.
  it("says nothing is sent back exactly while the build has no update feed, and names the feed's host once it has one", () => {
    const feedHost = new URL(releaseSource.downloadBase).hostname;
    const passes = releaseSource.hasFeed
      ? `packaging/release-source.json names the update feed ${feedHost}: packaging/alpha-notice.txt must say that a copy checking ${feedHost} for updates also tells it whether it already checked that day and that month, with no ID, and must stop saying that it sends nothing back and that its update check reaches no one`
      : `packaging/release-source.json names no update feed: packaging/alpha-notice.txt must say that it sends nothing back to its maker and that its update check reaches no one, and must not name ${feedHost}`;
    for (const disclosure of disclosures) {
      for (const words of [
        "It sends nothing back to its maker",
        "its update check reaches no one",
      ]) {
        expect(disclosure.includes(words), passes).toBe(!releaseSource.hasFeed);
      }
      expect(disclosure.includes(feedHost), passes).toBe(releaseSource.hasFeed);
    }
  });
});

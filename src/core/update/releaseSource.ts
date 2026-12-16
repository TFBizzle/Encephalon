import configuration from "../../../packaging/release-source.json" with { type: "json" };
import { ENCEPHALON_TAP, type TapNames } from "./updateChannels";

/** Build-owned destination, never a runtime environment override in a distributed app. */
export function releaseSourceFor(repository: string, downloadBase: string, releasePage: string) {
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository)) {
    throw new Error("Invalid public release destination");
  }
  const base = new URL(downloadBase);
  const page = new URL(releasePage);
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== "/" ||
    page.protocol !== "https:" ||
    page.username ||
    page.password ||
    page.hash
  ) {
    throw new Error("Invalid public download address");
  }
  return {
    repository,
    downloadBase: base.href,
    feedUrl: new URL("feeds/", base).href,
    releasesUrl: page.href,
    releaseUrl: (_version: string) => page.href,
    // The reserved .invalid top-level name says the source keeps no update feed yet.
    hasFeed: !base.hostname.endsWith(".invalid"),
  };
}

export const releaseSource = releaseSourceFor(
  configuration.repository,
  configuration.downloadBase,
  configuration.releasePage,
);

/**
 * The existing target/build schemas at the selected host, without cask
 * publication. A release's files sit under `releases/v<version>/` there, the
 * folder the publisher writes (scripts/release-storage.mjs); that folder is on
 * this build's own host, so it carries no tag prefix.
 */
export const PUBLIC_RELEASE_NAMES: TapNames = {
  ...ENCEPHALON_TAP,
  repo: releaseSource.repository,
  downloadBase: releaseSource.downloadBase,
  releasePage: releaseSource.releasesUrl,
  stableTagPrefix: "v",
  alphaTagPrefix: "v",
};
export const publicBuildsUrl = new URL(PUBLIC_RELEASE_NAMES.buildsFile, releaseSource.feedUrl).href;

/** The served starter list's file on a release source's feed (docs/model-lists.md, "The served starter list"). */
export const STARTERS_FILE = "encephalon-starters.json";

/**
 * Where a release source serves its starter list, or null while it keeps no
 * feed: nothing is asked then, and the starting levels shipped in the build
 * apply. Another app's list is never read in its place, so the levels move
 * only with this app's own builds and feed.
 */
export function startersUrlOf(source: { feedUrl: string; hasFeed: boolean }): string | null {
  return source.hasFeed ? new URL(STARTERS_FILE, source.feedUrl).href : null;
}

export const STARTERS_URL = startersUrlOf(releaseSource);

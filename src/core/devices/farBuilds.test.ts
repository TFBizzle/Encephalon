import { join } from "node:path";
import { expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { BUILDS_URL } from "../update/releaseBuilds";
import { PUBLIC_RELEASE_NAMES } from "../update/releaseSource";
import { buildDownloadUrl, buildUpdateTarget } from "../update/updateChannels";
import { FarBuilds } from "./farBuilds";
import { LINUX, MACOS } from "./farSystems";
import { PublishedBuilds } from "./publishedBuilds";

// The review of the package install order: a computer that runs Infinitary
// from a system package other than the deb, such as an rpm, is shown the
// line for its own package, from where this version publishes it.
const version = "0.6.0";
const rpm = {
  url: buildDownloadUrl(version, `infinitary-${version}-linux-x86_64.rpm`, PUBLIC_RELEASE_NAMES),
  sha256: "a".repeat(64),
};

const release = buildUpdateTarget(
  {
    version,
    assetName: `infinitary-${version}-linux-x86_64.rpm`,
    sha256: rpm.sha256,
    sourceCommit: "affbc83e0b6ed93d40ca01e6d287823df02e7d39",
  },
  PUBLIC_RELEASE_NAMES,
);

function farBuilds() {
  const requests: string[] = [];
  const published = new PublishedBuilds({
    version,
    dir: join(scratchDir("infinitary-far-package-"), "builds"),
    buildsUrl: BUILDS_URL,
    fetchImpl: async (input) => {
      const url = String(input);
      requests.push(url);
      if (url === BUILDS_URL)
        return Response.json({
          schemaVersion: 1,
          channels: {
            stable: {
              version,
              releaseUrl: release.releaseUrl,
              sourceCommit: release.sourceCommit,
              systems: { linux: { x64: { rpm } } },
            },
          },
        });
      return new Response(null, { status: 404 });
    },
  });
  return { requests, builds: new FarBuilds({ own: () => null, published, chip: "arm64" }) };
}

it("finds an rpm where the builds file publishes this version's, and none for a kind it does not", async () => {
  const { requests, builds } = farBuilds();
  expect(await builds.linuxPackageDownload("x64", "rpm")).toEqual(rpm);
  expect(await builds.linuxPackageDownload("x64", "nix")).toBeNull();
  expect(await builds.linuxPackageDownload("arm64", "rpm")).toBeNull();
  // A kind with no file of its own on the release is read from the builds file alone.
  expect(requests.every((url) => url === BUILDS_URL)).toBe(true);
});

// A release source with no update feed publishes nothing: no request leaves
// this computer, and the answer is the one a missing build gets.
function buildsOf(options: { hasFeed?: boolean; own?: string | null }) {
  const requests: string[] = [];
  const published = new PublishedBuilds({
    version,
    dir: join(scratchDir("infinitary-far-no-feed-"), "builds"),
    ...(options.hasFeed === undefined ? {} : { hasFeed: options.hasFeed }),
    fetchImpl: async (input) => {
      requests.push(String(input));
      return new Response(null, { status: 404 });
    },
  });
  const builds = new FarBuilds({ own: () => options.own ?? null, published, chip: "arm64" });
  return { requests, published, builds };
}

it("asks nowhere for a build its release source cannot publish", async () => {
  const { requests, published, builds } = buildsOf({ hasFeed: false });
  expect(published.publishes()).toBe(false);
  expect(builds.hasNone(LINUX, "arm64")).toBe(true);
  expect(builds.hasNone(MACOS, "arm64")).toBe(true);
  expect(await builds.for(LINUX, "arm64")).toEqual({ refusal: "no-build" });
  expect(await builds.for(LINUX, "x64", "deb")).toEqual({ refusal: "no-build" });
  expect(await builds.linuxPackageDownload("arm64", "deb")).toBeNull();
  expect(await builds.downloadFor(MACOS, "arm64")).toBeNull();
  expect(requests).toEqual([]);
});

it("still has its own app for a computer of its own system where nothing is published", () => {
  const mac = buildsOf({ hasFeed: false, own: "/Applications/Infinitary.app" }).builds;
  expect(mac.hasNone(MACOS, "x64")).toBe(false);
  expect(mac.hasNone(LINUX, "arm64")).toBe(true);
  const linux = buildsOf({ hasFeed: false, own: "/opt/Infinitary.AppImage" }).builds;
  expect(linux.hasNone(LINUX, "arm64")).toBe(false);
  // An AppImage runs on its own chip only.
  expect(linux.hasNone(LINUX, "x64")).toBe(true);
  // Its own app changes nothing about what its release source publishes.
  expect(mac.publishesNone()).toBe(true);
  expect(linux.publishesNone()).toBe(true);
});

it("counts a source that publishes, and a run that reads no published build, as having one to look for", async () => {
  const { requests, published, builds } = buildsOf({});
  expect(published.publishes()).toBe(true);
  expect(builds.hasNone(LINUX, "arm64")).toBe(false);
  expect(await builds.for(LINUX, "arm64")).toEqual({ refusal: "no-build" });
  expect(requests.length).toBeGreaterThan(0);
  expect(builds.publishesNone()).toBe(false);
  const none = new FarBuilds({ own: () => null, published: null, chip: "arm64" });
  expect(none.hasNone(LINUX, "arm64")).toBe(false);
  expect(none.publishesNone()).toBe(false);
});

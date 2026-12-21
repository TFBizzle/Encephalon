import profileFile from "../../packaging/encephalon-profile.json" with { type: "json" };

/**
 * Every place Encephalon differs from Infinitary by an on or off choice is one value here, in
 * `packaging/encephalon-profile.json`, and nowhere else but `ANNOUNCE_RELEASES`, which stays in its script (docs/encephalon/2-fork-and-workflow.md, "The profile").
 * The shared code keeps upstream's logic and reads its switch from the active profile.
 */
export type Profile = {
  /** Which section of the file this is: Encephalon's own values, or upstream's for a development or test run. */
  readonly name: "encephalon" | "upstream";
  /** Whether the app offers the phone app (Settings -> Devices, `link --phone`, the first mate's phone card). */
  readonly offerPhoneApp: boolean;
  /** Whether the app sends a person to the website and docs site of Infinitary's maker. */
  readonly linkUpstreamSite: boolean;
  /** Whether a release note promotes the upstream project (the star ask and the follow-on-X line). */
  readonly promoteUpstream: boolean;
  /** Whether the app offers moving from kunchenguid/firstmate. */
  readonly offerMoveFromFirstmate: boolean;
  /** The built-in runbooks that start off, whatever their own manifest says. */
  readonly runbooksStartingOff: readonly string[];
  /** The channels whose release publishes on the product's Homebrew tap. */
  readonly tapChannels: readonly string[];
  /** The channels whose release also switches Firstmate 3000's cask. */
  readonly oldCaskChannels: readonly string[];
};

type Values = Omit<Profile, "name">;

/** The test-only setting that names upstream's values: `INFINITARY_PROFILE=upstream`. It has no legacy name, which would also reach every page's bundle. */
export const PROFILE_SETTING = "INFINITARY_PROFILE";
/** How a page learns it runs upstream's values: the main process names it in the page's arguments... */
export const PROFILE_ARG = "--inf-profile=upstream";
/** ...and the preload marks the document with it. */
export const PROFILE_ATTRIBUTE = "data-profile";

const SECTIONS: Record<Profile["name"], Values> = {
  encephalon: profileFile.encephalon,
  upstream: profileFile.upstream,
};

/** Encephalon's values, which every packaged app reads. */
export const ENCEPHALON_PROFILE: Profile = { name: "encephalon", ...SECTIONS.encephalon };
/** Upstream's values, which a development or test run reads when it names them. */
export const UPSTREAM_PROFILE: Profile = { name: "upstream", ...SECTIONS.upstream };

/**
 * The profile a run reads. Fails closed: only a run that is not packaged and asks for upstream's values gets them;
 * every other run, whatever its environment says, reads Encephalon's.
 */
export function profileFor(run: { packaged: boolean; asksForUpstream: boolean }): Profile {
  return !run.packaged && run.asksForUpstream ? UPSTREAM_PROFILE : ENCEPHALON_PROFILE;
}

/**
 * Whether this process is the app's own build. Electron's `app.isPackaged` is the same fact, but only the main process
 * can ask it; this reads the executable's name, which is `electron` (or `node`) for a development or test run and the
 * app's own name once packaged, and treats any other name as packaged.
 */
export function runIsPackaged(execPath: string | undefined): boolean {
  return !/(^|[\\/])(electron|node)(\.exe)?$/i.test(execPath ?? "");
}

/** The profile a process reads, from its executable and its environment. */
export function profileOfProcess(
  execPath: string | undefined,
  env: Readonly<Record<string, string | undefined>>,
): Profile {
  return profileFor({
    packaged: runIsPackaged(execPath),
    asksForUpstream: env[PROFILE_SETTING] === "upstream",
  });
}

function activeProfile(): Profile {
  // This module is also bundled into pages, whose type roots hold no Node types: read the process from the global.
  const node = (
    globalThis as {
      process?: {
        versions?: { node?: string };
        execPath?: string;
        env: Record<string, string | undefined>;
      };
    }
  ).process;
  if (node?.versions?.node) return profileOfProcess(node.execPath, node.env);
  // A page has no environment: its main process names upstream in the page's arguments, only for a run that is not
  // packaged, and the preload marks the document.
  const marked =
    typeof document !== "undefined" &&
    document.documentElement?.getAttribute(PROFILE_ATTRIBUTE) === "upstream";
  return marked ? UPSTREAM_PROFILE : ENCEPHALON_PROFILE;
}

/** The profile this process reads, fixed when the process loads. */
export const PROFILE: Profile = activeProfile();

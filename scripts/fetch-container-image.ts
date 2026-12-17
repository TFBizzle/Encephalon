/**
 * The system image a Linux package check starts its container from, fetched
 * before the job installs anything (docs/linux-packages.md, "The checks").
 *
 *   node scripts/fetch-container-image.ts <image>
 *     <image> as scripts/check-linux-package.sh runs it and Docker Hub names
 *     it, such as ubuntu:24.04 or opensuse/leap:16.0.
 *
 * Each source is asked once, in order, and the first copy served is kept
 * under the image's own name, so the check's `docker run` finds it on the
 * machine and asks no registry. No source needs a sign-in. When none serves
 * it, one error line names the image and each source's answer, and the step
 * exits 1 before anything is installed.
 *
 * Run 49894074243 is why: Docker Hub refused every anonymous pull from
 * GitHub's hosted runners for half an hour ("unauthorized: incorrect username
 * or password", then "toomanyrequests: too many failed login attempts for
 * username or IP address"), so all 13 container legs failed at `docker run`
 * in each of three attempts. Asking Docker Hub again would not have helped.
 *
 * Plain Node 24 type stripping, no imports from the app: a release runs the
 * workflow's own copy from a sparse checkout, beside scripts/github-errors.ts.
 */

import { spawnSync } from "node:child_process";
import { errorLine } from "./github-errors.ts";

/** Seconds one `docker` command gets before the next source is asked: three sources end inside the step's ten minutes. */
export const SOURCE_SECONDS = 180;

/** The registry beyond Docker Hub where an image's publisher keeps it under the same name and tags. */
const PUBLISHERS: ReadonlyMap<string, string> = new Map([
  ["opensuse/tumbleweed", "registry.opensuse.org"],
  ["opensuse/leap", "registry.opensuse.org"],
  ["menci/archlinuxarm", "ghcr.io"],
]);

/**
 * The names `docker pull` takes for `image`, in the order asked: Docker Hub's
 * own, Google's mirror of Docker Hub, then Amazon's mirror of Docker's
 * official images or the publisher's own registry. A mirror's `latest` can
 * be a day older than Docker Hub's. An image named with its registry has
 * that one source.
 */
export function sourcesOf(image: string): string[] {
  const [first = "", ...rest] = image.split("/");
  // Docker reads a first part holding a dot or a port, or `localhost`, as the registry's host.
  if (rest.length > 0 && (/[.:]/.test(first) || first === "localhost")) return [image];
  const official = rest.length === 0;
  const sources = [image, `mirror.gcr.io/${official ? "library/" : ""}${image}`];
  const publisher = PUBLISHERS.get(image.split(/[:@]/)[0] ?? "");
  if (official) sources.push(`public.ecr.aws/docker/library/${image}`);
  else if (publisher) sources.push(`${publisher}/${image}`);
  return sources;
}

/** What one `docker` command did: whether it exited 0, and otherwise why not in one line. */
export type Ran = { ok: boolean; said: string };
export type Docker = (args: string[]) => Ran;

export type Fetch = {
  /** The source whose copy the image's own name now holds; absent when none served it. */
  from?: string;
  /** Each source asked before that one, with what it answered. */
  refusals: Array<{ source: string; said: string }>;
};

/**
 * Asks each source for `image` in order and keeps the first copy served
 * under the image's own name. A source whose copy cannot take that name
 * counts as not serving it, since the check would then ask Docker Hub itself.
 */
export function fetchImage(image: string, docker: Docker): Fetch {
  const refusals: Fetch["refusals"] = [];
  for (const source of sourcesOf(image)) {
    let ran = docker(["pull", source]);
    if (ran.ok && source !== image) ran = docker(["tag", source, image]);
    if (ran.ok) return { from: source, refusals };
    refusals.push({ source, said: ran.said });
  }
  return { refusals };
}

/**
 * `docker` on `env`'s PATH, its progress and errors in the log as they come.
 * A command still running after `seconds` is ended, so a source that stalls
 * leaves the later ones their time.
 */
export function dockerOn(env: NodeJS.ProcessEnv, seconds: number = SOURCE_SECONDS): Docker {
  return (args) => {
    const ran = spawnSync("docker", args, {
      env,
      encoding: "utf8",
      stdio: ["ignore", "inherit", "pipe"],
      timeout: seconds * 1000,
    });
    process.stderr.write(ran.stderr ?? "");
    if (ran.status === 0) return { ok: true, said: "" };
    if ((ran.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT")
      return { ok: false, said: `no answer within ${seconds} seconds` };
    const last = (ran.stderr ?? "").trim().split("\n").at(-1);
    return { ok: false, said: last || ran.error?.message || `docker ${args[0]} exited ${ran.status}` };
  };
}

/** The command: its exit code, with every line of its own passed to `log`. */
export function main(
  image: string | undefined,
  docker: Docker,
  env: NodeJS.ProcessEnv = process.env,
  log: (line: string) => void = console.log,
): number {
  if (!image) {
    log("usage: node scripts/fetch-container-image.ts <image>");
    return 2;
  }
  const { from, refusals } = fetchImage(image, docker);
  // A registry's line can end in its own full stop, as the quota refusal of Google's mirror does; the sentence ends it once.
  const answers = refusals
    .map(({ source, said }) => `${source === image ? "Docker Hub" : source} answered: ${said.replace(/\.+$/, "")}`)
    .join("; ");
  if (!from) {
    log(
      errorLine(
        `No source served ${image}, so this job installed nothing. ${answers}. The check starts its container from that image: run the job again once a source serves it.`,
        { title: "The system image could not be fetched" },
        env,
      ),
    );
    return 1;
  }
  log(
    from === image
      ? `Fetched ${image} from Docker Hub.`
      : `Fetched ${image} from ${from} and kept it as ${image}. ${answers}.`,
  );
  return 0;
}

if (import.meta.main) process.exit(main(process.argv[2], dockerOn(process.env)));

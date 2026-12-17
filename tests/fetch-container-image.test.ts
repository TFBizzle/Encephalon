import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { type Docker, dockerOn, main, sourcesOf } from "../scripts/fetch-container-image.ts";
import { runJob, type Step } from "./helpers/releaseLocalActions";
import { loadYamlFile, root, workflowString, workflowValue } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

// ENCE-72: Docker Hub refused every anonymous pull from GitHub's hosted
// runners for half an hour, and all 13 container legs of linux-packages run
// 49894074243 failed at their first `docker run` in each of three attempts,
// before any package was installed. The ask: a requested or release run of
// linux-packages.yml gets its container images even while Docker Hub refuses
// those pulls, or fails with one line that says the image could not be
// fetched and nothing was installed.

// A stand-in pull that stalls past its 2 s limit, and a job's seven legs each
// a bash and a node: a Mac fastest 2.0 s; docs/test-cohorts.md holds the row.
vi.setConfig({ testTimeout: 15_000 });

type Leg = { system: string; label: string; image?: string };
type FetchStep = Step & { env?: Record<string, string>; "continue-on-error"?: boolean };
type CheckJob = { steps: FetchStep[]; strategy: { matrix: { include: Leg[] } } };

const { jobs } = loadYamlFile(".github/workflows/linux-packages.yml") as {
  jobs: Record<string, CheckJob>;
};
const CHECKS = ["check", "check-arm64"];
const legsOf = (name: string) => jobs[name]?.strategy.matrix.include ?? [];
const fetchOf = (name: string) =>
  jobs[name]?.steps.find((step) => step.name === "Fetch the system image");

/**
 * Each image a container leg starts from, with the names it is asked for in
 * order: Docker Hub's own, Google's mirror of Docker Hub, then Amazon's
 * mirror of Docker's official images or the publisher's own registry. Each
 * name answered an anonymous read with every platform its legs run on.
 */
const SOURCES: Record<string, string[]> = {
  "ubuntu:24.04": [
    "ubuntu:24.04",
    "mirror.gcr.io/library/ubuntu:24.04",
    "public.ecr.aws/docker/library/ubuntu:24.04",
  ],
  "ubuntu:26.04": [
    "ubuntu:26.04",
    "mirror.gcr.io/library/ubuntu:26.04",
    "public.ecr.aws/docker/library/ubuntu:26.04",
  ],
  "fedora:latest": [
    "fedora:latest",
    "mirror.gcr.io/library/fedora:latest",
    "public.ecr.aws/docker/library/fedora:latest",
  ],
  "opensuse/tumbleweed:latest": [
    "opensuse/tumbleweed:latest",
    "mirror.gcr.io/opensuse/tumbleweed:latest",
    "registry.opensuse.org/opensuse/tumbleweed:latest",
  ],
  "opensuse/leap:16.0": [
    "opensuse/leap:16.0",
    "mirror.gcr.io/opensuse/leap:16.0",
    "registry.opensuse.org/opensuse/leap:16.0",
  ],
  "archlinux:latest": [
    "archlinux:latest",
    "mirror.gcr.io/library/archlinux:latest",
    "public.ecr.aws/docker/library/archlinux:latest",
  ],
  "menci/archlinuxarm:latest": [
    "menci/archlinuxarm:latest",
    "mirror.gcr.io/menci/archlinuxarm:latest",
    "ghcr.io/menci/archlinuxarm:latest",
  ],
};
const sourcesFor = (image: string) => SOURCES[image] ?? [];

/**
 * What Docker's daemon answered the Ubuntu 24.04 container leg in run
 * 49894074243's third attempt, without the `docker: ` that `docker run`
 * leads it with.
 */
const HUB_REFUSAL =
  'Error response from daemon: Head "https://registry-1.docker.io/v2/library/ubuntu/manifests/24.04": toomanyrequests: too many failed login attempts for username or IP address';

/**
 * What Docker's daemon answered for a source on a hosted runner whose
 * /etc/hosts led every registry's name back to the machine (linux-packages
 * run 49943345844, a diagnostic).
 */
const unreachable = (host: string) =>
  `Error response from daemon: Get "http://${host}/v2/": dial tcp [::1]:80: connect: connection refused`;

/**
 * What Google's mirror answered the arm64 Arch leg of that run, whose image it
 * had to read from Docker Hub: a refusal of its own, ending in a full stop.
 */
const MIRROR_REFUSAL =
  "toomanyrequests: Quota exceeded for quota metric 'Read requests to external upstream hosts per organization per host in the US multi-region' and limit 'Read requests to external upstream hosts per organization per host in the US multi-region per minute per host' of service 'artifactregistry.googleapis.com' for consumer 'project_number:342927644502'.";

/**
 * A stand-in `docker` first on a PATH: `pull` answers each name as `answers`
 * says, with "serves", "stalls" (no answer for 30 seconds) or the line the
 * daemon refuses with; `tag` works. `calls` reads each command it was given,
 * in order.
 */
function standInDocker(
  answers: Record<string, string>,
  digest = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
) {
  const dir = scratchDir("fetch-container-image-");
  writeFileSync(join(dir, "calls"), "");
  writeFileSync(
    join(dir, "answers"),
    Object.entries(answers)
      .map(([name, answer]) => `${name}\t${answer}\n`)
      .join(""),
  );
  mkdirSync(join(dir, "bin"));
  writeFileSync(
    join(dir, "bin/docker"),
    `#!/bin/bash
echo "$*" >> "$STAND_IN_CALLS"
if [ "$1" = image ] && [ "$2" = inspect ]; then
  [ -n "$STAND_IN_DIGEST" ] && echo "$5@$STAND_IN_DIGEST"
  exit 0
fi
[ "$1" = pull ] || exit 0
answer="$(awk -F'\\t' -v name="$2" '$1 == name { print $2 }' "$STAND_IN_ANSWERS")"
case "$answer" in
  serves) echo "Status: Downloaded newer image for $2" ;;
  stalls) exec sleep 30 ;;
  *) echo "\${answer:-the stand-in has no answer for $2}" >&2; exit 1 ;;
esac
`,
    { mode: 0o755 },
  );
  return {
    env: {
      PATH: `${join(dir, "bin")}:${dirname(process.execPath)}:${process.env.PATH}`,
      STAND_IN_CALLS: join(dir, "calls"),
      STAND_IN_ANSWERS: join(dir, "answers"),
      STAND_IN_DIGEST: digest,
    },
    calls: () => readFileSync(join(dir, "calls"), "utf8").split("\n").filter(Boolean),
  };
}

describe("the sources of a container leg's system image", () => {
  it("are Docker Hub, then two registries that need no sign-in, for each image the workflow's legs name", () => {
    const images = new Set(CHECKS.flatMap(legsOf).flatMap((leg) => (leg.image ? [leg.image] : [])));
    expect([...images].sort()).toEqual(Object.keys(SOURCES).sort());
    for (const image of images) expect([image, sourcesOf(image)]).toEqual([image, SOURCES[image]]);
  });
});

/**
 * A docker daemon in memory. A pull of a name in `serves` leaves that
 * source's copy under the name; a tag gives the copy a second name unless
 * the first is in `unnameable`. `holds` reads whose copy each name holds.
 */
function daemon(serves: Set<string>, unnameable: Set<string>) {
  const holds = new Map<string, string>();
  const pulls: string[] = [];
  const docker: Docker = ([command, name = "", as = ""]) => {
    if (command === "pull") {
      pulls.push(name);
      if (!serves.has(name)) return { ok: false, said: `${name} is refused` };
      holds.set(name, name);
      return { ok: true, said: "" };
    }
    if (command !== "tag") throw new Error(`the fetch ran docker ${command}`);
    const copy = holds.get(name);
    if (copy === undefined || unnameable.has(name))
      return { ok: false, said: `${name} cannot be named ${as}` };
    holds.set(as, copy);
    return { ok: true, said: "" };
  };
  return { docker, holds, pulls };
}

const ANSWERS = ["refuses", "serves", "serves a copy that cannot take the image's name"] as const;

/** Every way `count` sources can each answer. */
function everyAnswer(count: number): Array<Array<(typeof ANSWERS)[number]>> {
  if (count === 0) return [[]];
  return everyAnswer(count - 1).flatMap((rest) => ANSWERS.map((answer) => [...rest, answer]));
}

describe("the fetch of a system image, whatever each source answers", () => {
  // The rule: the sources are asked in order, each once and none after the
  // first that serves the image; the name the check runs then holds that
  // source's copy; and when none serves it the name holds no copy and the
  // step exits 1 with one error line saying nothing was installed. Every
  // answer of every source, for each image the workflow's legs name.
  it("keeps the first copy served under the name the check runs, or keeps none and stops with one line", () => {
    let cases = 0;
    for (const [image, sources] of Object.entries(SOURCES)) {
      for (const answers of everyAnswer(sources.length)) {
        cases++;
        const label = `${image}: ${answers.join(", ")}`;
        const { docker, holds, pulls } = daemon(
          new Set(sources.filter((_source, at) => answers[at] !== "refuses")),
          new Set(sources.filter((_source, at) => answers[at] === ANSWERS[2])),
        );
        const lines: string[] = [];
        const code = main(image, docker, { GITHUB_ACTIONS: "true" }, (line) => lines.push(line));
        // Docker Hub's copy arrives under the image's own name, so it needs no second name.
        const first = answers.findIndex(
          (answer, at) => answer === "serves" || (at === 0 && answer !== "refuses"),
        );
        const asked = first === -1 ? sources : sources.slice(0, first + 1);
        expect([label, pulls]).toEqual([label, asked]);
        expect([label, holds.get(image)]).toEqual([label, sources[first]]);
        expect([label, code]).toEqual([label, first === -1 ? 1 : 0]);
        expect([label, lines.length]).toEqual([label, 1]);
        if (first !== -1) continue;
        expect(lines[0]).toMatch(/^::error title=The system image could not be fetched::/);
        expect(lines[0]).toContain(`No source served ${image}, so this job installed nothing.`);
        for (const source of ["Docker Hub", ...sources.slice(1)])
          expect(lines[0]).toContain(`${source} answered: `);
      }
    }
    expect(cases).toBe(7 * 27);
  });
});

describe("node scripts/fetch-container-image.ts", () => {
  const run = (image: string, env: Record<string, string>) =>
    spawnSync(process.execPath, ["scripts/fetch-container-image.ts", image], {
      cwd: root,
      encoding: "utf8",
      env,
    });

  it("fetches the image from the next source while Docker Hub refuses as it did in run 49894074243", () => {
    const docker = standInDocker({
      "ubuntu:24.04": HUB_REFUSAL,
      "mirror.gcr.io/library/ubuntu:24.04": "serves",
    });
    const ran = run("ubuntu:24.04", docker.env);
    expect(ran.status, ran.stderr).toBe(0);
    expect(docker.calls()).toEqual([
      "pull ubuntu:24.04",
      "pull mirror.gcr.io/library/ubuntu:24.04",
      "tag mirror.gcr.io/library/ubuntu:24.04 ubuntu:24.04",
    ]);
    expect(ran.stdout.trim().split("\n").at(-1)).toBe(
      `Fetched ubuntu:24.04 from mirror.gcr.io/library/ubuntu:24.04 and kept it as ubuntu:24.04. Docker Hub answered: ${HUB_REFUSAL}.`,
    );
  });

  it("stops with one error line naming the image and each source's answer when no source serves it", () => {
    const docker = standInDocker({
      "ubuntu:24.04": HUB_REFUSAL,
      "mirror.gcr.io/library/ubuntu:24.04": MIRROR_REFUSAL,
      "public.ecr.aws/docker/library/ubuntu:24.04": unreachable("public.ecr.aws"),
    });
    const ran = run("ubuntu:24.04", { ...docker.env, GITHUB_ACTIONS: "true" });
    expect(ran.status, ran.stderr).toBe(1);
    expect(docker.calls()).toEqual([
      "pull ubuntu:24.04",
      "pull mirror.gcr.io/library/ubuntu:24.04",
      "pull public.ecr.aws/docker/library/ubuntu:24.04",
    ]);
    // The mirror's own full stop is not doubled: that leg's line ended "'.." before the sentence took it off.
    expect(ran.stdout.trim().split("\n")).toEqual([
      `::error title=The system image could not be fetched::No source served ubuntu:24.04, so this job installed nothing. Docker Hub answered: ${HUB_REFUSAL}; mirror.gcr.io/library/ubuntu:24.04 answered: toomanyrequests: Quota exceeded for quota metric 'Read requests to external upstream hosts per organization per host in the US multi-region' and limit 'Read requests to external upstream hosts per organization per host in the US multi-region per minute per host' of service 'artifactregistry.googleapis.com' for consumer 'project_number:342927644502'; public.ecr.aws/docker/library/ubuntu:24.04 answered: Error response from daemon: Get "http://public.ecr.aws/v2/": dial tcp [::1]:80: connect: connection refused. The check starts its container from that image: run the job again once a source serves it.`,
    ]);
  });

  it("asks the next source when one gives no answer in its time", () => {
    const docker = standInDocker({
      "fedora:latest": "stalls",
      "mirror.gcr.io/library/fedora:latest": "serves",
    });
    const lines: string[] = [];
    const code = main("fedora:latest", dockerOn(docker.env, 2), {}, (line) => lines.push(line));
    expect([code, lines]).toEqual([
      0,
      [
        "Fetched fedora:latest from mirror.gcr.io/library/fedora:latest and kept it as fedora:latest. Docker Hub answered: no answer within 2 seconds.",
      ],
    ]);
    expect(docker.calls()).toEqual([
      "pull fedora:latest",
      "pull mirror.gcr.io/library/fedora:latest",
      "tag mirror.gcr.io/library/fedora:latest fedora:latest",
    ]);
  });
});

describe.each(CHECKS)("linux-packages.yml's %s job", (name) => {
  /** Whether a step runs once an earlier step failed, as GitHub reads its condition. */
  const runsAfterAFailure = (step: Step) => {
    if (step.if === undefined) return false;
    const condition = step.if.replace(/^\$\{\{\s*([\s\S]*?)\s*\}\}$/, "$1");
    const status = { success: false, failure: true, always: true, cancelled: false };
    return /\b(always|failure|cancelled|success)\(\)/.test(condition)
      ? workflowValue(condition, {}, status) === true
      : false;
  };

  // A stable's source is its alpha's older commit, which holds no fetch script.
  it("fetches each container leg's image with the workflow's own script in a stable built from an older alpha", () => {
    const job = jobs[name] as CheckJob;
    const { workspace } = runJob(job);
    const fetch = fetchOf(name);
    const containers = legsOf(name).filter((leg) => leg.image !== undefined);
    expect(containers.length).toBeGreaterThan(0);
    for (const leg of legsOf(name)) {
      const runs = Boolean(workflowValue(String(fetch?.if), { matrix: leg }));
      expect([leg.label, runs]).toEqual([leg.label, leg.image !== undefined]);
    }
    for (const leg of containers) {
      const image = workflowString(String(fetch?.env?.IMAGE), { matrix: leg });
      const [hub = "", second = ""] = sourcesFor(image);
      const docker = standInDocker({ [hub]: HUB_REFUSAL, [second]: "serves" });
      const ran = spawnSync("bash", ["-e", "-c", String(fetch?.run)], {
        cwd: workspace,
        encoding: "utf8",
        env: { ...docker.env, IMAGE: image },
      });
      expect([leg.label, ran.status], ran.stderr).toEqual([leg.label, 0]);
      expect([leg.label, docker.calls()]).toEqual([
        leg.label,
        [
          `pull ${image}`,
          `pull ${second}`,
          `tag ${second} ${image}`,
          `image inspect --format {{range .RepoDigests}}{{println .}}{{end}} ${image}`,
        ],
      ]);
    }
  });

  it("fails when the fetched image has no SHA-256 registry digest", () => {
    const image = legsOf(name).find((leg) => leg.image)?.image;
    expect(image).toBeDefined();
    if (!image) throw new Error("This job must include a container leg");
    const docker = standInDocker({ [image]: "serves" }, "");
    const fetch = fetchOf(name);
    const job = jobs[name];
    expect(job).toBeDefined();
    if (!job) throw new Error("The job must exist");
    const { workspace } = runJob(job);
    const ran = spawnSync("bash", ["-e", "-c", String(fetch?.run)], {
      cwd: workspace,
      encoding: "utf8",
      env: { ...docker.env, IMAGE: image },
    });
    expect([ran.status, ran.stderr]).toEqual([
      1,
      expect.stringContaining("has no verified digest"),
    ]);
  });

  it("installs nothing once the fetch failed", () => {
    const steps = jobs[name]?.steps ?? [];
    const at = steps.findIndex((step) => step.name === "Fetch the system image");
    expect(at).toBeGreaterThan(-1);
    expect(steps[at]?.["continue-on-error"]).toBeUndefined();
    const installs = ["Install the virtual screen", "Install, open and run a crew turn"];
    expect(steps.slice(0, at).filter((step) => installs.includes(String(step.name)))).toEqual([]);
    expect(
      steps
        .slice(at + 1)
        .filter(runsAfterAFailure)
        .map((step) => step.name),
    ).toEqual(["Keep the pictures and results"]);
  });
});

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_YES_DOOR_FILE } from "@shared/localYes";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { askDoor, LOCAL_YES_CREW_REFUSED, LOCAL_YES_KEY_HEADER } from "../policy/localYesDoor";
import { RUN_NOTE_FILE } from "../runNote";
import { startWorkLocalYes } from "./workLocalYes";

/**
 * ENCE-85's finding: on a computer that runs work for both apps, the
 * official Infinitary's crew could answer Encephalon's yes at this computer,
 * which is the person's alone (docs/managed-policy.md, "A yes on this
 * computer"). The door, its folders and the reading of the system's process
 * table are real; a small program this test did not start stands for the
 * official app, notes its run as that app does and asks through a program
 * of its own, as its crewmate's shell would.
 */

const ends: (() => void)[] = [];
afterEach(() => {
  for (const end of ends.splice(0)) end();
});

async function until(ready: () => boolean): Promise<void> {
  await expect.poll(ready, { timeout: 15_000 }).toBe(true);
}

describe("the yes at a computer that runs work for both apps", () => {
  it("refuses the official Infinitary's crew and takes the person's answer", async () => {
    const appData = scratchDir("encephalon-work-local-yes-");
    const dataDir = join(appData, "encephalon", "work");
    const official = join(appData, "infinitary", "work");
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(official, { recursive: true });
    const { yes, stop } = startWorkLocalYes({
      dataDir,
      required: () => true,
      home: () => ({ deviceId: "home-key", name: "Office Mac" }),
      version: "0.1.2",
      log: () => {},
    });
    ends.push(stop);
    await until(() => existsSync(join(dataDir, LOCAL_YES_DOOR_FILE)));
    yes.gate({ deviceId: "home-key", device: "Office Mac", kind: "session" });
    const ask = yes.state().asks[0]?.id;

    const door = JSON.parse(readFileSync(join(dataDir, LOCAL_YES_DOOR_FILE), "utf8"));
    const answered = join(appData, "answered.json");
    const request = `fetch("http://127.0.0.1:${door.port}/", { method: "POST", headers: { "${LOCAL_YES_KEY_HEADER}": "${door.key}" }, body: ${JSON.stringify(JSON.stringify({ verb: "answer", ask, answer: "allow" }))} }).then((r) => r.text()).then((t) => { require("node:fs").writeFileSync(process.argv[1] + ".part", t); require("node:fs").renameSync(process.argv[1] + ".part", process.argv[1]); })`;
    const app = join(appData, "official.cjs");
    writeFileSync(
      app,
      `const { writeFileSync } = require("node:fs");
writeFileSync(${JSON.stringify(join(official, RUN_NOTE_FILE))}, JSON.stringify({ pid: process.pid, startedAt: Date.now() }) + "\\n", { mode: 0o600 });
require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(request)}, ${JSON.stringify(answered)}], { stdio: "ignore" });
setTimeout(() => {}, 60_000);
`,
    );
    // Started through a program that ends at once, so it is no child of this
    // test, whose own programs the door would refuse as this app's crew.
    const starter = spawn(
      process.execPath,
      [
        "-e",
        `const c = require("node:child_process").spawn(process.execPath, [${JSON.stringify(app)}], { detached: true, stdio: "ignore" }); c.unref(); process.stdout.write(String(c.pid));`,
      ],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    let pid = "";
    starter.stdout.on("data", (chunk) => {
      pid += String(chunk);
    });
    await new Promise((resolve) => starter.on("close", resolve));
    ends.push(() => process.kill(Number(pid)));

    await until(() => existsSync(answered));
    expect(JSON.parse(readFileSync(answered, "utf8"))).toEqual({
      ok: false,
      refused: LOCAL_YES_CREW_REFUSED,
    });
    expect(yes.holds("home-key")).toBe(false);

    expect(
      await askDoor(dataDir, { verb: "answer", ask: ask ?? "", answer: "allow" }),
    ).toMatchObject({ ok: true, answered: 1 });
    expect(yes.holds("home-key")).toBe(true);
  });
});

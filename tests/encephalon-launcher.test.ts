import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

it("brands the public command's missing-app guidance while keeping the legacy alias and error code (ENCE-129)", () => {
  const data = mkdtempSync(join(tmpdir(), "encephalon-launcher-"));
  try {
    for (const name of ["encephalon-axi", "infinitary-inbox-axi"]) {
      const answer = spawnSync("sh", [resolve("resources/axi-bin", name), "--help"], {
        encoding: "utf8",
        env: { PATH: process.env.PATH, HOME: data, ENCEPHALON_DATA: data },
      });
      expect(answer.status, name).toBe(1);
      expect(answer.stdout, name).toBe(
        `error: Encephalon is not open, so ${name} cannot reach it\ncode: NO_CHANNEL\nhelp[1]: Open Encephalon, then run ${name} again\n`,
      );
    }
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
});

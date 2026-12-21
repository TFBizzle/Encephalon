import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { realPath, samePlace, samePlaceAsync } from "./samePlace";

// ENCE-346 part p-samefolder: a folder typed another way (other letter case, an 8.3 short name,
// a link) is the same folder as the one the disk keeps; ENCE-333 and ENCE-334 refused those.

function folders() {
  const parent = realPath(scratchDir("infinitary-same-place-"));
  const one = join(parent, "Meter");
  const other = join(parent, "Gauge");
  mkdirSync(one);
  mkdirSync(other);
  return { parent, one, other };
}

describe("two paths as one place", () => {
  it("are one place when a path is the folder itself or a link to it", () => {
    const { parent, one } = folders();
    const link = join(parent, "link-to-meter");
    symlinkSync(one, link, process.platform === "win32" ? "junction" : "dir");
    expect(samePlace(one, one)).toBe(true);
    expect(samePlace(link, one)).toBe(true);
  });

  it("are two places when they are two folders, and when one is a file", () => {
    const { parent, one, other } = folders();
    writeFileSync(join(parent, "Meter.txt"), "");
    expect(samePlace(one, other)).toBe(false);
    expect(samePlace(one, join(parent, "Meter.txt"))).toBe(false);
  });

  it("are one place when neither is there and they are written the same", () => {
    const { parent } = folders();
    expect(samePlace(join(parent, "Missing"), join(parent, "Missing", "..", "Missing"))).toBe(true);
    expect(samePlace(join(parent, "Missing"), join(parent, "Absent"))).toBe(false);
  });

  it("are two places when only one is there", () => {
    const { parent, one } = folders();
    expect(samePlace(one, join(parent, "Absent"))).toBe(false);
  });

  it("answer the same without blocking", async () => {
    const { parent, one, other } = folders();
    const link = join(parent, "link-to-meter");
    symlinkSync(one, link, process.platform === "win32" ? "junction" : "dir");
    expect(await samePlaceAsync(link, one)).toBe(true);
    expect(await samePlaceAsync(one, other)).toBe(false);
  });

  // A Mac's and a Windows PC's file systems fold letter case by default; Linux's do not.
  it.runIf(process.platform === "darwin" || process.platform === "win32")(
    "are one place when one is typed in other letter case",
    () => {
      const { parent, one } = folders();
      expect(samePlace(join(parent, "meter"), one)).toBe(true);
      expect(samePlace(join(parent, "METER"), one)).toBe(true);
    },
  );
});

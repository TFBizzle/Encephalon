import { describe, expect, it } from "vitest";
import { bootUnit, serviceUnit } from "./background";

// ENCE-129 part 2: both Linux user units describe themselves as Encephalon, and
// nothing a system keys on (the command, restart rules) moves with the words.
const launcher = { executable: "/usr/bin/encephalon", args: [] };

describe("Linux unit descriptions", () => {
  it("names Encephalon in the work service", () => {
    const text = serviceUnit({ launcher, dataDir: "/data", env: {} });
    expect(text).toContain("\nDescription=Encephalon work\n");
    expect(text).toContain('"work" "run" "--background"');
    expect(text).toContain("Restart=always");
  });

  it("names Encephalon in the boot service", () => {
    const text = bootUnit({ launcher, env: {} });
    expect(text).toContain("\nDescription=Encephalon\n");
    expect(text).toContain("Restart=on-failure");
    expect(text).toContain("RestartPreventExitStatus=78");
  });
});

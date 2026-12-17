import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { beginRunNote, RUN_NOTE_FILE } from "../runNote";
import { infinitaryRunsBeside, livingRuns } from "./infinitaryBeside";
import { askedByCrew } from "./loopbackCaller";
import type { ProcessReading } from "./processResources";

/**
 * ENCE-85's finding, from Encephalon's conversion beside the official
 * Infinitary (docs/axi-commands.md, "Never the crew's"): each app's crew
 * counted as the person in the other. Here, what Encephalon decides once it
 * has read the process table and the official app's notes; a real request
 * at each door is `captainCommands.test.ts`'s and
 * `workLocalYes.integration.test.ts`'s.
 */

const NOTED_AT = Date.parse("2026-12-17T08:50:00Z");

function row(pid: number, parent: number, facts: Partial<ProcessReading> = {}): ProcessReading {
  return { pid, parent, group: pid, started: `linux:${pid}`, residentBytes: 4096, ...facts };
}

describe("the official Infinitary's runs beside this app", () => {
  it("finds a first mate's run and a work computer's, of either flavor, and none once they stop", () => {
    const appData = scratchDir("encephalon-infinitary-beside-");
    const userData = join(appData, "encephalon");
    const notes = [
      ["infinitary", 4101],
      ["infinitary/work", 4102],
      ["infinitary-dev", 4103],
      ["infinitary-dev/work", 4104],
    ].map(([folder, pid]) => {
      mkdirSync(join(appData, String(folder)), { recursive: true });
      return beginRunNote(join(appData, String(folder)), {
        pid: Number(pid),
        now: () => NOTED_AT,
      });
    });
    expect(infinitaryRunsBeside(userData)).toEqual(
      [4101, 4102, 4103, 4104].map((pid) => ({ pid, startedAt: NOTED_AT })),
    );
    for (const note of notes) note.end();
    expect(infinitaryRunsBeside(userData)).toEqual([]);
  });

  it("takes no run from a note it cannot read, or one naming the system's first process", () => {
    const appData = scratchDir("encephalon-infinitary-beside-");
    mkdirSync(join(appData, "infinitary", "work"), { recursive: true });
    writeFileSync(join(appData, "infinitary", RUN_NOTE_FILE), '{"pid":41');
    writeFileSync(
      join(appData, "infinitary", "work", RUN_NOTE_FILE),
      JSON.stringify({ pid: 1, startedAt: NOTED_AT }),
    );
    expect(infinitaryRunsBeside(join(appData, "encephalon"))).toEqual([]);
  });

  it("drops a note a crash left once its number is another program's", () => {
    const table = new Map(
      [
        row(4101, 1, { bornMs: NOTED_AT - 900 }),
        row(4102, 1, { bornMs: NOTED_AT + 3 * 60 * 60_000 }),
        row(4103, 1, { bornMs: NOTED_AT - 900, exited: true }),
        row(4104, 1),
      ].map((each) => [each.pid, each]),
    );
    const noted = [4101, 4102, 4103, 4104, 4105].map((pid) => ({ pid, startedAt: NOTED_AT }));
    // 4104's birth could not be read, so its note stands.
    expect(livingRuns(noted, table)).toEqual([4101, 4104]);
  });
});

/**
 * The rule: a request is the crew's exactly when the program asking is the
 * official Infinitary's own process, or either app started it, directly or
 * through programs it started; and it is the person's only when every
 * program above it is known. Every table of five programs is tried: each
 * started by the system, by any other, or by one gone from the table.
 */
describe("whose request it is, in every small process table", () => {
  it("holds for each program asking, whatever started what", () => {
    const SYSTEM = 1;
    const GONE = 99;
    const APP = 2;
    const OFFICIAL = 3;
    const programs = [APP, OFFICIAL, 4, 5, 6];
    const parents = [SYSTEM, ...programs, GONE];
    const seen = { crew: 0, person: 0, unknown: 0 };
    const wrong: string[] = [];
    for (let table = 0; table < parents.length ** programs.length; table += 1) {
      let rest = table;
      const started = programs.map((pid) => {
        const parent = parents[rest % parents.length] ?? SYSTEM;
        rest = Math.floor(rest / parents.length);
        return { pid, parent };
      });
      // Spread down from each starter until nothing more is reached.
      const below = (from: number[]): Set<number> => {
        const reached = new Set<number>();
        for (let before = -1; before !== reached.size; ) {
          before = reached.size;
          for (const { pid, parent } of started)
            if (from.includes(parent) || reached.has(parent)) reached.add(pid);
        }
        return reached;
      };
      // No program starts the one that started it, so the system holds no such table.
      if (programs.some((pid) => below([pid]).has(pid))) continue;
      const crews = below([APP, OFFICIAL]).add(OFFICIAL);
      const cutOff = below([GONE]);
      const byPid = new Map(
        [row(SYSTEM, 0), ...started.map(({ pid, parent }) => row(pid, parent))].map((each) => [
          each.pid,
          each,
        ]),
      );
      for (const pid of programs) {
        const expected = crews.has(pid) ? true : cutOff.has(pid) ? undefined : false;
        const answer = askedByCrew([pid], byPid, { appPid: APP, beside: [OFFICIAL] });
        seen[expected === undefined ? "unknown" : expected ? "crew" : "person"] += 1;
        if (answer !== expected)
          wrong.push(`${pid} in ${JSON.stringify(started)}: ${answer}, not ${expected}`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(Math.min(seen.crew, seen.person, seen.unknown)).toBeGreaterThan(1000);
  });
});

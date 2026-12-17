import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { INFINITARY_USER_DATA_FOLDERS } from "@shared/userDataFolders";
import { RUN_NOTE_FILE } from "../runNote";
import type { ProcessReading } from "./processResources";

/**
 * The official Infinitary's runs on this computer, so a door of Encephalon's
 * that is never the crew's refuses its crew too (docs/axi-commands.md,
 * "Never the crew's"): both apps run as one account, and each app's crew
 * can read the other's door keys.
 */

/** One run the official app noted: its process, and when it wrote the note. */
export type NotedRun = { pid: number; startedAt: number };

/**
 * How much later than its note a process may read as born and still be the
 * run that wrote it: a birth is placed on the wall clock again at each
 * reading, so a clock set right since the run started moves it.
 */
const BIRTH_SLACK_MS = 60_000;

function notedRun(folder: string): NotedRun | undefined {
  try {
    const note = JSON.parse(readFileSync(join(folder, RUN_NOTE_FILE), "utf8")) as Partial<NotedRun>;
    const { pid, startedAt } = note;
    // Process 1 is above every program, so a note naming it would refuse the person too.
    return Number.isSafeInteger(pid) && (pid as number) > 1 && Number.isFinite(startedAt)
      ? { pid: pid as number, startedAt: startedAt as number }
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The runs the official Infinitary noted beside `userData`, this app's own
 * data folder: of either flavor, a first mate's and one that runs work for
 * another computer. Read at each request, since the official app starts and
 * stops on its own.
 */
export function infinitaryRunsBeside(userData: string): NotedRun[] {
  return INFINITARY_USER_DATA_FOLDERS.flatMap((name) => {
    const folder = join(dirname(userData), name);
    return [notedRun(folder), notedRun(join(folder, "work"))].filter((run) => run !== undefined);
  });
}

/**
 * The processes among `runs` that still run. A note a crash left names a
 * number another program may have now, which was born after the note.
 */
export function livingRuns(
  runs: readonly NotedRun[],
  byPid: ReadonlyMap<number, ProcessReading>,
): number[] {
  return runs.flatMap(({ pid, startedAt }) => {
    const row = byPid.get(pid);
    if (!row || row.exited) return [];
    return row.bornMs !== undefined && row.bornMs > startedAt + BIRTH_SLACK_MS ? [] : [pid];
  });
}

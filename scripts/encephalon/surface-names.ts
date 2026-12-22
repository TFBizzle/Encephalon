/**
 * The surface-name ledger of Encephalon: every Infinitary surface name the
 * files git sees is classified, so a new one cannot slip in unclassified.
 * Shaped like upstream's scripts/old-names.ts, which watches the old
 * Firstmate 3000 names. The conversion inventory is
 * docs/encephalon/4-conversion-and-interface.md, section 11 ("rename the
 * surface, not the plumbing").
 *
 * A name is classified two ways, first match wins:
 *
 *   rules    the first RULES entry that takes it: plumbing kept on purpose,
 *            the official app read on purpose, history, upstream text kept,
 *            or parked phone code (classified only, never edited).
 *   ledger   a name no rule takes is listed in surface-names.ledger.json with
 *            how many times it stands in its file. The ledger's class is
 *            "open": a name the conversion has not changed yet, seeded from
 *            main. A name the ledger does not cover, or one whose count
 *            rose, fails the check: rename it, or classify it with a rule
 *            that says why it stays.
 *
 * Plain Node type stripping, no install.
 *
 *   node scripts/encephalon/surface-names.ts            exits 1 naming each unclassified name and each ledger row
 *                                                       that counts more names than the scan finds
 *   node scripts/encephalon/surface-names.ts --counts   counts by family and class
 *   node scripts/encephalon/surface-names.ts --list     every name with its class and where it is
 *   node scripts/encephalon/surface-names.ts --rev <commit>   reads that commit's tree, not the working copy
 *   node scripts/encephalon/surface-names.ts --seed     rewrites the ledger from the working copy: on main only,
 *                                                       a sync classifies its names by hand (upstream-sync.md, step 5)
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type SurfaceClass = "plumbing" | "official" | "history" | "upstream" | "parked" | "open";

type Family = {
  id: string;
  pattern: RegExp;
  /** Only in code, not in Markdown, and never in a word catalog. */
  codeStrings?: boolean;
};

export const FAMILIES: readonly Family[] = [
  {
    id: "code-string",
    // A quoted string in code that holds the name, whichever quote it uses.
    pattern: /"[^"\n]*Infinitary[^"\n]*"|'[^'\n]*Infinitary[^'\n]*'|`[^`\n]*Infinitary[^`\n]*`/g,
    codeStrings: true,
  },
  { id: "host", pattern: /getinfinitary\.com/g },
  { id: "bundle-id", pattern: /com\.getinfinitary(?:\.[A-Za-z0-9_]+)*/g },
  { id: "port", pattern: /(?<![0-9])4762[34](?![0-9])/g },
  { id: "service", pattern: /_infinitary\._tcp/g },
  {
    id: "file-name",
    pattern: /Infinitary\.app|infinitary\.(?:AppImage|deb|rpm)|\/opt\/infinitary|infinitary-update|[Ii]nfinitary-(?:\$\{|<|\d)/g,
  },
  { id: "user-agent", pattern: /Infinitary\/(?:<|\$\{|\d)/g },
  { id: "data-folder", pattern: /(?<=["'`/])infinitary(?:-dev)?(?=["'`/])/g },
  // The updater's own output lines, which a test or a reader matches by name.
  { id: "updater-token", pattern: /\binfinitary:[a-z]+=/g },
];

/** Word catalogs: the words the app and docs show, which the sync keeps as upstream wrote them. */
const CATALOG =
  /^(docs-site\/words\/|docs-site\/src\/content\/i18n\/|src\/shared\/i18n\/messages\/|\.claude\/skills\/infinitary-design\/copy\/)|\.lproj\//;

/** A rule: the first that matches a name classifies it. */
export type Rule = {
  class: Exclude<SurfaceClass, "open">;
  why: string;
  /** The file's path, from the repository root. */
  path?: RegExp;
  /** The name itself. */
  name?: RegExp;
  /** The whole line it is on. */
  line?: RegExp;
  families?: readonly string[];
};

export const RULES: readonly Rule[] = [
  {
    class: "parked",
    why: "the phone apps are parked: classified only, edited when the phone work resumes",
    path: /^(ios|android)\//,
  },
  {
    class: "parked",
    why: "the phone apps' build, test and release tooling and their docs: parked with the apps, classified only",
    path: /^(scripts\/(affected-phone|android-|generate-phone|phone-|release-phone\.sh|app-store(-pictures)?\.ts|render-phone-icon|test-phone|virtual-mac\/phone)|tests\/(affected-android|android-|encephalon-android|phone-|app-store\.test\.ts|fixtures\/(phone|android)-|helpers\/phone)|packaging\/(phone-|play-store|app-store)|docs\/(ios|android|android-build|phone-push)\.md$|docs-site\/src\/content\/docs\/([a-z-]+\/)?iphone-and-ipad\.md$)/,
  },
  {
    class: "parked",
    why: "a path into the parked iPhone app, which desktop scripts and their tests name: parked on the lines that name it",
    line: /ios\/Infinitary\//,
  },
  {
    class: "parked",
    why: "the phone apps' names in the desktop's message compiler and its test: parked on the lines that name a phone app",
    path: /^(scripts\/generate-messages\.ts|tests\/generate-messages\.test\.ts)$/,
    line: /ios\/Infinitary|InfinitaryKit|InfinitaryApp|com\.getinfinitary\.kit/,
  },
  {
    class: "history",
    why: "published or recorded: release notes, the changelog and notice, the conversion's planning records and the rename's record",
    path: /^(release-notes\/|CHANGELOG\.md$|NOTICE$|docs\/encephalon\/|docs\/infinitary-rename\.md$|src\/shared\/contract-changes\/)/,
  },
  {
    class: "history",
    why: "recorded data, which the replay and the scorers read as it was; fixture code is not recorded data",
    path: /^tests\/fixtures\/.*\.(json|jsonl|txt|log|md)$/,
  },
  {
    class: "history",
    why: "a comment that cites Infinitary's port or service to say why Encephalon's own differs (docs/encephalon, A14 to A16)",
    line: /never Infinitary's|Infinitary's 4762/,
    families: ["port", "service"],
  },
  {
    class: "upstream",
    why: "the sync recipe names the upstream spellings it replaces in a release's added lines",
    path: /^scripts\/encephalon\/sync-recipe\.json$/,
  },
  {
    class: "upstream",
    why: "word catalogs, prompts and component notes upstream wrote, kept as they were (the sync rule)",
    path: CATALOG,
  },
  {
    class: "upstream",
    why: "a prompt upstream wrote for a model, kept as it was (the sync rule)",
    path: /^\.claude\/skills\/.*\.prompt\.md$/,
  },
  {
    class: "plumbing",
    why: "crew task command names and the copies a crewmate's path finds them by (§11 E)",
    path: /^resources\/axi-bin\//,
  },
  {
    class: "plumbing",
    why: "this check and its test, which name the names they find, as upstream's old-names.ts names its own",
    path: /^(scripts\/encephalon\/surface-names\.ts|tests\/surface-names\.test\.ts)$/,
  },
  {
    class: "plumbing",
    why: "CI workflow names, branch and ref names that point at no one outside the project (§11 E)",
    path: /^\.github\/workflows\//,
    families: ["code-string", "data-folder"],
  },
  {
    class: "plumbing",
    why: "the git ref namespaces the app keeps its practice, checkout and hand-over refs under, which point at no one outside the project (§11 E)",
    line: /refs\/(worktree\/)?infinitary\b/,
    families: ["data-folder"],
  },
  {
    class: "plumbing",
    why: "the product-name swap table, its script and its test, which name the names they swap, as this check names its own (§11 E)",
    path: /^(product-name\.json|scripts\/product-name\.ts|tests\/product-name\.test\.ts)$/,
  },
  {
    class: "plumbing",
    why: "a shell's process label, which points at no one (§11 E)",
    path: /^src\/core\/(helper\/update|update\/linuxInstall)\.ts$/,
    families: ["data-folder", "file-name"],
    name: /^(infinitary|infinitary-update)$/,
  },
  {
    class: "official",
    why: "the official app's data folders, which Encephalon reads on purpose so it leaves the official app's keys and sign-ins alone",
    path: /^(src\/shared\/userDataFolders\.ts|src\/core\/placed\/infinitaryBeside\.ts|src\/main\/reset\/outside\.ts|src\/core\/files\/fileReach\.ts)$/,
  },
  {
    class: "official",
    why: "the official app's share page, its build script and its tests, which Encephalon publishes nowhere; the app's own share service address is switched off (docs/encephalon/4-conversion-and-interface.md, B14)",
    path: /^(scripts\/build-share-page\.ts|src\/share-page\/|tests\/share-page\/)/,
  },
  {
    class: "official",
    why: "the official app's maker's website, which the app opens only where a switch allows it; Encephalon's switch keeps it off",
    path: /^src\/shared\/sitePages\.ts$/,
    families: ["host"],
  },
];

export type Hit = { family: string; name: string; at: number };

/**
 * Every name on one line, in position order. Where one name sits inside a
 * longer name at the same spot, the longer one stands and the shorter does not
 * count, so `"Infinitary.app"` is one code string, not a code string and a file name.
 */
export function hitsIn(path: string, line: string): Hit[] {
  const codeFile = !path.endsWith(".md") && !CATALOG.test(path);
  const found: Hit[] = [];
  for (const family of FAMILIES) {
    if (family.codeStrings && !codeFile) continue;
    for (const match of line.matchAll(family.pattern))
      found.push({ family: family.id, name: match[0], at: match.index ?? 0 });
  }
  return found
    .filter(
      (one) =>
        !found.some(
          (other) =>
            other !== one &&
            other.name.length > one.name.length &&
            other.at <= one.at &&
            other.at + other.name.length >= one.at + one.name.length,
        ),
    )
    .sort((a, b) => a.at - b.at);
}

/** The rule that takes one name where it stands, or null when none does. */
export function ruleFor(
  path: string,
  line: string,
  hit: Hit,
): { class: Exclude<SurfaceClass, "open">; why: string } | null {
  for (const rule of RULES) {
    if (rule.families && !rule.families.includes(hit.family)) continue;
    if (rule.path && !rule.path.test(path)) continue;
    if (rule.name && !rule.name.test(hit.name)) continue;
    if (rule.line && !rule.line.test(line)) continue;
    return { class: rule.class, why: rule.why };
  }
  return null;
}

export type LedgerRow = {
  path: string;
  line: number;
  family: string;
  name: string;
  class: SurfaceClass | null;
  why: string | null;
};

export type LedgerEntry = { path: string; family: string; name: string; count: number };

export const LEDGER_FILE = "scripts/encephalon/surface-names.ledger.json";
/** The ledger names every name it lists, so the scan never reads it. */
const LEDGER_EXCLUDE = `:(exclude)${LEDGER_FILE}`;

const OPEN_WHY =
  "a name the conversion has not changed yet, seeded from main: rename it, or classify it with a rule that says why it stays";

/**
 * A loose first pass for git grep, which has no lookbehind: every line any
 * family could match. The families' own patterns decide.
 */
const GREP = "infinitary|4762[34]";

/** One name where it stands: its file, line and the line's text. */
export type Scanned = { path: string; line: number; hit: Hit; text: string };

/** The names one line holds, as a scan would report them. */
export function scanLine(path: string, text: string, line = 1): Scanned[] {
  return hitsIn(path, text).map((hit) => ({ path, line, hit, text }));
}

/** Every name at the working copy (tracked and new, not ignored) or at one commit's tree. */
export function scan(root: string, rev?: string): Scanned[] {
  const args = rev
    ? ["grep", "-n", "-I", "-i", "-E", GREP, rev, "--", ".", LEDGER_EXCLUDE]
    : ["grep", "--untracked", "-n", "-I", "-i", "-E", GREP, "--", ".", LEDGER_EXCLUDE];
  let out = "";
  try {
    out = execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 });
  } catch (error) {
    // No match at all exits 1.
    if ((error as { status?: number }).status !== 1) throw error;
  }
  const found: Scanned[] = [];
  const prefix = rev ? `${rev}:` : "";
  for (const raw of out.split("\n")) {
    const body = prefix && raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
    const first = body.indexOf(":");
    const second = body.indexOf(":", first + 1);
    if (first < 0 || second < 0) continue;
    const path = body.slice(0, first);
    const line = Number(body.slice(first + 1, second));
    const text = body.slice(second + 1);
    for (const hit of hitsIn(path, text)) found.push({ path, line, hit, text });
  }
  return found;
}

export function readLedger(root: string): LedgerEntry[] {
  try {
    const rows = JSON.parse(readFileSync(resolve(root, LEDGER_FILE), "utf8")) as [string, string, string, number][];
    return rows.map(([path, family, name, count]) => ({ path, family, name, count }));
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return [];
    throw error;
  }
}

const keyOf = (path: string, family: string, name: string) => `${path}\t${family}\t${name}`;

/** How many names no rule takes, per file, family and name. */
function unruledCounts(found: Scanned[]): Map<string, number> {
  const unruled = new Map<string, number>();
  for (const { path, hit, text } of found) {
    if (ruleFor(path, text, hit)) continue;
    const key = keyOf(path, hit.family, hit.name);
    unruled.set(key, (unruled.get(key) ?? 0) + 1);
  }
  return unruled;
}

/** The pure part of the check: the rules first, then the ledger's counts for what no rule takes. */
export function classifyScan(found: Scanned[], entries: LedgerEntry[]): LedgerRow[] {
  const ledgered = new Map<string, number>();
  for (const entry of entries) ledgered.set(keyOf(entry.path, entry.family, entry.name), entry.count);
  const unruled = unruledCounts(found);
  const rows = found.map(({ path, line, hit, text }) => {
    const rule = ruleFor(path, text, hit);
    return {
      path,
      line,
      family: hit.family,
      name: hit.name,
      class: rule?.class ?? null,
      why: rule?.why ?? null,
    };
  });
  // A ledger entry covers as many names as it counts; a rise past that is new.
  return rows.map((row) => {
    if (row.class !== null) return row;
    const key = keyOf(row.path, row.family, row.name);
    const covered = (ledgered.get(key) ?? 0) >= (unruled.get(key) ?? 0);
    return covered ? { ...row, class: "open" as const, why: OPEN_WHY } : row;
  });
}

/**
 * The ledger rows that count more names than the scan still finds: a renamed
 * name whose row kept its count, which a later sync could bring back unnoticed.
 */
export function staleRows(found: Scanned[], entries: LedgerEntry[]): LedgerEntry[] {
  const unruled = unruledCounts(found);
  return entries.filter((entry) => entry.count > (unruled.get(keyOf(entry.path, entry.family, entry.name)) ?? 0));
}

/** The ledger a working copy would write: every name no rule takes, counted. */
export function seedEntries(root: string): LedgerEntry[] {
  const counts = new Map<string, LedgerEntry>();
  for (const { path, hit, text } of scan(root)) {
    if (ruleFor(path, text, hit)) continue;
    const key = `${path}\t${hit.family}\t${hit.name}`;
    const entry = counts.get(key) ?? { path, family: hit.family, name: hit.name, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  return [...counts.values()].sort((a, b) =>
    `${a.path}\t${a.family}\t${a.name}`.localeCompare(`${b.path}\t${b.family}\t${b.name}`),
  );
}

function main(argv: string[]): number {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  if (argv.includes("--seed")) {
    const entries = seedEntries(root);
    // One entry per line, so a change to the ledger reads as a change to its names.
    const body = entries.map((e) => `  ${JSON.stringify([e.path, e.family, e.name, e.count])}`).join(",\n");
    writeFileSync(resolve(root, LEDGER_FILE), `[\n${body}\n]\n`);
    console.log(`surface-names: ledger seeded with ${entries.length} entries`);
    return 0;
  }
  const revIndex = argv.indexOf("--rev");
  const rev = revIndex >= 0 ? argv[revIndex + 1] : undefined;
  const found = scan(root, rev);
  const entries = readLedger(root);
  const rows = classifyScan(found, entries);
  if (argv.includes("--list")) {
    for (const row of rows)
      console.log(`${row.class ?? "UNCLASSIFIED"}\t${row.family}\t${row.name}\t${row.path}:${row.line}`);
    return 0;
  }
  if (argv.includes("--counts")) {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = `${row.family}\t${row.class ?? "UNCLASSIFIED"}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [key, count] of [...counts].sort())
      console.log(`${String(count).padStart(6)}  ${key}`);
    console.log(`${String(rows.length).padStart(6)}  every name`);
    return 0;
  }
  const stale = staleRows(found, entries);
  for (const entry of stale)
    console.error(
      `${LEDGER_FILE}: ${entry.path} lists ${entry.count} ${entry.family} ${entry.name} but the scan finds fewer; lower its count or delete the row`,
    );
  const unclassified = rows.filter((row) => row.class === null);
  if (stale.length === 0 && unclassified.length === 0) {
    console.log(`surface-names: ${rows.length} name(s), every one classified`);
    return 0;
  }
  for (const row of unclassified)
    console.error(
      `${row.path}:${row.line}: ${row.name} (${row.family}) is an Infinitary surface name no rule or ledger entry classifies; rename it to Encephalon's, or add the rule that says why it stays (scripts/encephalon/surface-names.ts)`,
    );
  console.error(
    `surface-names: ${unclassified.length} unclassified of ${rows.length}, ${stale.length} stale ledger row(s)`,
  );
  return 1;
}

// An exit code, not process.exit: on macOS a pipe takes the list as it is
// written, and exiting at once would cut it short.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));

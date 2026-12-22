import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyScan, hitsIn, LEDGER_FILE, readLedger, ruleFor, scan, staleRows } from "./surface-names.ts";

/**
 * The upstream sync's checked recipe of this fork's differences, replayed on a merged release before its first push
 * (docs/encephalon/2-fork-and-workflow.md, "The sync recipe"). Four steps, in the order the sync needs them:
 *
 *   renames    the names this fork changed, applied to the lines the release added and to the few places the
 *              recipe lists, and to nothing else
 *   profile    the switch profile: both sections agree, no switch is hard-coded again, no folded-in file is back
 *   generated  no conflict is left in a generated file; regenerating happens on GitHub, never here
 *   surface    the surface-name check, with the ledger rows the renames emptied lowered (never raised)
 *
 * Plain Node type stripping, no install. It reads the tree as text and runs nothing from it.
 *
 *   node scripts/encephalon/sync-recipe.ts [--base origin/main] [--check]
 *
 * Exit 0: the tree needs nothing more. Exit 3: the recipe edited the tree (commit it) or found words only a person
 * can write (listed). With --check nothing is written; exit 3 means the recipe would edit or found a gap.
 */

export type Rename = {
  id: string;
  why: string;
  source: string;
  /** "test" for every test file, or the exact files whose added lines this applies to. */
  files: "test" | string[];
  find: string;
  replace: string;
  /** A name the replacement uses, imported from @shared/codeNames. */
  import?: string;
  /** The line must also match this, so a name that is plumbing elsewhere is left alone. */
  lineHas?: string;
};

export type Place = {
  id: string;
  why: string;
  source: string;
  file: string;
  find: string;
  replace: string;
  count: number;
  /** A name the replacement uses, imported from @shared/codeNames. */
  import?: string;
};

export type Recipe = {
  maxEdits: number;
  renames: Rename[];
  places: Place[];
  profile: { file: string; mustStayDeleted: string[]; switchConstants: string[] };
  languages: { source: string; root: string; productName: string };
};

/** biome.json's lineWidth. */
const LINE_WIDTH = 100;

const HERE = dirname(fileURLToPath(import.meta.url));

export function readRecipe(dir = HERE): Recipe {
  return JSON.parse(readFileSync(join(dir, "sync-recipe.json"), "utf8")) as Recipe;
}

const TEST_FILE =
  /(^|\/)[^/]+\.(test|spec)\.[cm]?[jt]sx?$|^tests\/|(^|\/)__tests__\//;
/** Words, pictures and the phone apps are the sync's own business: the build swaps the words, the phones are parked. */
const NEVER = /^(docs-site|ios|android)\/|^src\/shared\/i18n\/|^\.claude\/|^scripts\/encephalon\//;

export function isTestFile(path: string): boolean {
  return TEST_FILE.test(path) && !NEVER.test(path);
}

/** A line's text after every rename that applies to it, and the ids that applied. */
export function renameLine(
  recipe: Recipe,
  path: string,
  line: string,
): { text: string; applied: string[]; imports: string[] } {
  // A line the surface rules keep as history (recorded data) or parked (phone code, edited only when that work resumes) is never a line to swap names in.
  if (hitsIn(path, line).some((hit) => ["history", "parked"].includes(ruleFor(path, line, hit)?.class ?? ""))) {
    return { text: line, applied: [], imports: [] };
  }
  let text = line;
  const applied: string[] = [];
  const imports: string[] = [];
  for (const rename of recipe.renames) {
    if (rename.files === "test" ? !isTestFile(path) : !rename.files.includes(path)) continue;
    if (rename.lineHas && !new RegExp(rename.lineHas).test(text)) continue;
    const next = text.replace(new RegExp(rename.find, "g"), rename.replace);
    if (next !== text) {
      text = next;
      applied.push(rename.id);
      if (rename.import) imports.push(rename.import);
    }
  }
  return { text, applied, imports };
}

/** The lines a diff adds, by file: what the release brought that the base did not have. */
export function addedLines(diff: string): Map<string, Set<number>> {
  const added = new Map<string, Set<number>>();
  let file = "";
  let next = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("+++ ")) {
      file = raw.startsWith("+++ b/") ? raw.slice(6) : "";
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      next = Number(hunk[1]);
      continue;
    }
    if (!file || raw.startsWith("---")) continue;
    if (raw.startsWith("+")) {
      const set = added.get(file) ?? new Set<number>();
      set.add(next);
      added.set(file, set);
      next += 1;
    }
  }
  return added;
}

export type FileEdit = { path: string; line: number; ids: string[]; grew: number };

/** The renames for one file's text, applied to its added lines only. */
export function renameFile(
  recipe: Recipe,
  path: string,
  text: string,
  lines: ReadonlySet<number>,
): { text: string; edits: FileEdit[] } {
  const parts = text.split("\n");
  const edits: FileEdit[] = [];
  const imports = new Set<string>();
  for (const number of lines) {
    const current = parts[number - 1];
    if (current === undefined) continue;
    const done = renameLine(recipe, path, current);
    if (done.applied.length === 0) continue;
    parts[number - 1] = done.text;
    for (const name of done.imports) imports.add(name);
    edits.push({ path, line: number, ids: done.applied, grew: current.length <= LINE_WIDTH && done.text.length > LINE_WIDTH ? done.text.length : 0 });
  }
  let result = parts.join("\n");
  for (const name of imports) result = withImport(result, name);
  return { text: result, edits };
}

export type PlaceState = "applied" | "already" | "moved";

/** Puts the import a place's replacement needs: into @shared/codeNames' braces when there is one, else a line after the last import. */
export function withImport(text: string, name: string): string {
  if (new RegExp(`import[^;]*\\b${name}\\b[^;]*from`).test(text)) return text;
  const braces = /import \{([^}]*)\} from "@shared\/codeNames";/.exec(text);
  if (braces) {
    const names = (braces[1] ?? "")
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean);
    const merged = [...names, name].sort((a, b) => a.localeCompare(b));
    return text.replace(braces[0], `import { ${merged.join(", ")} } from "@shared/codeNames";`);
  }
  const lines = text.split("\n");
  let last = -1;
  lines.forEach((line, i) => {
    if (/^import .* from ".*";$/.test(line) || /^} from ".*";$/.test(line)) last = i;
  });
  lines.splice(last + 1, 0, `import { ${name} } from "@shared/codeNames";`);
  return lines.join("\n");
}

/** One listed place: applied, already as the fork has it, or moved (upstream changed the lines the recipe expects). */
export function applyPlace(place: Place, text: string): { text: string; state: PlaceState } {
  const found = text.split(place.find).length - 1;
  if (found === place.count) {
    const replaced = text.split(place.find).join(place.replace);
    return { text: place.import ? withImport(replaced, place.import) : replaced, state: "applied" };
  }
  if (found === 0 && text.includes(place.replace)) return { text, state: "already" };
  return { text, state: "moved" };
}

/** A message is a string, or a plural object whose forms differ by language. */
type Message = string | { plural: string; [form: string]: string };
type Catalog = Record<string, Message>;
const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;
/** Every placeholder a message fills, and a plural's selector, as scripts/generate-messages.ts counts them. */
const placeholderSet = (message: Message): Set<string> => {
  const forms = typeof message === "string" ? [message] : Object.entries(message).filter(([key]) => key !== "plural").map(([, form]) => form);
  const names = new Set(forms.flatMap((form) => [...form.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "")));
  if (typeof message !== "string") names.add(message.plural);
  return names;
};
const wordsOf = (message: Message) => (typeof message === "string" ? message : (message.other ?? message.plural));

export type LanguageGap = { language: string; file: string; key: string; english?: string; problem: string };

/**
 * Words only a person can write: a language that lacks a message this fork's English holds, a message whose
 * placeholders differ from the English one, and a language the product name rewording lacks.
 */
export function languageGaps(root: string, recipe: Recipe): LanguageGap[] {
  const { source, root: dir, productName } = recipe.languages;
  const base = resolve(root, dir);
  const languages = readdirSync(base).filter((name) => statSync(join(base, name)).isDirectory());
  const files = readdirSync(join(base, source)).filter((name) => name.endsWith(".json"));
  const gaps: LanguageGap[] = [];
  for (const language of languages.filter((name) => name !== source)) {
    for (const file of files) {
      const english = readJson<Catalog>(join(base, source, file));
      const own = existsSync(join(base, language, file))
        ? readJson<Catalog>(join(base, language, file))
        : {};
      for (const [key, value] of Object.entries(english)) {
        if (!(key in own)) {
          gaps.push({ language, file, key, english: wordsOf(value), problem: "missing" });
          continue;
        }
        const wanted = [...placeholderSet(value)].sort().join(", ");
        const held = [...placeholderSet(own[key] ?? "")].sort().join(", ");
        if (wanted !== held)
          gaps.push({ language, file, key, english: wordsOf(value), problem: `fills {${held}} where English fills {${wanted}}` });
      }
      for (const key of Object.keys(own))
        if (!(key in english)) gaps.push({ language, file, key, problem: "not in the English catalog; remove it" });
    }
  }
  const rule = readJson<{ reword: Record<string, { words: Record<string, string> }> }>(resolve(root, productName));
  for (const [id, reword] of Object.entries(rule.reword))
    for (const language of languages)
      if (!(language in reword.words))
        gaps.push({ language, file: productName, key: id, problem: "no reworded words" });
  return gaps;
}

export type ProfileProblem = { what: string; detail: string };

export function profileProblems(
  root: string,
  recipe: Recipe,
): ProfileProblem[] {
  const problems: ProfileProblem[] = [];
  const profile = readJson<{ encephalon: Record<string, unknown>; upstream: Record<string, unknown> }>(
    resolve(root, recipe.profile.file),
  );
  const a = Object.keys(profile.encephalon).sort().join(",");
  const b = Object.keys(profile.upstream).sort().join(",");
  if (a !== b)
    problems.push({ what: "sections differ", detail: `encephalon has ${a}; upstream has ${b}` });
  for (const file of recipe.profile.mustStayDeleted)
    if (existsSync(resolve(root, file)))
      problems.push({
        what: "a folded-in file is back",
        detail: `${file}: delete it, and carry its change into ${recipe.profile.file} only when it should go there`,
      });
  const names = recipe.profile.switchConstants.join("|");
  // git grep -E on a Mac has no \b; the class below is the word boundary both builds read.
  for (const hit of gitGrep(root, `(${names})[[:space:]]*(:[^=]+)?=[[:space:]]*(true|false)([^[:alnum:]_]|$)`))
    problems.push({ what: "a switch is hard-coded", detail: `${hit}: read it from the profile (src/shared/encephalonProfile.ts)` });
  return problems;
}

function gitGrep(root: string, pattern: string): string[] {
  try {
    return execFileSync("git", ["grep", "-n", "-I", "-E", pattern, "--", "src", "scripts"], {
      cwd: root,
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean);
  } catch (error) {
    if ((error as { status?: number }).status === 1) return [];
    throw error;
  }
}

function git(root: string, args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 });
}

/** Files that still hold a conflict marker. */
export function conflictMarkers(root: string): string[] {
  try {
    return git(root, ["grep", "-l", "-I", "-E", "^(<{7} |>{7} )", "--", ".", ":(exclude)tests/"])
      .split("\n")
      .filter(Boolean);
  } catch (error) {
    if ((error as { status?: number }).status === 1) return [];
    throw error;
  }
}

function main(argv: string[]): number {
  const root = process.cwd();
  const check = argv.includes("--check");
  const baseIndex = argv.indexOf("--base");
  const base = (baseIndex >= 0 ? argv[baseIndex + 1] : undefined) ?? "origin/main";
  const recipe = readRecipe();
  let asks = 0;
  const say = (line: string) => console.log(line);

  say(`sync-recipe: step 1, renames, against ${base}`);
  const diff = git(root, ["diff", "--text", "--no-ext-diff", "--no-textconv", "-U0", "--find-renames", "--diff-filter=AMR", base]);
  const added = addedLines(diff);
  // One text per file, so a second edit of a file builds on the first and never replaces it.
  const pending = new Map<string, string>();
  let edits = 0;
  for (const [path, lines] of added) {
    if (!existsSync(resolve(root, path))) continue;
    const original = readFileSync(resolve(root, path), "utf8");
    // The diff is read as text, so a binary file would come back changed from the utf8 round trip.
    if (original.includes("\0")) continue;
    const done = renameFile(recipe, path, original, lines);
    if (done.edits.length === 0) continue;
    pending.set(path, done.text);
    for (const edit of done.edits) {
      say(`  ${edit.path}:${edit.line} ${edit.ids.join(", ")}`);
      // The formatter needs an install a sync never makes, so a line the recipe lengthens is wrapped by hand.
      if (edit.grew > 0) {
        say(`    ${edit.grew} columns: wrap it as the formatter would (${LINE_WIDTH} at most)`);
        asks += 1;
      }
    }
    edits += done.edits.length;
  }
  for (const place of recipe.places) {
    const file = resolve(root, place.file);
    if (relative(root, file).startsWith("..")) throw new Error(`${place.id}: ${place.file} is outside the tree`);
    if (!existsSync(file)) {
      say(`  ${place.file}: not in the tree, ${place.id} skipped`);
      continue;
    }
    const done = applyPlace(place, pending.get(place.file) ?? readFileSync(file, "utf8"));
    if (done.state === "applied") {
      pending.set(place.file, done.text);
      edits += 1;
      say(`  ${place.file} ${place.id}`);
    } else if (done.state === "moved") {
      asks += 1;
      say(`  ${place.file}: ${place.id} no longer matches the lines upstream left; fix it by hand and update the recipe`);
    }
  }
  if (edits > recipe.maxEdits) {
    console.error(`sync-recipe: ${edits} edits pass the ${recipe.maxEdits} the recipe allows; nothing written`);
    return 1;
  }
  if (!check) for (const [path, text] of pending) writeFileSync(resolve(root, path), text);
  if (edits > 0) asks += 1;
  say(`  ${edits} edit(s)${check ? " (not written)" : ""}`);

  say("sync-recipe: step 2, switch profile");
  const problems = profileProblems(root, recipe);
  for (const problem of problems) say(`  ${problem.what}: ${problem.detail}`);
  asks += problems.length;
  const gaps = languageGaps(root, recipe);
  for (const gap of gaps)
    say(`  words ${gap.language}/${gap.file} ${gap.key}: ${gap.problem}${gap.english ? ` (English: ${gap.english})` : ""}`);
  asks += gaps.length;

  say("sync-recipe: step 3, generated files");
  const unmerged = git(root, ["diff", "--name-only", "--diff-filter=U"]).split("\n").filter(Boolean);
  for (const file of unmerged) say(`  unmerged: ${file}`);
  const marked = conflictMarkers(root);
  for (const file of marked) say(`  conflict marker left in ${file}`);
  asks += unmerged.length + marked.length;
  say("  regenerating runs on GitHub (.github/workflows/sync-regenerate.yml), never here");

  say("sync-recipe: step 4, surface names");
  const found = scan(root);
  const entries = readLedger(root);
  const stale = staleRows(found, entries);
  if (stale.length > 0 && !check) lowerLedger(root, found, entries);
  for (const row of stale) say(`  ledger ${check ? "would lower" : "lowered"}: ${row.path} ${row.family} ${row.name}`);
  const unclassified = classifyScan(found, readLedger(root)).filter((row) => row.class === null);
  for (const row of unclassified) say(`  unclassified: ${row.path}:${row.line} ${row.name} (${row.family})`);
  asks += unclassified.length + (check ? stale.length : 0) + (!check && stale.length > 0 ? 1 : 0);

  say(asks === 0 ? "sync-recipe: nothing left to do" : `sync-recipe: ${asks} item(s) to commit or settle by hand, then run it again`);
  return asks === 0 ? 0 : 3;
}

/** Lowers or deletes each ledger row the scan no longer fills; never adds one, never raises a count. */
function lowerLedger(root: string, found: ReturnType<typeof scan>, entries: ReturnType<typeof readLedger>): void {
  const counts = new Map<string, number>();
  for (const { path, hit, text } of found) {
    if (ruleFor(path, text, hit)) continue;
    const key = `${path}\t${hit.family}\t${hit.name}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const kept = entries
    .map((entry) => ({ ...entry, count: Math.min(entry.count, counts.get(`${entry.path}\t${entry.family}\t${entry.name}`) ?? 0) }))
    .filter((entry) => entry.count > 0);
  const body = kept.map((e) => `  ${JSON.stringify([e.path, e.family, e.name, e.count])}`).join(",\n");
  writeFileSync(resolve(root, LEDGER_FILE), `[\n${body}\n]\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));

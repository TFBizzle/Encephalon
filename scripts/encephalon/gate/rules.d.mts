export type Finding = { rule: string; detail: string; files: string[] };
export type Changed = { path: string; status: string; mode: string; blob: string };
export type Sides = { path: string; base: string | null; head: string | null };
export type PacketPart = { id: string; sha256: string };
export type Review = {
  reviewer: { maker: string; model: string };
  parts: (PacketPart & { verdict: string; concerns?: { file?: string; concern: string }[] })[];
};
export type RegistryDocument = { time?: Record<string, string>; versions?: Record<string, { dist?: { integrity?: string } }> } | null;

export const WAIT_DAYS: number;
export const UPSTREAM_REPO: string;
export const UPSTREAM_URL: string;
export const STABLE_TAG: RegExp;
export const CHECK_NAME: string;
export const APPROVAL_LABEL_PREFIX: string;
export function approvalLabel(headSha: string): string;
export function pathFindings(input: { landing: Changed[]; upstream?: Changed[] }): Finding[];
export function attributeStateFindings(files: { path: string; text: string }[]): Finding[];
export function yamlBlock(text: string | null, key: string): string[];
export function installScriptFindings(input: { manifests: Sides[]; changedPaths: string[]; workspace: { base: string | null; head: string | null } }): Finding[];
export function parseLockPackages(text: string | null): Map<string, string>;
export function registryPackage(key: string): { name: string; version: string } | null;
export function lockFindings(input: {
  base: string | null;
  head: string | null;
  registry: (name: string) => Promise<RegistryDocument>;
  advisories: (packages: { name: string; version: string }[]) => Promise<string[][]>;
  now: number;
  waitDays?: number;
}): Promise<Finding[]>;
export function workflowFindings(files: Sides[]): Finding[];
export function addedLineFindings(added: { path: string; text: string }[]): Finding[];
export function binaryFindings(files: { path: string; binary: boolean }[]): Finding[];
export function waitFinding(input: {
  tag: string;
  release: { draft?: boolean; prerelease?: boolean; published_at?: string | null } | null;
  committedAt: number;
  now: number;
  waitDays?: number;
}): { ask?: Finding; wait?: string };
export function decide(input: { findings: Finding[]; wait: string | null }): "ask" | "wait" | "pass";
export function reviewVerdict(input: { manifest: { parts: PacketPart[] }; reviews: Review[]; mergeModel: string }): { verdict: "ask" | "pass"; problems: string[] };
export type LandMerge = { commit: string; subject: string; parents: string[]; conflicts: string[] | null };
export function landVerdict(input: {
  head: string;
  rules: { base: string; head: string; verdict: string; approved: boolean } | null;
  manifest: { base: string; head: string } | null;
  review: { verdict: string; problems: string[] } | null;
  merges: LandMerge[];
  baseOnMain: boolean;
}): { verdict: "ask" | "pass"; reasons: { kind: string; detail: string; files: string[] }[]; asksFirst: string | null };

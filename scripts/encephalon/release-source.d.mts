export function tagVersion(ref: string | undefined): string;
export function resolveVersion(input: {
  ref?: string;
  releaseVersion?: string;
  packageVersion?: string;
  packageJsonVersion?: string;
}): string;
export function nameCarries(name: string, version: string): boolean;
export function checkNames(version: string, files: string[]): void;
export function filesRunBy(workflowText: string, job: string): string[];
export function checkPaths(
  workflowText: string,
  jobs: string[],
  exists: (file: string) => boolean,
  ref: string,
): void;
export function main(argv: string[], env: Record<string, string | undefined>, folder?: string): string;

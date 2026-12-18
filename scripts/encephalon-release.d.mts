export function checkSums(folder: string, sumsText: string, required?: string[]): Promise<string[]>;
export function parseReceipt(
  reading: string,
): { request: string; state: string; exitCode?: number } | null;
export function receiptOutcome(
  receipt: { request: string; state: string; exitCode?: number } | null,
): "wait" | "done" | "failed";
export function parseTags(reading: string): Map<string, string>;
export function checkNumbering(tags: Map<string, string>, version: string, commit: string): void;

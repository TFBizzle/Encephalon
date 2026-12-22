import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

/** Runs the files in name order, so the two that keep memory start first. */
class ByName extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    return [...files].sort((a, b) => a.moduleId.localeCompare(b.moduleId));
  }
}

// Runs of their own for tests/shared-worker-memory.test.ts: forks workers shared
// across files, as the in-memory cohorts share theirs, as many and under the limit
// the test names.
export default defineConfig({
  test: {
    root: __dirname,
    include: ["*.fixture.ts"],
    pool: "forks",
    isolate: false,
    maxWorkers: Number(process.env.INFINITARY_SHARED_WORKER_WORKERS),
    vmMemoryLimit: Number(process.env.INFINITARY_SHARED_WORKER_LIMIT),
    sequence: { sequencer: ByName },
  },
});

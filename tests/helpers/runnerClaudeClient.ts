import { join } from "node:path";
import { settingFrom } from "../../src/shared/envSettings";

/**
 * The Claude client a test run's code may start. The app's resolver
 * (`resolveClaudeExecutable`, src/core/claude/claudeCli.ts) otherwise finds
 * the client this computer has installed, in the installers' folders or on
 * PATH, and the app runs it on its default login: the person's HOME and no
 * CLAUDE_CONFIG_DIR. A test whose code reads a version, a sign-in or a model
 * list through it would start the person's own Claude Code on their own
 * login, and its scratch folder would be left in the run's temp root.
 *
 * So a run that names no client names a path nothing is at, which the
 * resolver reads as no client, never a fallback, as on a CI runner, where
 * none is installed. Every worker, and every program a test starts, inherits
 * it. A run started with a client named keeps it: a run with a recording
 * stand-in names one, and so does a run of a probe that drives the installed
 * client on purpose. A test that needs a client names its own, as the boxed
 * sessions' stand-in does (tests/e2e/mockClaudeClient.ts).
 *
 * Returns what undoes it, for the run's teardown.
 */
export function holdRunnerClaudeClient(
  root: string,
  env: NodeJS.ProcessEnv = process.env,
): () => void {
  // A blank name is no name: the resolver reads it as unset and looks for
  // the installed client, so the run's own name replaces it.
  if (settingFrom(env, "CLAUDE_CLI")?.trim()) return () => undefined;
  const previous = env.INFINITARY_CLAUDE_CLI;
  env.INFINITARY_CLAUDE_CLI = join(root, "no-claude-client", "claude");
  return () => {
    if (previous === undefined) delete env.INFINITARY_CLAUDE_CLI;
    else env.INFINITARY_CLAUDE_CLI = previous;
  };
}

import { afterEach, describe, expect, it } from "vitest";
import { configureGitSignIn, gitSignInEnv } from "../src/core/hostEnv";
import { leaveRunnerSession, withoutRunnerSession } from "./helpers/runnerSession";

/**
 * The maintainer's ask: the forge sign-in tests pass when run from a
 * crewmate's shell on a computer signed in to GitLab and Bitbucket
 * (`src/core/helper/signIns.forges.test.ts`). That shell is a child of the
 * app, so it carries the app's git half, and the tests read which hosts the
 * app resets from an environment that keeps the inherited resets too. The
 * shell here is built by the app's own `gitSignInEnv`, so a variable the
 * git half gains later is in it.
 */
describe("a test run started from a crewmate's shell", () => {
  afterEach(() => configureGitSignIn(undefined));

  it("begins without the git half the app handed that shell", () => {
    configureGitSignIn({
      askpass: "/Applications/Infinitary.app/Contents/Resources/git-askpass",
      signInDir: "/Users/ada/Library/Application Support/infinitary/forges",
      hosts: ["github.com", "gitlab.com", "bitbucket.org"],
    });
    const shell: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", ...gitSignInEnv() };
    expect(shell.GIT_CONFIG_PARAMETERS).toContain("'credential.https://gitlab.com.helper='");
    expect(shell.GIT_CONFIG_PARAMETERS).toContain("'credential.https://bitbucket.org.helper='");

    // What `tests/e2e/launch.ts` builds an app's environment from.
    expect(withoutRunnerSession(shell)).toEqual({ PATH: "/usr/bin:/bin" });
    // What each runner's global setup does to its own process.
    leaveRunnerSession(shell);
    expect(shell).toEqual({ PATH: "/usr/bin:/bin" });
  });
});

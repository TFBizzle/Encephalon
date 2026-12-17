import { expect, it } from "vitest";
import { UNSAFE_FOLDER_TITLE } from "../src/core/storage/dataFolderRefusal";
import { GIT_ASK, SANDBOX_ASK } from "../src/main/linuxStartup";
import { NO_SCREEN_WORDS } from "../src/main/noScreen";
import { GIT_SETUP_WORDS } from "../src/main/windowsGitSetup";

// ENCE-129 part 1: native dialogs and refusals say the display name from the identity table.
it("names the app Encephalon in the start-up and refusal words a person reads", () => {
  expect(GIT_SETUP_WORDS.ask.message).toBe("Encephalon needs Git for Windows.");
  expect(GIT_ASK.message).toBe("Encephalon needs git. Install it, then open Encephalon again.");
  expect(SANDBOX_ASK.message).toBe("Encephalon cannot turn its sandbox on here.");
  expect(UNSAFE_FOLDER_TITLE).toBe("Encephalon could not keep this folder private");
  expect(NO_SCREEN_WORDS[0]).toMatch(/^Encephalon's window needs a screen/);
});

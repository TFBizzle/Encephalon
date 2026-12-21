import { describe, expect, it } from "vitest";
import { sameAccount } from "./sameAccount";

// ENCE-346 part p-samefolder: Windows writes one account several ways in an access list (the
// two-letter name LA the hosted runner's built-in Administrator wore, ENCE-337's data folder
// refusal), and two readings of one account must agree.

const ADMINISTRATOR = { user: "S-1-5-21-1004336348-1177238915-682003330-500", userWritten: "LA" };
const PERSON = {
  user: "S-1-5-21-1004336348-1177238915-682003330-1001",
  userWritten: "S-1-5-21-1004336348-1177238915-682003330-1001",
};

describe("two Windows accounts as one account", () => {
  it("are one account when a list writes the built-in Administrator as LA and the other its number", () => {
    expect(sameAccount("LA", ADMINISTRATOR.user, ADMINISTRATOR)).toBe(true);
    expect(sameAccount(ADMINISTRATOR.user, "LA", ADMINISTRATOR)).toBe(true);
  });

  it("are one account in any letter case", () => {
    expect(sameAccount("s-1-5-21-1004336348-1177238915-682003330-500", ADMINISTRATOR.user)).toBe(
      true,
    );
    expect(sameAccount("la", ADMINISTRATOR.user, ADMINISTRATOR)).toBe(true);
    expect(sameAccount("sy", "S-1-5-18")).toBe(true);
  });

  it("are one account when one is a fixed two-letter name and the other its number", () => {
    expect(sameAccount("BA", "S-1-5-32-544")).toBe(true);
    expect(sameAccount("OW", "S-1-3-4")).toBe(true);
  });

  it("are two accounts when LA is not this account's own way of being written", () => {
    // The person's account is written by its number, so LA names some other account.
    expect(sameAccount("LA", PERSON.user, PERSON)).toBe(false);
    // Without Windows' answer for this account, LA stands for no number at all.
    expect(sameAccount("LA", ADMINISTRATOR.user)).toBe(false);
  });

  it("are two accounts when their numbers differ, even by the last part", () => {
    expect(sameAccount(ADMINISTRATOR.user, PERSON.user, ADMINISTRATOR)).toBe(false);
    expect(
      sameAccount(
        "S-1-5-21-1004336348-1177238915-682003330-500",
        "S-1-5-21-1004336348-1177238915-682003330-501",
      ),
    ).toBe(false);
    expect(sameAccount("SY", "BA")).toBe(false);
  });
});

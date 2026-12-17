import { UNMANAGED } from "@shared/managedPolicy";
import { OFFER_PHONE_APP } from "@shared/sitePages";
import { describe, expect, it, vi } from "vitest";
import { fakeClockEachTest, setup, tick } from "../../../tests/helpers/firstmateHarness";

// This file chains real git and is not about the utility-QoS clamp, so what
// the product spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/** The first mate agent: connecting a phone, where the home's run offers the phone app and where it offers none (tests/helpers/firstmateHarness.ts). */
describe("FirstmateAgent: connecting a phone", () => {
  fakeClockEachTest();

  // ENCE-73: a build that does not offer the phone app raises no Connect your phone card, and its
  // first mate is told that this build pairs no phone. The catalog app_state serves is read first,
  // then the card app_change files. A scripted model stands in for the ask: this shows what the
  // host serves and files for the home's run, never a real model's words to the captain.
  it("files the phone card only where the home's run offers the phone app, and says so in its line and its refusal", async () => {
    const runs = [{ phoneApp: true }, { phoneApp: false }, {}] as const;
    for (const run of runs) {
      const offers = "phoneApp" in run ? run.phoneApp : OFFER_PHONE_APP;
      const { agent, session, specs, supervisor } = setup(run);
      // Each value the general area reads, as the app answers it with nothing set up yet.
      const nothingYet: Record<string, unknown> = {
        "inf:devices:list": [],
        "inf:voice:status": { modelReady: false },
        "inf:release-notes:list": { notes: [] },
        "inf:knowledge:directions": { state: "ready", rows: [] },
        "inf:settings:sharing:get": {
          diagnostics: { enabled: false },
          contribution: { enabled: false },
        },
        "inf:shell:preferences": { panels: { enabled: false } },
        "inf:secrets:view": { reads: [] },
        "inf:standby:list": { standbys: [] },
        "inf:policy:get": UNMANAGED,
        "inf:settings:hooks:get": { enabled: false, rows: [], written: [] },
      };
      agent.bindAppDispatch(async (channel) => (nothingYet[channel] ?? {}) as never);
      await agent.converse("connect my phone");
      const tool = (name: string) => {
        const found = specs[0]?.tools.find((entry) => entry.name === name);
        if (!found) throw new Error(`Missing ${name}`);
        return found;
      };
      const catalog = JSON.parse((await tool("app_state").run({ area: "general" })).text) as {
        action: string;
        line: string;
      }[];
      const line = catalog.find((entry) => entry.action === "device-invite")?.line ?? "";
      const answer = await tool("app_change").run({
        action: "device-invite",
        value: { how: "phone" },
        evidence: "connect my phone",
      });
      const cards = supervisor.cards.snapshot().filter((card) => card.id.includes("device-invite"));
      if (offers) {
        expect(line).toContain('how "phone": a one-use link whose code they scan');
        expect(line).not.toContain("pairs no phone");
        expect(answer.text).toMatch(/^Settings button offered on /);
        expect(cards.map((card) => card.title)).toEqual(["Connect your phone"]);
        const open = cards[0]?.actions.find((action) => action.default);
        expect(supervisor.cardActions.act(cards[0]?.id ?? "", open?.id ?? "")).toEqual({
          effect: { kind: "open", target: "devices", phone: true },
        });
      } else {
        expect(line).toContain("This build has no phone app, so it pairs no phone");
        expect(line).not.toContain("a one-use link whose code they scan");
        expect(answer.text).toBe(
          "This build has no phone app, so it pairs no phone and offers no card for one. Tell the captain so; a computer can still be added.",
        );
        expect(cards).toEqual([]);
      }
      session.emitTurnEnd(offers ? "Offered." : "This build pairs no phone.");
      session.resolveNextPrompt();
      await tick();
    }
  });
});

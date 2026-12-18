/**
 * The rule of a crew start (the captain's special-crew plan, part 3): work
 * started with a crew gets the crew's level, reasoning and preferred model
 * unless the first mate named its own level or reasoning. Checked over every
 * crew and every ask of the first mate in the bounds below, with each answer
 * worked out here from the rule, never from the code.
 */
import { describe, expect, it } from "vitest";
import { askWithCrew, shapeWithCrew } from "./crewStart";
import type { Crew } from "./crews";
import type { WorkShape, WorkShapeAsk } from "./routingPolicy";

const LEVEL_BUCKET = { Hard: "high", Normal: "medium", Simple: "low" } as const;
const LEVELS = ["Hard", "Normal", "Simple"] as const;
const CREW_REASONING = [undefined, "low", "high"] as const;
const CREW_MODEL = [undefined, "openai-codex/gpt-5.5"] as const;
const ASKED_LEVEL = [undefined, "low", "medium", "high"] as const;
const ASKED_REASONING = [undefined, "max"] as const;
const ASKED_MODEL = [undefined, "anthropic-claude/opus"] as const;

type Case = { crew: Crew; asked: WorkShapeAsk };

function* everyCase(): Generator<Case> {
  for (const level of LEVELS)
    for (const reasoning of CREW_REASONING)
      for (const model of CREW_MODEL)
        for (const intelligence of ASKED_LEVEL)
          for (const override_reasoning of ASKED_REASONING)
            for (const review_model of ASKED_MODEL)
              yield {
                crew: {
                  id: "test-and-ci-fix",
                  name: "Test and CI fix",
                  when: "A red check.",
                  level,
                  playbook: "ci-fixing",
                  ...(reasoning ? { reasoning } : {}),
                  ...(model ? { model } : {}),
                },
                asked: {
                  crew: "test-and-ci-fix",
                  ...(intelligence ? { intelligence } : {}),
                  ...(override_reasoning ? { override_reasoning } : {}),
                  ...(review_model ? { review_model } : {}),
                },
              };
}

function expected({ crew, asked }: Case) {
  const reasoning = asked.override_reasoning ?? crew.reasoning;
  const model = crew.model ?? asked.review_model;
  return {
    crew: crew.id,
    intelligence: asked.intelligence ?? LEVEL_BUCKET[crew.level],
    ...(reasoning ? { override_reasoning: reasoning } : {}),
    ...(model ? { review_model: model } : {}),
  };
}

describe("a start with a crew, over every crew and every ask up to 3 levels, 3 reasonings, 2 models, 4 asked levels, 2 asked reasonings and 2 asked models", () => {
  it("gives the crew's level, reasoning and model unless the first mate named a level or reasoning", () => {
    let seen = 0;
    for (const each of everyCase()) {
      const applied = askWithCrew(each.asked, "meter", () => [each.crew]);
      expect(applied, JSON.stringify(each)).toEqual({ ask: expected(each) });
      seen += 1;
    }
    expect(seen).toBe(3 * 3 * 2 * 4 * 2 * 2);
  });

  it("moves open work to the crew the same way when it had no crew and the first mate's own asks stand", () => {
    for (const each of everyCase()) {
      const { crew: _id, ...own } = each.asked;
      const shape: WorkShape = { kind: "unclear", ...own };
      const moved = shapeWithCrew(shape, each.crew.id, "meter", () => [each.crew]);
      expect(moved, JSON.stringify(each)).toEqual({
        shape: { kind: "unclear", ...expected(each) },
      });
    }
  });
});

describe("moving open work between crews", () => {
  const first: Crew = {
    id: "first",
    name: "First",
    when: "x",
    level: "Hard",
    reasoning: "high",
    model: "openai-codex/gpt-5.5",
    playbook: "p",
  };
  const second: Crew = {
    ...first,
    id: "second",
    level: "Simple",
    reasoning: "low",
    model: "xai/grok-4.6",
  };
  const crews = () => [first, second];

  it("takes the new crew's level, reasoning and model where the earlier crew's own had been applied", () => {
    const started = askWithCrew({ crew: "first" }, undefined, crews);
    if ("refused" in started) throw new Error(started.refused);
    const moved = shapeWithCrew({ kind: "unclear", ...started.ask }, "second", undefined, crews);
    expect(moved).toEqual({
      shape: {
        kind: "unclear",
        crew: "second",
        intelligence: "low",
        override_reasoning: "low",
        review_model: "xai/grok-4.6",
      },
    });
  });

  it("keeps a level the first mate named on top of the earlier crew's", () => {
    const moved = shapeWithCrew(
      { kind: "unclear", crew: "first", intelligence: "medium", review_model: first.model },
      "second",
      undefined,
      crews,
    );
    expect(moved).toMatchObject({ shape: { crew: "second", intelligence: "medium" } });
  });

  it("takes the work off its crew with an empty id, leaving what the first mate named", () => {
    const moved = shapeWithCrew(
      {
        kind: "unclear",
        crew: "first",
        intelligence: "high",
        override_reasoning: "high",
        review_model: first.model,
      },
      "",
      undefined,
      crews,
    );
    expect(moved).toEqual({ shape: { kind: "unclear" } });
  });
});

describe("a crew no runbook declares for the project", () => {
  it("refuses a start and a move, naming the crews that exist", () => {
    const only = {
      id: "only-one",
      name: "Only",
      when: "x",
      level: "Normal",
      playbook: "p",
    } as const;
    const refused = askWithCrew({ crew: "ghost" }, "meter", () => [only]);
    expect(refused).toEqual({
      refused:
        'No crew "ghost" is on for this project. Crews: only-one. The same call without crew starts the work without one.',
    });
    expect(shapeWithCrew({ kind: "unclear" }, "ghost", "meter", () => [])).toEqual({
      refused:
        'No crew "ghost" is on for this project. Crews: none. The same call without crew starts the work without one.',
    });
  });

  it("starts work with no crew as it was when the id is blank", () => {
    expect(askWithCrew({ crew: "  ", intelligence: "low" }, undefined, () => [])).toEqual({
      ask: { intelligence: "low" },
    });
    expect(askWithCrew(undefined, undefined, () => [])).toEqual({ ask: undefined });
  });
});

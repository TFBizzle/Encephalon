import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ScoreFact } from "./ScoreFact";

describe("the approved task-record score", () => {
  it("shows the total and the rubric's five named parts", () => {
    const html = renderToStaticMarkup(
      <ScoreFact
        score={{
          total: 8,
          parts: [
            { id: "outcome", name: "Outcome", value: 3 },
            { id: "effort", name: "Your effort", value: 2 },
            { id: "quality", name: "Quality", value: 1 },
            { id: "speed", name: "Speed", value: 1 },
            { id: "lessons", name: "Lessons", value: 1 },
          ],
        }}
      />,
    );
    expect(html).toContain("8 / 10");
    expect(html).toContain("Outcome 3");
    expect(html).toContain("Your effort 2");
    expect(html).toContain("Quality 1");
    expect(html).toContain("Speed 1");
    expect(html).toContain("Lessons 1");
  });
});

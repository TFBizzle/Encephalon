import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { TaskDetail } from "@shared/tasks";

export function ScoreFact({ score }: { score: NonNullable<TaskDetail["score"]> }) {
  return (
    <div className="row">
      <div className="label" data-task-fact-label="">
        {m.encephalonScoreLabel()}
      </div>
      <div data-task-fact="score">
        <span>{formatNumber(score.total)} / 10</span>
        {score.parts.map((part) => (
          <span key={part.id}>
            {" "}
            · {part.name} {formatNumber(part.value)}
          </span>
        ))}
      </div>
    </div>
  );
}

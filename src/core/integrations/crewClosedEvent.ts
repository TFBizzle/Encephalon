import type { IntegrationEventSpec } from "./binding";

export const CREW_CLOSED_SPEC: IntegrationEventSpec = {
  name: "crew_task_closed",
  label: "A crew task closes",
  description:
    "A task that had a crewmate session closed, whatever closed it. Optionally filter by project key and comma-separated task kinds.",
  every: 1,
  filters: [
    { name: "project", label: "Project" },
    { name: "kind", label: "Kind" },
  ],
  atOnce: true,
};

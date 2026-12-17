import type { IntegrationEventSpec } from "./binding";

export const CREW_CLOSED_SPEC: IntegrationEventSpec = {
  name: "crew_task_closed",
  // i18n-exempt: agents read this label; Settings uses the catalog
  label: "A crew task closes",
  // i18n-exempt: the event description is served to agents
  description:
    "A task that had a crewmate session closed, whatever closed it. Optionally filter by project key and comma-separated task kinds.",
  every: 1,
  // i18n-exempt: agents read these labels; Settings uses the catalog
  filters: [
    { name: "project", label: "Project" },
    { name: "kind", label: "Kind" },
  ],
  atOnce: true,
};

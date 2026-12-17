import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "../storage/db";
import { FIRSTMATE_RECIPIENT, InboxStore } from "../storage/inboxStore";
import { ScheduleStore } from "../storage/scheduleStore";
import { TaskService } from "../tasks/taskService";
import { seedProject } from "../workspace/seedProject";
import { CrewClosedEvents } from "./crewClosedEvents";
import { Scheduler } from "./scheduler";
import { lookOnClose, withTaskEvents } from "./taskEvents";

// ENCE-137 part 2: each matching crew close reaches each rule once, including while a delivery waits.
describe("crew task close automation", () => {
  it("routes matching closes once per rule and folds later closes", async () => {
    const db = openInMemoryDatabase();
    let now = 1000;
    const tasks = new TaskService({ db, now: () => now });
    const inbox = new InboxStore(db);
    const store = new ScheduleStore(db);
    const createScheduler = () =>
      new Scheduler({
        store,
        inbox,
        now: () => now,
        notify: (wake, origin) => inbox.enqueue(FIRSTMATE_RECIPIENT, wake, undefined, origin),
        broadcastEvent: () => {},
        events: withTaskEvents(tasks, undefined, undefined, new CrewClosedEvents(db)),
      });
    let scheduler = createScheduler();
    let stop = lookOnClose(tasks, scheduler);
    const make = (id: string, kind: "work" | "question", crew: boolean) => {
      const task = tasks.create({
        id,
        title: `Investigate ${id}`,
        prompt: "Investigate",
        repoId: null,
        kind,
      });
      if (crew)
        tasks.turns.setSessionFile(id, `/work/${id}.jsonl`, {
          file: `/work/${id}.jsonl`,
          computer: null,
          device_id: null,
          provider: null,
          model: null,
          account_id: null,
          began: "start",
        });
      return task;
    };
    const old = make("old", "work", true);
    tasks.close(old.id, { status: "done", reason: "finished", actor: "host" });
    const key = tasks.projects.get(old.projectId)!.key;
    seedProject(db, { id: "other-project", name: "Garden", key: "GARD", path: "/work/garden" });
    const rule = (filter: Record<string, string>) =>
      scheduler.create(
        { kind: "event", integration: "tasks", event: "crew_task_closed", filter },
        "Review {{events}}",
        true,
      );
    const all = rule({ kind: "", project: "" });
    const work = rule({ project: key, kind: "work, decision" });
    const questions = rule({ kind: "question" });
    const otherProject = rule({ project: "GARD" });
    expect(() => rule({ project: "MISSING" })).toThrow();
    expect(() => rule({ kind: "work, imaginary" })).toThrow();
    const look = async () => {
      scheduler.lookNow("tasks");
      await scheduler.settled();
    };
    await look();
    expect(scheduler.history(all.id)).toHaveLength(0);
    const first = make("first", "work", true);
    const second = make("second", "work", true);
    const other = make("other", "question", true);
    const noncrew = make("noncrew", "work", false);
    now += 1;
    tasks.close(first.id, { status: "done", reason: "finished", actor: "host" });
    await look();
    stop();
    scheduler.stop();
    scheduler = createScheduler();
    stop = lookOnClose(tasks, scheduler);
    now += 1;
    tasks.close(second.id, { status: "dropped", reason: "cancelled", actor: "host" });
    tasks.close(other.id, { status: "done", reason: "answered", actor: "host" });
    tasks.close(noncrew.id, { status: "done", reason: "finished", actor: "host" });
    await look();
    await look();
    const items = (id: string) => scheduler.history(id).flatMap((run) => run.events ?? []);
    expect(items(all.id).map((item) => item.id)).toEqual([
      "crew-closed:first",
      "crew-closed:second",
      "crew-closed:other",
    ]);
    expect(items(work.id).map((item) => item.id)).toEqual([
      "crew-closed:first",
      "crew-closed:second",
    ]);
    expect(items(questions.id).map((item) => item.id)).toEqual(["crew-closed:other"]);
    expect(items(otherProject.id)).toEqual([]);
    expect(items(work.id)[1]?.summary).toContain(
      `${second.key} Investigate second closed: cancelled`,
    );
    expect(scheduler.history(work.id)).toHaveLength(1);
    stop();
    db.close();
  });
});

import { describe, expect, it, vi } from "vitest";
import type { SeiEvent } from "../../domain/events";
import type { BlockId } from "../../domain/ids";
import {
  BLOCK,
  OTHER_BLOCK,
  PLAN,
  PLAN_TASKS,
  SNAPSHOT_TASKS,
  T1,
  T2,
  at,
  ev,
  idSequence,
  sequence,
  started,
} from "../../domain/__tests__/builders";
import { migrateLegacyBlocks } from "../legacy";
import {
  allPlans,
  applyOp,
  EMPTY_STATE,
  planFor,
  reconcileEvents,
  rollbackEvents,
  type Op,
} from "../ops";
import {
  createHttpPersistence,
  createLocalPersistence,
  PersistenceError,
} from "../persistence";
import { DEFAULT_PLAN_RULES, DEFAULT_STEP_RULES } from "../../domain/procedure";
import { duplicatePlan, draftFromPlan, planFromDraft } from "../planDraft";

const withPlan = applyOp(EMPTY_STATE, { kind: "savePlan", id: "op-1", block: PLAN, tasks: PLAN_TASKS });

describe("ops", () => {
  it("savePlan adds then replaces a plan and its tasks", () => {
    expect(withPlan.blockPlans).toEqual([PLAN]);
    expect(withPlan.taskPlans).toHaveLength(3);
    const edited = applyOp(withPlan, {
      kind: "savePlan",
      id: "op-2",
      block: { ...PLAN, name: "Renamed" },
      tasks: [PLAN_TASKS[0]],
    });
    expect(edited.blockPlans).toEqual([{ ...PLAN, name: "Renamed" }]);
    expect(edited.taskPlans).toEqual([PLAN_TASKS[0]]);
  });

  it("appendEvents ignores events it already has", () => {
    const events = sequence(...started(0));
    const op: Op = { kind: "appendEvents", id: "k", blockId: BLOCK, events };
    const once = applyOp(withPlan, op);
    expect(applyOp(once, op)).toBe(once);
    expect(once.events).toHaveLength(3);
  });

  it("deleteBlock removes the plan, tasks and events of that block only", () => {
    const foreign = sequence(ev.blockStarted(0)).map((e) => ({
      ...e,
      blockId: OTHER_BLOCK,
      eventId: "foreign" as SeiEvent["eventId"],
    }));
    const state = applyOp(withPlan, {
      kind: "appendEvents",
      id: "k",
      blockId: BLOCK,
      events: [...sequence(...started(0)), ...foreign],
    });
    const deleted = applyOp(state, { kind: "deleteBlock", id: "d", blockId: BLOCK });
    expect(deleted.blockPlans).toEqual([]);
    expect(deleted.taskPlans).toEqual([]);
    expect(deleted.events).toEqual(foreign);
  });

  it("reconcile swaps provisional events for canonical ones by eventId", () => {
    const events = sequence(...started(0));
    const state = applyOp(withPlan, { kind: "appendEvents", id: "k", blockId: BLOCK, events });
    const canonical = events.map((e) => ({ ...e, seq: e.seq + 10 }));
    expect(reconcileEvents(state, canonical).events.map((e) => e.seq)).toEqual([11, 12, 13]);
  });

  it("rollback removes only the op's events", () => {
    const first = sequence(...started(0));
    const op: Op = { kind: "appendEvents", id: "k", blockId: BLOCK, events: first };
    const state = applyOp(withPlan, op);
    expect(rollbackEvents(state, op).events).toEqual([]);
  });

  it("rebuilds a plan from the latest snapshot for blocks that only exist as events", () => {
    const events = sequence(...started(0));
    const state = applyOp(EMPTY_STATE, { kind: "appendEvents", id: "k", blockId: BLOCK, events });
    const plan = planFor(state, BLOCK);
    expect(plan?.block).toMatchObject({ id: BLOCK, name: PLAN.name, plannedDuration: 1800 });
    expect(plan?.tasks.map((t) => t.id)).toEqual(PLAN_TASKS.map((t) => t.id));
    expect(allPlans(state)).toHaveLength(1);
  });

  it("a plan rebuilt from a snapshot keeps the snapshot's rules", () => {
    const rules = { ordered: true, timeTolerance: 0.25 };
    const tasks = [{ ...SNAPSHOT_TASKS[0], severity: "critical" as const }, SNAPSHOT_TASKS[1]];
    const events = sequence(ev.planned(0, tasks, { rules }), ev.blockStarted(0));
    const state = applyOp(EMPTY_STATE, { kind: "appendEvents", id: "k", blockId: BLOCK, events });
    const plan = planFor(state, BLOCK);
    expect(plan?.block.rules).toEqual(rules);
    expect(plan?.tasks).toMatchObject([
      { id: T1, required: true, severity: "critical" },
      { id: T2, required: true, severity: "major" },
    ]);
  });

  it("returns null for an unknown block", () => {
    expect(planFor(EMPTY_STATE, "nope" as BlockId)).toBeNull();
  });
});

describe("local persistence", () => {
  it("round-trips plans and events through storage", async () => {
    const p = createLocalPersistence();
    await p.savePlan(PLAN, PLAN_TASKS);
    await p.appendEvents({ idempotencyKey: "k1", blockId: BLOCK, events: sequence(...started(0)) });
    const loaded = await createLocalPersistence().load();
    expect(loaded.blockPlans).toEqual([PLAN]);
    expect(loaded.events).toHaveLength(3);
  });

  it("is idempotent: re-sending the same events stores them once", async () => {
    const p = createLocalPersistence();
    const events = sequence(...started(0));
    const first = await p.appendEvents({ idempotencyKey: "k1", blockId: BLOCK, events });
    const again = await p.appendEvents({ idempotencyKey: "k1", blockId: BLOCK, events });
    expect(again).toEqual(first);
    expect((await p.load()).events).toHaveLength(3);
  });

  it("assigns canonical seq after what is stored for the block", async () => {
    const p = createLocalPersistence();
    await p.appendEvents({ idempotencyKey: "k1", blockId: BLOCK, events: sequence(...started(0)) });
    const [paused] = await p.appendEvents({
      idempotencyKey: "k2",
      blockId: BLOCK,
      // provisional seq 1 collides; storage must renumber it
      events: sequence(ev.taskPaused(T1, 10)).map((e) => ({ ...e, eventId: "p" as SeiEvent["eventId"] })),
    });
    expect(paused.seq).toBe(4);
  });

  it("survives corrupt storage", async () => {
    localStorage.setItem("blocti:sei:v1", "{not json");
    expect(await createLocalPersistence().load()).toEqual(EMPTY_STATE);
  });
});

describe("http persistence", () => {
  const json = (status: number, body: unknown) =>
    new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  it("sends the idempotency key and drops seq when appending", async () => {
    const fetchMock = vi.fn(async () => json(201, { events: [] }));
    const p = createHttpPersistence("http://api", fetchMock as unknown as typeof fetch);
    await p.appendEvents({ idempotencyKey: "key-1", blockId: BLOCK, events: sequence(...started(0)) });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api/events");
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe("key-1");
    const body = JSON.parse(init.body as string);
    expect(body.events).toHaveLength(3);
    expect(body.events[0]).not.toHaveProperty("seq");
  });

  it("loads plans and events in one go", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith("/blocks")
        ? json(200, { blocks: [PLAN], tasks: PLAN_TASKS })
        : json(200, { events: sequence(...started(0)) }),
    );
    const p = createHttpPersistence("http://api", fetchMock as unknown as typeof fetch);
    const state = await p.load();
    expect(state.blockPlans).toEqual([PLAN]);
    expect(state.events).toHaveLength(3);
  });

  it("classifies network failures and 5xx as retryable, 4xx as final", async () => {
    const failing = (impl: () => Promise<Response>) =>
      createHttpPersistence("http://api", impl as unknown as typeof fetch);

    const network = await failing(async () => {
      throw new TypeError("fetch failed");
    })
      .load()
      .catch((e) => e);
    expect(network).toBeInstanceOf(PersistenceError);
    expect(network.retryable).toBe(true);

    const server = await failing(async () => json(503, { error: "down" })).load().catch((e) => e);
    expect(server).toMatchObject({ retryable: true, status: 503, message: "down" });

    const invalid = await failing(async () => json(422, { error: "clock skew" }))
      .deleteBlock(BLOCK)
      .catch((e) => e);
    expect(invalid).toMatchObject({ retryable: false, status: 422, message: "clock skew" });
  });
});

describe("legacy migration", () => {
  it("turns old reducer blocks (minutes) into plans (seconds)", () => {
    const raw = JSON.stringify([
      {
        id: "b1",
        name: "Study",
        plannedDuration: 90,
        createdAt: at(0),
        status: "paused",
        tasks: [
          { id: "t1", name: "Read", duration: 30, elapsed: 120, completed: false },
          { id: "t2", name: "Broken", duration: 0 },
        ],
      },
    ]);
    const { blocks, tasks } = migrateLegacyBlocks(raw);
    expect(blocks).toEqual([
      expect.objectContaining({ id: "b1", name: "Study", plannedDuration: 5400, taskIds: ["t1"] }),
    ]);
    expect(tasks).toEqual([
      { id: "t1", name: "Read", blockId: "b1", order: 0, plannedDuration: 1800 },
    ]);
  });

  it("ignores missing, corrupt or non-array data", () => {
    expect(migrateLegacyBlocks(null).blocks).toEqual([]);
    expect(migrateLegacyBlocks("{oops").blocks).toEqual([]);
    expect(migrateLegacyBlocks('{"a":1}').blocks).toEqual([]);
    expect(migrateLegacyBlocks('[null, {"id": 3}]').blocks).toEqual([]);
  });
});

describe("plan drafts", () => {
  it("converts minutes to seconds and drops empty tasks", () => {
    const { block, tasks } = planFromDraft(
      {
        name: "  Deep work ",
        project: "",
        plannedMinutes: 90,
        ordered: false,
        tasks: [
          { id: "a", name: "Write", minutes: 45, importance: "required" },
          { id: "b", name: "  ", minutes: 10, importance: "required" },
          { id: "c", name: "Zero", minutes: 0, importance: "required" },
        ],
      },
      { generateId: idSequence("blk"), now: at(0) },
    );
    expect(block).toMatchObject({
      id: "blk-1",
      name: "Deep work",
      plannedDuration: 5400,
      taskIds: ["a"],
      createdAt: at(0),
    });
    expect(tasks).toEqual([
      {
        id: "a",
        name: "Write",
        blockId: "blk-1",
        order: 0,
        plannedDuration: 2700,
        required: true,
        severity: "major",
      },
    ]);
  });

  it("turns each task's importance into step rules, and the order choice into a plan rule", () => {
    const { block, tasks } = planFromDraft(
      {
        name: "Release",
        project: "",
        plannedMinutes: 60,
        ordered: true,
        tasks: [
          { id: "a", name: "Run the tests", minutes: 20, importance: "critical" },
          { id: "b", name: "Write the changelog", minutes: 20, importance: "minor" },
          { id: "c", name: "Tidy the branch", minutes: 20, importance: "optional" },
        ],
      },
      { generateId: idSequence("blk"), now: at(0) },
    );
    expect(block.rules).toEqual({ ordered: true, timeTolerance: DEFAULT_PLAN_RULES.timeTolerance });
    expect(tasks.map((t) => [t.name, t.required, t.severity])).toEqual([
      ["Run the tests", true, "critical"],
      ["Write the changelog", true, "minor"],
      ["Tidy the branch", false, "minor"],
    ]);
  });

  it("reads each task's rules back as its importance", () => {
    const tasks = [
      { ...PLAN_TASKS[0], severity: "critical" as const },
      { ...PLAN_TASKS[1], required: false },
      PLAN_TASKS[2],
    ];
    const draft = draftFromPlan({ ...PLAN, rules: { ordered: true, timeTolerance: 0.15 } }, tasks);
    expect(draft.ordered).toBe(true);
    expect(draft.tasks.map((t) => t.importance)).toEqual(["critical", "optional", "required"]);
  });

  it("keeps a block's time band when the form edits it", () => {
    const strict = { ...PLAN, rules: { ordered: false, timeTolerance: 0.05 } };
    const draft = { ...draftFromPlan(strict, PLAN_TASKS), ordered: true };
    expect(planFromDraft(draft, strict).block.rules).toEqual({ ordered: true, timeTolerance: 0.05 });
  });

  it("files the block under the draft's project, and takes it out when that is cleared", () => {
    const filed = { ...PLAN, project: "Pocket Garden" };
    expect(draftFromPlan(filed, PLAN_TASKS).project).toBe("Pocket Garden");
    expect(draftFromPlan(PLAN, PLAN_TASKS).project).toBe("");

    const draft = draftFromPlan(filed, PLAN_TASKS);
    expect(planFromDraft({ ...draft, project: " BlocTi " }, filed).block.project).toBe("BlocTi");
    expect(planFromDraft({ ...draft, project: "  " }, filed).block).not.toHaveProperty("project");
  });

  it("round-trips through a draft for editing", () => {
    const draft = draftFromPlan(PLAN, PLAN_TASKS);
    expect(draft).toEqual({
      name: PLAN.name,
      project: "",
      plannedMinutes: 30,
      ordered: false,
      tasks: [
        { id: T1, name: "Read", minutes: 10, importance: "required" },
        { id: "task-2", name: "Write", minutes: 5, importance: "required" },
        { id: "task-3", name: "Review", minutes: 15, importance: "required" },
      ],
    });
    // the way back spells the rules out, defaults included
    expect(planFromDraft(draft, PLAN)).toEqual({
      block: { ...PLAN, rules: DEFAULT_PLAN_RULES },
      tasks: PLAN_TASKS.map((t) => ({ ...t, ...DEFAULT_STEP_RULES })),
    });
  });

  it("duplicates a plan with fresh ids for a re-run", () => {
    const copy = duplicatePlan(PLAN, PLAN_TASKS, idSequence("new"), at(100));
    expect(copy.block.id).toBe("new-1");
    expect(copy.tasks.map((t) => [t.id, t.blockId, t.name])).toEqual([
      ["new-2", "new-1", "Read"],
      ["new-3", "new-1", "Write"],
      ["new-4", "new-1", "Review"],
    ]);
    expect(copy.block.taskIds).toEqual(["new-2", "new-3", "new-4"]);
  });

  it("keeps a re-run in the same project", () => {
    const filed = { ...PLAN, project: "Pocket Garden" };
    expect(duplicatePlan(filed, PLAN_TASKS, idSequence("new"), at(100)).block.project).toBe("Pocket Garden");
  });
});

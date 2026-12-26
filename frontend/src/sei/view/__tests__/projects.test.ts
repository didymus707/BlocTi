import { describe, expect, it } from "vitest";
import { snapshotPlan } from "../../domain/plan";
import { PLAN, PLAN_TASKS } from "../../domain/__tests__/builders";
import { emptyTitle, inProject, matchProject, projectsOf } from "../projects";

const on = (project?: string) => ({ block: { ...PLAN, project } });

describe("projects", () => {
  it("lists each project once, in alphabetical order, and skips blocks without one", () => {
    expect(projectsOf([on("Pocket Garden"), on("BlocTi"), on(), on("Pocket Garden")])).toEqual([
      "BlocTi",
      "Pocket Garden",
    ]);
    expect(projectsOf([on(), on("  ")])).toEqual([]);
  });

  it("treats a different case or spacing as the same project, keeping the first spelling", () => {
    expect(projectsOf([on("Pocket Garden"), on("pocket  garden ")])).toEqual(["Pocket Garden"]);
  });

  it("gives a typed name the spelling the project already has", () => {
    expect(matchProject(" pocket garden", ["BlocTi", "Pocket Garden"])).toBe("Pocket Garden");
    expect(matchProject("  New   thing ", ["BlocTi"])).toBe("New thing");
    expect(matchProject("   ", ["BlocTi"])).toBe("");
  });

  it("scopes blocks to one project, to none, or to all of them", () => {
    const views = [on("Pocket Garden"), on("pocket garden"), on("BlocTi"), on()];
    const count = (scope?: string) => views.filter((v) => inProject(v, scope)).length;
    expect(count("Pocket Garden")).toBe(2);
    expect(count("BlocTi")).toBe(1);
    expect(count("")).toBe(1);
    expect(count(undefined)).toBe(4);
    expect(count("Gone")).toBe(0);
  });

  it("says which blocks an empty page has none of", () => {
    expect(emptyTitle("blocks", undefined)).toBe("No blocks yet");
    expect(emptyTitle("blocks", "Pocket Garden")).toBe("No blocks in Pocket Garden");
    expect(emptyTitle("finished blocks", "")).toBe("No finished blocks without a project");
  });

  it("stays out of the trace, so moving a block cannot change its history", () => {
    expect(snapshotPlan({ ...PLAN, project: "Pocket Garden" }, PLAN_TASKS)).toEqual(
      snapshotPlan(PLAN, PLAN_TASKS),
    );
  });
});

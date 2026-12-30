import type { BlockPlan } from "../domain/plan";

// PROJECTS: a project is a name on the block, so the list of projects is
// whatever names the blocks carry. Nothing has to be created first, and a
// project is gone when its last block is.

interface HasBlock {
  block: Pick<BlockPlan, "project">;
}

// which blocks a page shows: undefined = all of them, "" = those without a project
export type ProjectScope = string | undefined;

// "Pocket  garden " and "Pocket Garden" are one project
const clean = (name: string | undefined) => (name ?? "").trim().replace(/\s+/g, " ");
const key = (name: string | undefined) => clean(name).toLowerCase();

// every project once, by its first spelling, in alphabetical order
export const projectsOf = (views: readonly HasBlock[]): string[] => {
  const byKey = new Map<string, string>();
  for (const { block } of views) {
    const k = key(block.project);
    if (k && !byKey.has(k)) byKey.set(k, clean(block.project));
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
};

// what the user typed, in the spelling the project already has
export const matchProject = (typed: string, known: readonly string[]): string =>
  known.find((name) => key(name) === key(typed)) ?? clean(typed);

// what an empty page says: "No blocks yet", "No blocks in Pocket Garden"
export const emptyTitle = (what: string, scope: ProjectScope): string => {
  if (scope === undefined) return `No ${what} yet`;
  return scope === "" ? `No ${what} without a project` : `No ${what} in ${scope}`;
};

export const inProject = (view: HasBlock, scope: ProjectScope): boolean =>
  scope === undefined || key(view.block.project) === key(scope);

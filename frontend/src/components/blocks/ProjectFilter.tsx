import type { BlockView } from "../../sei/session/seiSessionContext";
import { inProject, matchProject, projectsOf, type ProjectScope } from "../../sei/view/projects";

interface ProjectFilterProps {
  views: BlockView[]; // every block the page could show, before scoping
  scope: ProjectScope;
  onChange: (scope: ProjectScope) => void;
}

// option values: a project is prefixed, so one named "all" is still a project
const valueOf = (scope: ProjectScope) =>
  scope === undefined ? "all" : scope === "" ? "none" : `project:${scope}`;
const scopeOf = (value: string): ProjectScope =>
  value === "all" ? undefined : value === "none" ? "" : value.slice("project:".length);

export const ProjectFilter = ({ views, scope, onChange }: ProjectFilterProps) => {
  const projects = projectsOf(views);
  const current = scope && matchProject(scope, projects);
  // a link can name a project whose last block is gone
  if (current && !projects.includes(current)) projects.push(current);
  if (projects.length === 0) return null;
  const count = (s: ProjectScope) => views.filter((v) => inProject(v, s)).length;

  return (
    <div className="flex min-w-0 items-center gap-2">
      <label htmlFor="project-filter" className="text-[13px] text-muted">
        Project
      </label>
      <select
        id="project-filter"
        value={valueOf(current)}
        onChange={(e) => onChange(scopeOf(e.target.value))}
        className="h-10 min-w-0 max-w-[260px] rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-semibold text-ink outline-none focus:border-ink"
      >
        <option value="all">All projects ({views.length})</option>
        {projects.map((p) => (
          <option key={p} value={valueOf(p)}>
            {p} ({count(p)})
          </option>
        ))}
        {(count("") > 0 || current === "") && <option value="none">No project ({count("")})</option>}
      </select>
    </div>
  );
};

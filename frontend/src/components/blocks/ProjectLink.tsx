import { Link } from "react-router";
import { projectPath } from "../../sei/view/useProjectScope";

// a block's project, leading to the page scoped to it
export const ProjectLink = ({ project, page }: { project: string; page: "/blocks" | "/reports" }) => (
  <Link to={projectPath(page, project)} className="text-inherit no-underline hover:text-ink">
    {project}
  </Link>
);

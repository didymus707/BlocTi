import { useLocation, useSearchParams } from "react-router";
import type { ProjectScope } from "./projects";

// The project a page shows lives in the URL (?project=Name), so it survives
// a refresh, and a block can link to its project.
const PARAM = "project";

type ScopedPage = "/blocks" | "/reports";

export const projectPath = (page: ScopedPage, project: string) =>
  `${page}?${new URLSearchParams({ [PARAM]: project })}`;

export const useProjectScope = (): [ProjectScope, (scope: ProjectScope) => void] => {
  const [params, setParams] = useSearchParams();
  const setScope = (scope: ProjectScope) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (scope === undefined) next.delete(PARAM);
        else next.set(PARAM, scope);
        return next;
      },
      { replace: true },
    );
  return [params.get(PARAM) ?? undefined, setScope];
};

// A link to a block hands over the scope of the page it is on, and the
// block's back link returns to it.
interface FromPage {
  scope: ProjectScope;
}

export const useFromPage = (): FromPage => ({ scope: useProjectScope()[0] });

export const useBackPath = (page: ScopedPage): string => {
  const scope = (useLocation().state as FromPage | null)?.scope;
  return scope === undefined ? page : projectPath(page, scope);
};

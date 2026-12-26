import { Link } from "react-router";
import { ProjectFilter } from "../components/blocks/ProjectFilter";
import { EmptyState, Page, PageHeader } from "../components/layout/Page";
import { portfolioMetrics } from "../sei/domain/metrics";
import { useSeiSession } from "../sei/session/seiSessionContext";
import { useSeiStore } from "../sei/store/seiStoreContext";
import { MetricTile } from "../ui/MetricTile";
import { Chip } from "../ui/StatusChip";
import { VerdictChip } from "../ui/VerdictChip";
import { emptyTitle, inProject } from "../sei/view/projects";
import { chipKind } from "../sei/view/status";
import { useFromPage, useProjectScope } from "../sei/view/useProjectScope";
import { formatDuration, formatHM, formatPercent, formatShortDate, formatSignedDuration, plural } from "../utils";

const COLS =
  "grid grid-cols-[minmax(0,3fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)] gap-4";

export const Reports = () => {
  const { blocks } = useSeiSession();
  const { status } = useSeiStore();
  const [scope, setScope] = useProjectScope();
  const fromPage = useFromPage();
  const all = blocks.filter((b) => !b.capturedByAgent && b.metrics.isFinal).reverse();
  const finished = all.filter((b) => inProject(b, scope));
  const totals = portfolioMetrics(finished.map((b) => b.metrics));

  return (
    <Page>
      <PageHeader
        title="Reports"
        meta="Finished timed blocks. Open one for its full execution report."
        actions={<ProjectFilter views={all} scope={scope} onChange={setScope} />}
      />
      {status === "loading" ? (
        <p className="text-sm text-muted">Loading reports…</p>
      ) : finished.length === 0 ? (
        <EmptyState title={emptyTitle("finished blocks", scope)} body="When a block completes or is stopped, its report appears here." />
      ) : (
        <>
          <section aria-label="Totals" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <MetricTile
              label="Avg fidelity"
              value={totals.averageFidelity === null ? "—" : formatPercent(totals.averageFidelity)}
              hint={`${totals.verdicts.followed} of ${plural(finished.length, "block")} followed the plan`}
            />
            <MetricTile
              label="Total drift"
              value={formatSignedDuration(totals.executionDriftSec)}
              tone={totals.executionDriftSec > 60 ? "over" : "default"}
              hint="wall clock vs budget"
            />
            <MetricTile label="Focus" value={formatDuration(totals.focusSec)} hint={`of ${formatDuration(totals.plannedFocusSec)} planned`} />
          </section>
          <div className="overflow-x-auto rounded-tile border border-line bg-surface">
            <div className="min-w-[780px]">
              <div className={`${COLS} label-caps border-b border-line px-5 py-3`}>
                <span>Block</span>
                <span>Status</span>
                <span>Fidelity</span>
                <span>Verdict</span>
                <span>Drift</span>
                <span>Focus</span>
              </div>
              {finished.map(({ block, projection, metrics }, i) => {
                const ended = projection.completedAt ?? projection.terminatedAt;
                const drift = metrics.executionDriftSec ?? 0;
                return (
                  <Link
                    key={block.id}
                    to={`/block/${block.id}`}
                    state={fromPage}
                    className={`${COLS} items-center px-5 py-3.5 text-sm text-ink no-underline hover:bg-paper ${
                      i < finished.length - 1 ? "border-b border-divider" : ""
                    }`}
                  >
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate font-semibold">{block.name}</span>
                      <span className="truncate text-xs text-muted">
                        {[block.project, ended && `${formatShortDate(ended)} · ${formatHM(ended)}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span>
                      <Chip kind={chipKind(projection)} />
                    </span>
                    <span className="font-mono">{metrics.fidelity ? formatPercent(metrics.fidelity.score) : "—"}</span>
                    <span>{metrics.fidelity ? <VerdictChip verdict={metrics.fidelity.verdict} /> : "—"}</span>
                    <span className={`font-mono ${drift > 60 ? "text-over" : ""}`}>{formatSignedDuration(drift)}</span>
                    <span className="font-mono">{formatDuration(metrics.focusSec)}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </>
      )}
    </Page>
  );
};

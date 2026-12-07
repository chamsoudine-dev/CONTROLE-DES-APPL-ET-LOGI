// Onglet « Exécutions » : dernières exécutions GitHub Actions, détail des jobs et étapes,
// relance (complète ou des jobs en échec) et annulation. Actualisation automatique pendant
// qu'une exécution tourne.
import * as React from "react";
import { ChevronDown, ChevronRight, RefreshCw, RotateCcw, Square } from "lucide-react";
import { call, errorMessage } from "@/lib/api";
import { timeAgo } from "@/lib/utils";
import { Alert, Button, Empty, Select, Spinner } from "@/components/ui";
import { useAction } from "@/components/ActionDialog";
import { ExtLink, repoQuery, RunBadge, useRepo, WriteBlocked, type Run } from "./shared";

interface Job {
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  steps: { name: string; status: string; conclusion: string | null }[];
}

export function RepoRuns() {
  const ctx = useRepo();
  const action = useAction();
  const [runs, setRuns] = React.useState<Run[] | null>(null);
  const [onlyBranch, setOnlyBranch] = React.useState(false);
  const [err, setErr] = React.useState("");
  const [open, setOpen] = React.useState<number | null>(null);

  const load = React.useCallback(() => {
    setErr("");
    repoQuery<Run[]>(ctx.connectorId, "runs", onlyBranch ? { branch: ctx.branch } : {})
      .then(setRuns)
      .catch((e) => {
        setErr(errorMessage(e));
        setRuns((r) => r ?? []);
      });
  }, [ctx.connectorId, ctx.branch, onlyBranch]);
  React.useEffect(load, [load]);

  // Tant qu'une exécution tourne, on rafraîchit toutes les 15 s.
  const running = runs?.some((r) => r.status !== "completed") ?? false;
  React.useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [running, load]);

  function act(id: "rerun_workflow" | "cancel_run", r: Run, failedOnly = false) {
    action
      .start(
        () =>
          call("action_prepare", {
            connectorId: ctx.connectorId,
            action: id,
            params: { run_id: String(r.id), run_number: String(r.run_number), failed_only: failedOnly },
          }),
        () => setTimeout(load, 2000),
      )
      .catch(() => undefined);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select className="h-8 w-auto text-xs" value={onlyBranch ? "branch" : "all"} onChange={(e) => setOnlyBranch(e.target.value === "branch")} aria-label="Filtrer les exécutions">
          <option value="all">Toutes les branches</option>
          <option value="branch">Branche « {ctx.branch} »</option>
        </Select>
        <Button size="sm" variant="ghost" onClick={load} aria-label="Actualiser les exécutions">
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>
      {err && <Alert tone="destructive">{err}</Alert>}
      {action.error && <Alert tone="destructive">{action.error}</Alert>}
      {action.result && <Alert tone="success">{action.result} L'état se met à jour dans quelques secondes.</Alert>}
      {!ctx.canRedeploy && <WriteBlocked what="La relance d'exécutions (« Redéployer ») est" />}
      {runs === null ? (
        <Spinner />
      ) : runs.length === 0 ? (
        <Empty>Aucune exécution GitHub Actions.</Empty>
      ) : (
        <ul className="divide-y rounded-md border">
          {runs.map((r) => {
            const failed = r.status === "completed" && ["failure", "timed_out", "cancelled", "startup_failure"].includes(r.conclusion ?? "");
            const active = r.status !== "completed";
            return (
              <li key={r.id} className="p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground"
                    aria-label="Détails"
                    onClick={() => setOpen(open === r.id ? null : r.id)}
                  >
                    {open === r.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>
                  <RunBadge run={r} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{r.title || r.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {r.name} #{r.run_number} · {r.branch} · {r.event}
                      {r.actor ? ` · ${r.actor}` : ""} · {timeAgo(r.created_at)}
                    </div>
                  </div>
                  {active && (
                    <Button size="sm" variant="outline" disabled={!ctx.canRelease} onClick={() => act("cancel_run", r)}>
                      <Square className="h-3.5 w-3.5" /> Annuler
                    </Button>
                  )}
                  {failed && (
                    <Button size="sm" variant="outline" disabled={!ctx.canRedeploy} onClick={() => act("rerun_workflow", r, true)}>
                      <RotateCcw className="h-3.5 w-3.5" /> Relancer les échecs
                    </Button>
                  )}
                  {!active && (
                    <Button size="sm" variant="ghost" disabled={!ctx.canRedeploy} onClick={() => act("rerun_workflow", r)}>
                      <RotateCcw className="h-3.5 w-3.5" /> Tout relancer
                    </Button>
                  )}
                </div>
                {open === r.id && <RunJobs run={r} />}
              </li>
            );
          })}
        </ul>
      )}
      {action.dialog}
    </div>
  );
}

function RunJobs({ run }: { run: Run }) {
  const ctx = useRepo();
  const [jobs, setJobs] = React.useState<Job[] | null>(null);
  const [err, setErr] = React.useState("");
  React.useEffect(() => {
    repoQuery<Job[]>(ctx.connectorId, "run_jobs", { run_id: String(run.id) })
      .then(setJobs)
      .catch((e) => setErr(errorMessage(e)));
  }, [ctx.connectorId, run.id]);
  if (err) return <Alert tone="destructive">{err}</Alert>;
  if (!jobs) return <div className="mt-2"><Spinner /></div>;
  return (
    <div className="mt-2 space-y-2 pl-6">
      {jobs.map((j) => (
        <div key={j.name + j.html_url} className="rounded-md bg-muted/50 p-2 text-sm">
          <div className="flex items-center gap-2">
            <RunBadge run={j} />
            <span className="flex-1 font-medium">{j.name}</span>
            <ExtLink href={j.html_url}>journal</ExtLink>
          </div>
          <ol className="mt-1 space-y-0.5 text-xs">
            {j.steps.map((s, k) => {
              const bad = s.conclusion === "failure";
              return (
                <li key={k} className={bad ? "font-medium text-destructive" : "text-muted-foreground"}>
                  {s.conclusion === "success" ? "✓" : bad ? "✗" : s.conclusion === "skipped" ? "–" : "•"} {s.name}
                </li>
              );
            })}
          </ol>
        </div>
      ))}
      <ExtLink href={run.html_url}>Ouvrir l'exécution sur GitHub</ExtLink>
    </div>
  );
}

// Section « Dépôt » de la fiche appli : activité, workflows, exécutions, releases et fichiers,
// sur la branche choisie. Les lectures passent par `connector_query` ; les écritures par le
// circuit habituel (droits → aperçu → confirmation → journal).
import * as React from "react";
import { GitBranch } from "lucide-react";
import { call, errorMessage, type RepoEvent } from "@/lib/api";
import { Alert, Card, CardTitle, Empty, Select } from "@/components/ui";
import { cn } from "@/lib/utils";
import { EventList } from "../Dashboard";
import type { SectionProps } from "../appSections";
import { ExtLink, RepoContext, repoQuery, type RepoCtx } from "./repo/shared";
import { RepoWorkflows } from "./repo/RepoWorkflows";
import { RepoRuns } from "./repo/RepoRuns";
import { RepoReleases } from "./repo/RepoReleases";
import { RepoFiles } from "./repo/RepoFiles";

const TABS = [
  { id: "activity", label: "Activité" },
  { id: "workflows", label: "Workflows" },
  { id: "runs", label: "Exécutions" },
  { id: "releases", label: "Releases" },
  { id: "files", label: "Fichiers" },
];

interface Overview {
  default_branch: string;
  html_url: string;
  private: boolean;
}

export function RepoSection({ detail }: SectionProps) {
  const gh = detail.connectors.find((c) => c.provider === "github");
  const repo = detail.app.repo;
  const [events, setEvents] = React.useState<RepoEvent[]>([]);
  const [overview, setOverview] = React.useState<Overview | null>(null);
  const [branches, setBranches] = React.useState<string[]>([]);
  const [branch, setBranch] = React.useState("");
  const [tab, setTab] = React.useState("activity");
  // Un onglet n'est chargé qu'à sa première ouverture, puis reste monté (rien n'est perdu en
  // passant d'un onglet à l'autre, par ex. une modification en cours dans « Fichiers »).
  const [visited, setVisited] = React.useState<Set<string>>(() => new Set(["activity"]));
  const go = React.useCallback((id: string) => {
    setTab(id);
    setVisited((v) => (v.has(id) ? v : new Set(v).add(id)));
  }, []);
  const [err, setErr] = React.useState("");

  React.useEffect(() => {
    call<RepoEvent[]>("repo_events", { appId: detail.app.id, limit: 30 })
      .then(setEvents)
      .catch(() => undefined);
  }, [detail.app.id]);

  React.useEffect(() => {
    if (!gh) return;
    setErr("");
    Promise.all([
      repoQuery<Overview>(gh.id, "overview"),
      repoQuery<{ name: string }[]>(gh.id, "branches"),
    ])
      .then(([o, b]) => {
        setOverview(o);
        const names = b.map((x) => x.name);
        // Branche principale en premier.
        names.sort((x, y) => (x === o.default_branch ? -1 : y === o.default_branch ? 1 : x.localeCompare(y)));
        setBranches(names);
        setBranch((cur) => cur || o.default_branch);
      })
      .catch((e) => setErr(errorMessage(e)));
  }, [gh?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!repo) return null;

  const m = detail.matrix;
  const rw = detail.app.access_mode === "read_write";
  const ctx: RepoCtx | null =
    gh && overview && branch
      ? {
          connectorId: gh.id,
          repo,
          branch,
          defaultBranch: overview.default_branch,
          branches: branches.length ? branches : [branch],
          readOnly: !rw,
          canRelease: rw && !!m.release,
          canRedeploy: rw && !!m.redeploy,
          canEditCode: rw && !!m.edit_code,
        }
      : null;

  const activity = (
    <div className="max-h-96 overflow-auto">
      {events.length === 0 ? <Empty>En attente du premier suivi (Tableau de bord → Actualiser).</Empty> : <EventList events={events} />}
    </div>
  );

  return (
    <Card className="xl:col-span-2">
      <CardTitle
        actions={
          ctx && (
            <label className="flex items-center gap-1.5 text-sm font-normal">
              <GitBranch className="h-4 w-4 text-muted-foreground" />
              <Select aria-label="Branche" className="h-8 w-auto min-w-[140px] text-sm" value={branch} onChange={(e) => setBranch(e.target.value)}>
                {ctx.branches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                    {b === ctx.defaultBranch ? " (principale)" : ""}
                  </option>
                ))}
              </Select>
            </label>
          )
        }
      >
        Dépôt{" "}
        {overview ? (
          <ExtLink href={overview.html_url}>
            <code className="text-sm font-normal">{repo}</code>
          </ExtLink>
        ) : (
          <code className="text-sm font-normal">{repo}</code>
        )}
      </CardTitle>
      {err && (
        <Alert tone="destructive">
          GitHub inaccessible : {err}. Vérifiez la connexion GitHub (Intégrations) et que le jeton a accès à ce dépôt.
        </Alert>
      )}
      {!gh || !ctx ? (
        err ? activity : <div className="space-y-3">{activity}</div>
      ) : (
        <RepoContext.Provider value={ctx}>
          <div className="mb-4 flex gap-4 overflow-x-auto border-b" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={tab === t.id}
                className={cn(
                  "-mb-px whitespace-nowrap border-b-2 px-1 pb-2.5 pt-1 text-sm font-medium transition-colors",
                  tab === t.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
                onClick={() => go(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          {TABS.filter((t) => visited.has(t.id)).map((t) => (
            <div key={t.id} role="tabpanel" hidden={tab !== t.id}>
              {t.id === "activity" && activity}
              {t.id === "workflows" && <RepoWorkflows onDispatched={() => go("runs")} />}
              {t.id === "runs" && <RepoRuns />}
              {t.id === "releases" && <RepoReleases />}
              {t.id === "files" && <RepoFiles />}
            </div>
          ))}
        </RepoContext.Provider>
      )}
    </Card>
  );
}

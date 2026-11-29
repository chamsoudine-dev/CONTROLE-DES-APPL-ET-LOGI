// Tableau de bord : toutes les applis, en ligne / hors ligne, dernier déploiement, alertes, quota.
import * as React from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import {
  call,
  errorMessage,
  type AlertItem,
  type App,
  type AppStatus,
  type PollSummary,
  type RateState,
  type RepoEvent,
  type License,
} from "@/lib/api";
import { timeAgo } from "@/lib/utils";
import { Alert, Badge, Button, Dot, Empty, PageHeader, Spinner, type Tone } from "@/components/ui";
import { DashboardKPIs, countExpiring } from "@/components/DashboardKPI";
import type { PageProps } from "./registry";

type StatusMap = Record<string, AppStatus | "error">;

export function DashboardPage({ nav }: PageProps) {
  const [apps, setApps] = React.useState<App[]>([]);
  const [statuses, setStatuses] = React.useState<StatusMap>({});
  const [alerts, setAlerts] = React.useState<AlertItem[]>([]);
  const [events, setEvents] = React.useState<RepoEvent[]>([]);
  const [rate, setRate] = React.useState<RateState | null>(null);
  const [licensesExpiring, setLicensesExpiring] = React.useState(0);
  const [polling, setPolling] = React.useState(false);
  const [msg, setMsg] = React.useState("");
  const [updatedAt, setUpdatedAt] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const list = await call<App[]>("apps_list");
    setApps(list);
    setAlerts(await call<AlertItem[]>("alerts_list"));
    setEvents(await call<RepoEvent[]>("repo_events", { appId: null, limit: 15 }));
    setRate(await call<RateState | null>("github_rate"));
    call<License[]>("licenses_list").then((l) => setLicensesExpiring(countExpiring(l))).catch(() => undefined);
    // Un seul appel de statut par appli, partagé entre le tableau et les indicateurs.
    const entries = await Promise.all(
      list
        .filter((a) => a.access_mode !== "disabled")
        .map(async (a) => [a.id, await call<AppStatus>("app_status", { appId: a.id }).catch(() => "error" as const)] as const),
    );
    setStatuses(Object.fromEntries(entries));
    setUpdatedAt(new Date().toISOString());
  }, []);

  React.useEffect(() => {
    load().catch((e) => setMsg(errorMessage(e)));
    const t = setInterval(() => load().catch(() => undefined), 60_000);
    return () => clearInterval(t);
  }, [load]);

  async function pollNow() {
    setPolling(true);
    setMsg("");
    try {
      const s = await call<PollSummary>("tracking_poll_now");
      setMsg(`${s.repos} dépôt(s), ${s.requests} requête(s) dont ${s.not_modified} non modifiée(s) (304, sans quota), ${s.new_events} nouvel(s) événement(s).${s.errors.length ? " Erreurs : " + s.errors.join(" ; ") : ""}`);
      await load();
    } catch (e) {
      setMsg(errorMessage(e));
    } finally {
      setPolling(false);
    }
  }

  const monitored = apps.filter((a) => a.access_mode !== "disabled");
  const online = monitored.filter((a) => (statuses[a.id] as AppStatus | undefined)?.online === true).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tableau de bord"
        description="Vue d'ensemble de vos applications, déploiements et licences."
        actions={
          <>
            {updatedAt && <span className="hidden text-xs text-muted-foreground sm:inline">Actualisé {timeAgo(updatedAt)}</span>}
            <Button variant="outline" size="sm" onClick={pollNow} disabled={polling}>
              {polling ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />} Actualiser
            </Button>
          </>
        }
      />

      {msg && <Alert tone="muted">{msg}</Alert>}

      <DashboardKPIs
        appsOnline={online}
        appsOffline={monitored.length - online}
        alertsCount={alerts.length}
        githubRateRemaining={rate?.remaining ?? 0}
        githubRateLimit={rate?.limit ?? 5000}
        licensesExpiring={licensesExpiring}
      />

      {alerts.length > 0 && (
        <section aria-labelledby="alerts-h" className="rounded-lg border border-warning/25 bg-warning/5">
          <h2 id="alerts-h" className="border-b border-warning/20 px-4 py-3 text-[15px] font-semibold">
            Alertes <span className="text-muted-foreground">({alerts.length})</span>
          </h2>
          <ul className="divide-y divide-warning/10">
            {alerts.map((a, i) => (
              <li key={i} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                <Dot tone={a.level === "error" ? "destructive" : "warning"} className="mt-1.5" />
                <span className="min-w-0 flex-1">{a.message}</span>
                <Badge tone={a.level === "error" ? "destructive" : "warning"}>{a.level === "error" ? "erreur" : "attention"}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <section aria-labelledby="apps-h" className="flex min-w-0 flex-[999_1_520px] flex-col gap-3">
          <h2 id="apps-h" className="text-[15px] font-semibold">Applications</h2>
          {apps.length === 0 ? (
            <div className="rounded-lg border bg-card">
              <Empty>Aucune application. Commencez par en ajouter une.</Empty>
              <div className="flex justify-center pb-6">
                <Button size="sm" onClick={() => nav.go("add-app")}>Ajouter une appli</Button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border bg-card">
              <table className="w-full min-w-[600px] border-collapse whitespace-nowrap text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="border-b px-4 py-3 font-medium">Application</th>
                    <th className="border-b px-4 py-3 font-medium">Statut</th>
                    <th className="border-b px-4 py-3 font-medium">Dernier déploiement</th>
                    <th className="border-b px-4 py-3 font-medium">Accès</th>
                    <th className="w-8 border-b" aria-hidden />
                  </tr>
                </thead>
                <tbody>
                  {apps.map((a) => (
                    <AppRow key={a.id} app={a} status={statuses[a.id]} onOpen={() => nav.go("app", a.id)} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="act-h" className="flex min-w-0 flex-[1_1_300px] flex-col gap-3">
          <h2 id="act-h" className="text-[15px] font-semibold">Activité récente</h2>
          <div className="rounded-lg border bg-card">
            {events.length === 0 ? <Empty>Aucun événement de dépôt pour l'instant.</Empty> : <EventList events={events} />}
          </div>
        </section>
      </div>
    </div>
  );
}

const MODE: Record<App["access_mode"], string> = {
  read_only: "Lecture seule",
  read_write: "Lecture-écriture",
  disabled: "Désactivée",
};

function deployTone(status: string | null | undefined): Tone {
  if (/ready|success/i.test(status ?? "")) return "success";
  if (/error|fail/i.test(status ?? "")) return "destructive";
  return "muted";
}

function AppRow({ app, status, onOpen }: { app: App; status: AppStatus | "error" | undefined; onOpen: () => void }) {
  const st = status && status !== "error" ? status : null;
  const dep = st?.latest_deployment?.[1];
  const badge =
    app.access_mode === "disabled" ? (
      <Badge tone="muted" dot>Désactivée</Badge>
    ) : st?.online === true ? (
      <Badge tone="success" dot>En ligne</Badge>
    ) : st?.online === false ? (
      <Badge tone="destructive" dot>Hors ligne</Badge>
    ) : status === "error" ? (
      <Badge tone="warning" dot>Inconnu</Badge>
    ) : (
      <Badge tone="muted">…</Badge>
    );

  return (
    <tr
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}
      className="group cursor-pointer border-b last:border-b-0 hover:bg-muted/40 focus-visible:bg-muted/40"
    >
      <td className="px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted text-xs font-semibold text-primary">
            {app.icon?.startsWith("data:") ? (
              <img src={app.icon} alt="" className="h-full w-full object-cover" />
            ) : (
              app.icon || app.name.charAt(0).toUpperCase()
            )}
          </div>
          <div className="min-w-0 max-w-[260px]">
            <div className="truncate font-medium">{app.name}</div>
            <div className="truncate font-mono text-xs text-muted-foreground">{app.repo ?? "pas de dépôt"}</div>
          </div>
        </div>
      </td>
      <td className="px-4 py-3">{badge}</td>
      <td className="px-4 py-3 text-muted-foreground">
        {dep ? (
          <span className="inline-flex items-center gap-2">
            <Dot tone={deployTone(dep.status)} />
            <span className="text-foreground/90">{st?.latest_deployment?.[0]}</span>
            <span>· {timeAgo(dep.created_at)}</span>
          </span>
        ) : (
          "—"
        )}
      </td>
      <td className="px-4 py-3 text-muted-foreground">{MODE[app.access_mode]}</td>
      <td className="pr-3 text-muted-foreground/60">
        <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
      </td>
    </tr>
  );
}

function eventTone(e: RepoEvent): Tone {
  if (e.status === "success" || e.status === "published") return "success";
  if (/fail|timed_out|error/.test(e.status ?? "")) return "destructive";
  if (e.kind === "release") return "default";
  return "muted";
}

export function EventList({ events }: { events: RepoEvent[] }) {
  return (
    <ol className="py-1.5">
      {events.map((e) => (
        <li key={e.id} className="flex gap-3 px-4 py-2.5">
          <Dot tone={eventTone(e)} className="mt-1.5" />
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1 leading-snug">{e.title}</span>
              {e.status && <Badge tone={eventTone(e)}>{e.status}</Badge>}
            </div>
            <div className="mt-0.5 truncate text-xs text-muted-foreground">
              {e.repo}
              {e.author ? ` · ${e.author}` : ""} · {timeAgo(e.occurred_at)}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

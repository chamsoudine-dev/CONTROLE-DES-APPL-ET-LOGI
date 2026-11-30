// Accueil : santé globale, indicateurs, points d'attention, applications, activité et raccourcis.
import * as React from "react";
import { ArrowRight, ChevronRight, KeyRound, Plus, RefreshCw, ScrollText, ShieldAlert, Sparkles } from "lucide-react";
import {
  call,
  errorMessage,
  type AlertItem,
  type App,
  type AppStatus,
  type License,
  type PollSummary,
  type Profile,
  type RateState,
  type RepoEvent,
  type RevocationInfo,
  type Sale,
  type SyncStatus,
} from "@/lib/api";
import { cn, timeAgo } from "@/lib/utils";
import { dailySeries } from "@/lib/stats";
import { greeting, healthLabel, healthScore } from "@/lib/health";
import { Alert, Badge, Button, Dot, Empty, Spinner, type Tone } from "@/components/ui";
import { ScoreRing, Sparkline, TimeBars } from "@/components/charts";
import type { PageId, PageProps } from "./registry";

type StatusMap = Record<string, AppStatus | "error">;
const DAY = 86_400_000;

interface Data {
  apps: App[];
  alerts: AlertItem[];
  events: RepoEvent[];
  rate: RateState | null;
  licenses: License[];
  sales: Sale[];
  sync: SyncStatus | null;
  rev: RevocationInfo | null;
  profile: Profile | null;
}

const optional = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

export function DashboardPage({ nav }: PageProps) {
  const [d, setD] = React.useState<Data | null>(null);
  const [statuses, setStatuses] = React.useState<StatusMap>({});
  const [polling, setPolling] = React.useState(false);
  const [msg, setMsg] = React.useState("");
  const [updatedAt, setUpdatedAt] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const [apps, alerts, events, rate, licenses, sales, sync, rev, profile] = await Promise.all([
      call<App[]>("apps_list"),
      call<AlertItem[]>("alerts_list"),
      call<RepoEvent[]>("repo_events", { appId: null, limit: 200 }),
      optional(call<RateState | null>("github_rate")),
      optional(call<License[]>("licenses_list")),
      optional(call<Sale[]>("sales_list")),
      optional(call<SyncStatus>("sync_status")),
      optional(call<RevocationInfo>("revocations_info")),
      optional(call<Profile>("profile_get")),
    ]);
    setD({ apps, alerts, events, rate, licenses: licenses ?? [], sales: sales ?? [], sync, rev, profile });
    // Un seul appel de statut par appli, partagé entre le tableau et les indicateurs.
    const entries = await Promise.all(
      apps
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
      setMsg(
        `${s.repos} dépôt(s), ${s.requests} requête(s) dont ${s.not_modified} sans changement (sans quota), ${s.new_events} nouvel(s) évènement(s).${s.errors.length ? " Erreurs : " + s.errors.join(" ; ") : ""}`,
      );
      await load();
    } catch (e) {
      setMsg(errorMessage(e));
    } finally {
      setPolling(false);
    }
  }

  if (!d) {
    return (
      <div className="flex items-center gap-2 py-20 text-sm text-muted-foreground">
        {msg ? <Alert tone="destructive">{msg}</Alert> : <><Spinner /> Chargement du tableau de bord…</>}
      </div>
    );
  }

  const now = Date.now();
  const monitored = d.apps.filter((a) => a.access_mode !== "disabled");
  const online = monitored.filter((a) => (statuses[a.id] as AppStatus | undefined)?.online === true).length;
  const offline = monitored.filter((a) => (statuses[a.id] as AppStatus | undefined)?.online === false);
  const expiring = d.licenses.filter((l) => l.status === "active" && l.expires_at && new Date(l.expires_at).getTime() - now <= 30 * DAY && new Date(l.expires_at).getTime() >= now);
  const activeLicenses = d.licenses.filter((l) => l.status === "active" && (!l.expires_at || new Date(l.expires_at).getTime() >= now)).length;
  const conflicts = d.sync?.conflicts ?? 0;
  const unpublished = d.rev?.status.unpublished ?? 0;
  const { score, parts } = healthScore({
    monitored: monitored.length,
    online,
    alerts: d.alerts.length,
    quotaRemaining: d.rate?.remaining ?? null,
    quotaLimit: d.rate?.limit ?? null,
    expiringLicenses: expiring.length,
    syncConflicts: conflicts,
  });

  // Revenus : devise la plus utilisée, jamais d'addition entre devises.
  const cur = mostFrequent(d.sales.map((s) => s.currency)) ?? "XOF";
  const revDays = dailySeries([], 30, now).map((x) =>
    d.sales.filter((s) => s.currency === cur && new Date(s.created_at).getTime() >= x.day && new Date(s.created_at).getTime() < x.day + DAY).reduce((a, s) => a + s.amount_cents, 0),
  );
  const rev30 = revDays.reduce((a, b) => a + b, 0);

  const activity = dailySeries(d.events.map((e) => new Date(e.occurred_at).getTime()), 14, now).map((p) => ({
    key: p.day,
    label: new Date(p.day).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }),
    value: p.count,
  }));

  const attention: { tone: Tone; title: string; detail: string; to?: PageId; appId?: string }[] = [
    ...offline.map((a) => ({ tone: "destructive" as Tone, title: `${a.name} est hors ligne`, detail: "La vérification de santé ne répond pas.", to: "app" as PageId, appId: a.id })),
    ...d.alerts.map((a) => ({ tone: (a.level === "error" ? "destructive" : "warning") as Tone, title: a.message, detail: a.level === "error" ? "Erreur" : "Avertissement", to: a.app_id ? ("app" as PageId) : undefined, appId: a.app_id ?? undefined })),
    ...(conflicts ? [{ tone: "warning" as Tone, title: `${conflicts} conflit(s) de synchronisation`, detail: "Choisissez la version à conserver.", to: "sync" as PageId }] : []),
    ...(expiring.length ? [{ tone: "warning" as Tone, title: `${expiring.length} licence(s) expirent sous 30 jours`, detail: "Prolongez-les ou relancez les clients.", to: "licenses" as PageId }] : []),
    ...(unpublished ? [{ tone: "warning" as Tone, title: `${unpublished} révocation(s) non publiée(s)`, detail: "Les applications acceptent encore ces licences.", to: "licenses" as PageId }] : []),
    ...(d.rate && d.rate.remaining < 500 ? [{ tone: "warning" as Tone, title: "Quota GitHub presque épuisé", detail: `${d.rate.remaining} requêtes restantes sur ${d.rate.limit}.` }] : []),
  ];

  const name = d.profile?.display_name?.split(" ")[0];

  return (
    <div className="space-y-6">
      {/* ------------------------------------------------ en-tête et santé */}
      <section className="relative overflow-hidden rounded-xl border bg-card">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,hsl(var(--primary)/0.14),transparent_60%)]" aria-hidden />
        <div className="relative flex flex-wrap items-center gap-6 p-6">
          <div className="min-w-0 flex-1">
            <p className="text-sm capitalize text-muted-foreground">{new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</p>
            <h1 className="mt-1 text-[28px] font-semibold leading-tight">
              {greeting()}
              {name ? `, ${name}` : ""}.
            </h1>
            <p className="mt-1.5 max-w-xl text-sm text-muted-foreground">
              {attention.length === 0
                ? `Tout fonctionne : ${online} application(s) en ligne, aucune alerte.`
                : `${attention.length} point(s) demandent votre attention.`}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => nav.go("add-app")}>
                <Plus className="h-4 w-4" /> Ajouter une appli
              </Button>
              <Button size="sm" variant="outline" onClick={() => nav.go("licenses")}>
                <KeyRound className="h-3.5 w-3.5" /> Émettre une licence
              </Button>
              <Button size="sm" variant="outline" onClick={() => nav.go("sync")}>
                <RefreshCw className="h-3.5 w-3.5" /> Synchronisation
              </Button>
              <Button size="sm" variant="outline" onClick={() => nav.go("audit")}>
                <ScrollText className="h-3.5 w-3.5" /> Journal d'audit
              </Button>
            </div>
          </div>
          <div className="flex items-center gap-5 rounded-lg border bg-background/60 p-4">
            <ScoreRing score={score} label="Santé globale" />
            <div className="min-w-[11rem]">
              <div className="text-xs text-muted-foreground">Santé globale</div>
              <div className="text-lg font-semibold">{healthLabel(score)}</div>
              <ul className="mt-2 space-y-1">
                {parts.map((p) => (
                  <li key={p.label} className="flex items-center gap-2 text-xs">
                    <span className="w-24 truncate text-muted-foreground">{p.label}</span>
                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                      <span className={cn("block h-full rounded-full", p.points / p.max >= 0.8 ? "bg-success" : p.points / p.max >= 0.5 ? "bg-warning" : "bg-destructive")} style={{ width: `${(p.points / p.max) * 100}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {msg && <Alert tone="muted">{msg}</Alert>}

      {/* ------------------------------------------------ indicateurs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Applications en ligne" value={`${online}`} suffix={monitored.length ? ` / ${monitored.length}` : undefined} sub={offline.length ? `${offline.length} hors ligne` : monitored.length ? "toutes opérationnelles" : "aucune surveillée"} tone={offline.length ? "destructive" : "success"} onClick={() => document.getElementById("apps-h")?.scrollIntoView({ behavior: "smooth" })} />
        <Kpi label="Revenus · 30 jours" value={money(rev30, cur)} sub={`${d.sales.length} vente(s) au total`} onClick={() => nav.go("licenses")}>
          <Sparkline values={revDays} label="Revenus quotidiens" className="h-6" />
        </Kpi>
        <Kpi label="Licences actives" value={`${activeLicenses}`} sub={expiring.length ? `${expiring.length} expirent sous 30 j` : "aucune échéance proche"} tone={expiring.length ? "warning" : undefined} onClick={() => nav.go("licenses")} />
        <Kpi label="Quota GitHub" value={d.rate ? `${d.rate.remaining}` : "—"} sub={d.rate ? `sur ${d.rate.limit} requêtes / heure` : "GitHub non connecté"} tone={d.rate && d.rate.remaining < 500 ? "warning" : undefined}>
          {d.rate && (
            <div className="h-1 overflow-hidden rounded-full bg-muted">
              <div className={cn("h-full rounded-full", d.rate.remaining < 500 ? "bg-warning" : "bg-primary")} style={{ width: `${Math.min(100, (d.rate.remaining / Math.max(1, d.rate.limit)) * 100)}%` }} />
            </div>
          )}
        </Kpi>
      </div>

      {/* ------------------------------------------------ points d'attention */}
      {attention.length > 0 && (
        <section className="rounded-lg border bg-card">
          <h2 className="flex items-center gap-2 border-b px-5 py-3.5 text-[15px] font-semibold">
            <ShieldAlert className="h-4 w-4 text-warning" /> Points d'attention <span className="text-muted-foreground">({attention.length})</span>
          </h2>
          <ul className="divide-y">
            {attention.slice(0, 8).map((a, i) => (
              <li key={i}>
                <button
                  disabled={!a.to}
                  onClick={() => a.to && nav.go(a.to, a.appId)}
                  className={cn("flex w-full items-center gap-3 px-5 py-3 text-left text-sm", a.to && "hover:bg-muted/40")}
                >
                  <Dot tone={a.tone} />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{a.title}</span>
                    <span className="ml-2 text-muted-foreground">{a.detail}</span>
                  </span>
                  {a.to && <ArrowRight className="h-4 w-4 text-muted-foreground" />}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ------------------------------------------------ applications + activité */}
      <div className="flex flex-wrap items-start gap-6">
        <section aria-labelledby="apps-h" className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 id="apps-h" className="text-[15px] font-semibold">
              Applications
            </h2>
            <div className="flex items-center gap-3">
              {updatedAt && <span className="hidden text-xs text-muted-foreground sm:inline">Actualisé {timeAgo(updatedAt)}</span>}
              <Button variant="ghost" size="sm" onClick={pollNow} disabled={polling}>
                {polling ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />} Actualiser
              </Button>
            </div>
          </div>
          {d.apps.length === 0 ? (
            <div className="rounded-lg border bg-card p-8 text-center">
              <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary">
                <Sparkles className="h-5 w-5" />
              </div>
              <div className="font-medium">Ajoutez votre première application</div>
              <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">Suivez sa disponibilité, ses déploiements, ses clés et ses licences depuis un seul endroit.</p>
              <Button size="sm" className="mt-4" onClick={() => nav.go("add-app")}>
                <Plus className="h-4 w-4" /> Ajouter une appli
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border bg-card">
              <table className="w-full min-w-[640px] border-collapse whitespace-nowrap text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="border-b px-4 py-3 font-medium">Application</th>
                    <th className="border-b px-4 py-3 font-medium">Statut</th>
                    <th className="border-b px-4 py-3 font-medium">Temps de réponse</th>
                    <th className="border-b px-4 py-3 font-medium">Dernier déploiement</th>
                    <th className="w-8 border-b" aria-hidden />
                  </tr>
                </thead>
                <tbody>
                  {d.apps.map((a) => (
                    <AppRow key={a.id} app={a} status={statuses[a.id]} onOpen={() => nav.go("app", a.id)} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="act-h" className="flex min-w-0 flex-[1_1_320px] flex-col gap-3">
          <h2 id="act-h" className="text-[15px] font-semibold">
            Activité des dépôts · 14 jours
          </h2>
          <div className="rounded-lg border bg-card p-4">
            {d.events.length === 0 ? <Empty>Aucun évènement de dépôt pour l'instant.</Empty> : <TimeBars points={activity} unit="évènement(s)" height={110} />}
          </div>
          <div className="rounded-lg border bg-card">
            {d.events.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">Les commits, pull requests, workflows et releases de vos dépôts apparaîtront ici.</p>
            ) : (
              <EventList events={d.events.slice(0, 8)} />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function mostFrequent(xs: string[]): string | undefined {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function money(cents: number, cur: string) {
  try {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(cents / 100);
  } catch {
    return `${Math.round(cents / 100)} ${cur}`;
  }
}

function Kpi({
  label,
  value,
  suffix,
  sub,
  tone,
  onClick,
  children,
}: {
  label: string;
  value: string;
  suffix?: string;
  sub: string;
  tone?: "success" | "warning" | "destructive";
  onClick?: () => void;
  children?: React.ReactNode;
}) {
  const subTone = { success: "text-success", warning: "text-warning", destructive: "text-destructive" };
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick} className={cn("flex flex-col gap-2.5 rounded-lg border bg-card p-[18px] text-left", onClick && "transition-colors hover:border-primary/40")}>
      <span className="text-[13px] text-muted-foreground">{label}</span>
      <span className="tabular text-[28px] font-semibold leading-none tracking-tightish">
        {value}
        {suffix && <span className="text-lg font-medium text-muted-foreground/70">{suffix}</span>}
      </span>
      {children}
      <span className={cn("text-xs", tone ? subTone[tone] : "text-muted-foreground")}>{sub}</span>
    </Tag>
  );
}

const MODE: Record<App["access_mode"], string> = { read_only: "Lecture seule", read_write: "Lecture-écriture", disabled: "Désactivée" };

function deployTone(status: string | null | undefined): Tone {
  if (/ready|success/i.test(status ?? "")) return "success";
  if (/error|fail/i.test(status ?? "")) return "destructive";
  return "muted";
}

function AppRow({ app, status, onOpen }: { app: App; status: AppStatus | "error" | undefined; onOpen: () => void }) {
  const st = status && status !== "error" ? status : null;
  const dep = st?.latest_deployment?.[1];
  const latencies = (st?.urls ?? []).map(([, h]) => h.latency_ms);
  const latency = latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null;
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
            {app.icon?.startsWith("data:") ? <img src={app.icon} alt="" className="h-full w-full object-cover" /> : app.icon || app.name.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 max-w-[240px]">
            <div className="truncate font-medium">{app.name}</div>
            <div className="truncate text-xs text-muted-foreground">
              <span className="font-mono">{app.repo ?? "pas de dépôt"}</span> · {MODE[app.access_mode]}
            </div>
          </div>
        </div>
      </td>
      <td className="px-4 py-3">{badge}</td>
      <td className="px-4 py-3 tabular text-muted-foreground">
        {latency === null ? (
          "—"
        ) : (
          <span className={cn(latency > 1500 ? "text-warning" : "text-foreground/90")}>
            {latency} ms
          </span>
        )}
      </td>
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

const KIND_LABEL: Record<RepoEvent["kind"], string> = { commit: "Commit", branch: "Branche", pull_request: "Pull request", workflow_run: "Workflow", release: "Release" };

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
              {KIND_LABEL[e.kind] ?? e.kind} · {e.repo}
              {e.author ? ` · ${e.author}` : ""} · {timeAgo(e.occurred_at)}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}


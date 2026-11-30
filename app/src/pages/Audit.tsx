// Journal d'audit : intégrité de la chaîne SHA-256, statistiques, détection d'anomalies et explorateur.
// Toutes les analyses sont calculées localement à partir du journal ; rien ne quitte l'appareil.
import * as React from "react";
import { CheckCircle2, Download, FileJson, RefreshCw, Search, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { call, errorMessage, type AuditEntry, type ChainReport } from "@/lib/api";
import {
  actionLabel,
  CATEGORY_LABELS,
  categoryOf,
  isFailure,
  isOffHours,
  prettyDetails,
  RISK_LABELS,
  riskOf,
  toCsv,
  type Category,
  type Risk,
} from "@/lib/audit";
import {
  controlLimits,
  countBy,
  dailySeries,
  detectBursts,
  interArrivals,
  mean,
  median,
  normalizedEntropy,
  pctChange,
  quantile,
  robustZ,
  stdev,
  weekHourMatrix,
} from "@/lib/stats";
import { cn, formatDate } from "@/lib/utils";
import { Badge, Button, Empty, Modal, PageHeader, Select, Spinner, type Tone } from "@/components/ui";
import { fmt, Heatmap, RankBars, SegmentBar, Sparkline, TimeBars, type BarPoint } from "@/components/charts";
import type { PageProps } from "./registry";

type Row = AuditEntry & { t: number; cat: Category; risk: Risk; fail: boolean };
type Period = "24h" | "7d" | "30d" | "90d" | "all";
const PERIODS: { id: Period; label: string; days: number }[] = [
  { id: "24h", label: "24 h", days: 1 },
  { id: "7d", label: "7 j", days: 7 },
  { id: "30d", label: "30 j", days: 30 },
  { id: "90d", label: "90 j", days: 90 },
  { id: "all", label: "Tout", days: 0 },
];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PAGE = 1000;
const MAX_PAGES = 50;
const DAYS_FR = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const riskTone: Record<Risk, Tone> = { high: "destructive", medium: "warning", low: "muted" };
const dur = (ms: number) =>
  ms < 60_000 ? `${fmt(ms / 1000, 0)} s` : ms < HOUR ? `${fmt(ms / 60_000, 0)} min` : ms < DAY ? `${fmt(ms / HOUR, 1)} h` : `${fmt(ms / DAY, 1)} j`;

export function AuditPage(props: PageProps) {
  void props;
  const [rows, setRows] = React.useState<Row[] | null>(null);
  const [truncated, setTruncated] = React.useState(false);
  const [chain, setChain] = React.useState<{ ok: true; report: ChainReport } | { ok: false; error: string } | null>(null);
  const [verifying, setVerifying] = React.useState(false);
  const [loadErr, setLoadErr] = React.useState("");
  const [period, setPeriod] = React.useState<Period>("30d");
  const [q, setQ] = React.useState("");
  const [cat, setCat] = React.useState<Category | "">("");
  const [action, setAction] = React.useState("");
  const [outcome, setOutcome] = React.useState<"" | "ok" | "fail">("");
  const [risk, setRisk] = React.useState<Risk | "">("");
  const [page, setPage] = React.useState(0);
  const [open, setOpen] = React.useState<Row | null>(null);

  const load = React.useCallback(async () => {
    setLoadErr("");
    const all: AuditEntry[] = [];
    let more = false;
    for (let p = 0; p < MAX_PAGES; p++) {
      const chunk = await call<AuditEntry[]>("audit_list", { limit: PAGE, offset: p * PAGE });
      all.push(...chunk);
      if (chunk.length < PAGE) break;
      if (p === MAX_PAGES - 1) more = true;
    }
    setTruncated(more);
    setRows(
      all.map((e) => ({ ...e, t: new Date(e.ts).getTime(), cat: categoryOf(e.action), risk: riskOf(e), fail: isFailure(e) })),
    );
  }, []);

  const verify = React.useCallback(async () => {
    setVerifying(true);
    try {
      setChain({ ok: true, report: await call<ChainReport>("audit_verify") });
    } catch (e) {
      setChain({ ok: false, error: errorMessage(e) });
    } finally {
      setVerifying(false);
    }
  }, []);

  React.useEffect(() => {
    load().catch((e) => setLoadErr(errorMessage(e)));
    verify();
  }, [load, verify]);

  const now = Date.now();
  const days = PERIODS.find((p) => p.id === period)!.days;
  const from = days ? now - days * DAY : -Infinity;
  const inPeriod = React.useMemo(() => (rows ?? []).filter((r) => r.t >= from), [rows, from]);

  const filtered = React.useMemo(() => {
    const s = q.trim().toLowerCase();
    return inPeriod.filter(
      (r) =>
        (!cat || r.cat === cat) &&
        (!action || r.action === action) &&
        (!risk || r.risk === risk) &&
        (!outcome || (outcome === "ok" ? !r.fail : r.fail)) &&
        (!s ||
          r.action.toLowerCase().includes(s) ||
          actionLabel(r.action).toLowerCase().includes(s) ||
          r.target.toLowerCase().includes(s) ||
          r.actor.toLowerCase().includes(s) ||
          r.details.toLowerCase().includes(s) ||
          String(r.seq) === s),
    );
  }, [inPeriod, q, cat, action, risk, outcome]);

  React.useEffect(() => setPage(0), [q, cat, action, risk, outcome, period]);

  const a = React.useMemo(() => analyse(filtered, rows ?? [], period, days, now), [filtered, rows, period, days, now]);

  if (!rows && !loadErr) {
    return (
      <div className="flex items-center gap-2 py-20 text-sm text-muted-foreground">
        <Spinner /> Lecture et vérification du journal…
      </div>
    );
  }

  const pages = Math.max(1, Math.ceil(filtered.length / 50));
  const shown = filtered.slice(page * 50, page * 50 + 50);
  const hasFilter = !!(q || cat || action || outcome || risk);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Journal d'audit"
        description="Registre inaltérable de chaque action, chaîné par SHA-256 et analysé localement."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => load().catch((e) => setLoadErr(errorMessage(e)))}>
              <RefreshCw className="h-3.5 w-3.5" /> Actualiser
            </Button>
            <Button variant="outline" size="sm" disabled={!filtered.length} onClick={() => download(`journal-audit-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(filtered), "text/csv")}>
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
            <Button variant="outline" size="sm" disabled={!filtered.length} onClick={() => download(`journal-audit-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(filtered.map(({ t, cat, risk, fail, ...e }) => (void t, void cat, void risk, void fail, e)), null, 2), "application/json")}>
              <FileJson className="h-3.5 w-3.5" /> JSON
            </Button>
          </>
        }
      />

      {loadErr && <div className="rounded-md border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">{loadErr}</div>}

      <IntegrityBanner chain={chain} verifying={verifying} onVerify={verify} total={rows?.length ?? 0} truncated={truncated} />

      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Période" className="inline-flex rounded-md border bg-muted/60 p-0.5">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              role="radio"
              aria-checked={period === p.id}
              onClick={() => setPeriod(p.id)}
              className={cn("rounded-[6px] px-3 py-1 text-sm font-medium", period === p.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {p.label}
            </button>
          ))}
        </div>
        <Select value={cat} onChange={(e) => setCat(e.target.value as Category | "")} className="h-9 w-auto min-w-[12rem]">
          <option value="">Toutes les catégories</option>
          {(Object.keys(CATEGORY_LABELS) as Category[]).map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </Select>
        <Select value={outcome} onChange={(e) => setOutcome(e.target.value as "" | "ok" | "fail")} className="h-9 w-auto">
          <option value="">Tous les résultats</option>
          <option value="ok">Réussites</option>
          <option value="fail">Échecs et refus</option>
        </Select>
        <Select value={risk} onChange={(e) => setRisk(e.target.value as Risk | "")} className="h-9 w-auto">
          <option value="">Toute sensibilité</option>
          <option value="high">Sensibilité élevée</option>
          <option value="medium">Sensibilité moyenne</option>
          <option value="low">Sensibilité faible</option>
        </Select>
        {action && (
          <Badge tone="default">
            {actionLabel(action)}
            <button aria-label="Retirer le filtre d'action" onClick={() => setAction("")} className="ml-0.5">
              <X className="h-3 w-3" />
            </button>
          </Badge>
        )}
        {hasFilter && (
          <button className="text-sm text-primary hover:underline" onClick={() => { setQ(""); setCat(""); setAction(""); setOutcome(""); setRisk(""); }}>
            Réinitialiser
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Évènements" value={fmt(a.total)} sub={a.delta === null ? "sur la période" : `${a.delta >= 0 ? "+" : ""}${fmt(a.delta, 0)} % vs période précédente`} spark={a.series.map((p) => p.value)} />
        <Kpi label="Taux d'échec" value={`${fmt(a.failRate, 1)} %`} sub={`${fmt(a.failures)} échec(s) ou refus`} tone={a.failRate > 5 ? "warning" : undefined} />
        <Kpi label="Actions sensibles" value={fmt(a.high)} sub="sensibilité élevée" tone={a.high > 0 ? "warning" : undefined} />
        <Kpi label="Hors heures" value={`${fmt(a.offPct, 0)} %`} sub="avant 7 h, après 21 h, week-end" />
        <Kpi label="Anomalies" value={fmt(a.anomalies.length)} sub="périodes hors contrôle (> μ + 3σ)" tone={a.anomalies.length > 0 ? "warning" : undefined} />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Panel
            title="Activité et carte de contrôle"
            hint={`Carte de Shewhart sur ${a.series.length} ${a.hourly ? "heures" : "jours"} : une barre au-dessus de μ + 3σ, ou de z-score robuste > 3,5, est signalée.`}
          >
            {a.total === 0 ? <Empty>Aucun évènement sur cette période.</Empty> : <TimeBars points={a.series} limits={a.limits} unit="évènement(s)" />}
          </Panel>
      <Panel title="Statistiques descriptives" hint="Calculées sur les évènements affichés (période et filtres).">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-4">
            <Stat label={`Moyenne / ${a.hourly ? "heure" : "jour"}`} value={fmt(a.perBucketMean, 2)} />
            <Stat label="Écart-type σ" value={fmt(a.perBucketSd, 2)} />
            <Stat label={`Pic / ${a.hourly ? "heure" : "jour"}`} value={fmt(a.peak)} />
            <Stat label="Intervalle médian" value={a.iaMedian === null ? "—" : dur(a.iaMedian)} />
            <Stat label="Intervalle P95" value={a.iaP95 === null ? "—" : dur(a.iaP95)} />
            <Stat label="Heure de pointe" value={a.peakHour === null ? "—" : `${a.peakHour} h`} />
            <Stat label="Acteurs distincts" value={fmt(a.actors)} />
            <Stat label="Types d'actions" value={fmt(a.actionTypes)} />
            <Stat label="Diversité (entropie)" value={fmt(a.entropy, 2)} help="0 = une seule action, 1 = répartition uniforme" />
            <Stat label="Premier évènement" value={a.first ? formatDate(new Date(a.first).toISOString()) : "—"} />
            <Stat label="Dernier évènement" value={a.last ? formatDate(new Date(a.last).toISOString()) : "—"} />
            <Stat label="Entrées (total)" value={fmt(rows?.length ?? 0)} />
          </dl>
        </Panel>
        </div>
        <Panel title="Signaux de sécurité" hint="Règles de détection appliquées localement.">
          <Signals signals={a.signals} />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
        <Panel title="Rythme hebdomadaire" hint="Volume par jour de la semaine et par heure.">
          <Heatmap
            matrix={a.matrix}
            rowLabels={DAYS_FR}
            colLabels={Array.from({ length: 24 }, (_, h) => `${h}h`)}
            cellLabel={(r, c, v) => `${DAYS_FR[r]} ${c} h – ${c + 1} h : ${fmt(v)} évènement(s)`}
          />
        </Panel>
        <Panel title="Actions les plus fréquentes" hint="Cliquez pour filtrer le journal.">
          {a.topActions.length === 0 ? (
            <Empty>Rien à afficher.</Empty>
          ) : (
            <RankBars
              items={a.topActions.map(([k, v]) => ({ key: k, label: actionLabel(k), value: v, tone: riskOf({ action: k, outcome: "ok" }) === "high" ? "warning" : "primary" }))}
              onSelect={(k) => setAction(action === k ? "" : k)}
              selected={action}
            />
          )}
        </Panel>
        <Panel title="Par catégorie" hint="Volume et taux d'échec de chaque famille d'actions.">
          <ul className="divide-y">
            {a.categories.map((c) => (
              <li key={c.cat}>
                <button onClick={() => setCat(cat === c.cat ? "" : c.cat)} className={cn("flex w-full items-center gap-3 px-1 py-2 text-left text-sm hover:bg-muted/50", cat === c.cat && "bg-muted")}>
                  <span className="min-w-0 flex-1 truncate">{CATEGORY_LABELS[c.cat]}</span>
                  <span className="tabular text-muted-foreground">{fmt(c.count)}</span>
                  <span className={cn("w-16 text-right tabular text-xs", c.failRate > 0 ? "text-warning" : "text-muted-foreground")}>
                    {fmt(c.failRate, 1)} % éch.
                  </span>
                </button>
              </li>
            ))}
            {a.categories.length === 0 && <Empty>Rien à afficher.</Empty>}
          </ul>
          <div className="mt-4">
            <p className="mb-2 text-xs font-medium text-muted-foreground">Répartition par sensibilité</p>
            <SegmentBar
              segments={[
                { label: "Faible", value: a.byRisk.low, className: "bg-muted-foreground/50" },
                { label: "Moyenne", value: a.byRisk.medium, className: "bg-warning" },
                { label: "Élevée", value: a.byRisk.high, className: "bg-destructive" },
              ]}
            />
          </div>
        </Panel>
      </div>


      <section className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
          <h2 className="text-[15px] font-semibold">
            Évènements <span className="text-muted-foreground">({fmt(filtered.length)})</span>
          </h2>
          <label className="ml-auto flex h-9 w-full max-w-xs items-center gap-2 rounded-md border border-input bg-background px-3 focus-within:border-primary">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Action, cible, acteur, n°…"
              aria-label="Rechercher dans le journal"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
            />
          </label>
        </div>
        {shown.length === 0 ? (
          <Empty>Aucun évènement ne correspond.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse whitespace-nowrap text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="border-b px-4 py-2.5 font-medium">N°</th>
                  <th className="border-b px-4 py-2.5 font-medium">Date</th>
                  <th className="border-b px-4 py-2.5 font-medium">Action</th>
                  <th className="border-b px-4 py-2.5 font-medium">Cible</th>
                  <th className="border-b px-4 py-2.5 font-medium">Résultat</th>
                  <th className="border-b px-4 py-2.5 font-medium">Sensibilité</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.seq} tabIndex={0} onClick={() => setOpen(r)} onKeyDown={(e) => e.key === "Enter" && setOpen(r)} className="cursor-pointer border-b last:border-b-0 hover:bg-muted/40">
                    <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">#{r.seq}</td>
                    <td className="px-4 py-2.5 tabular text-muted-foreground">{formatDate(r.ts)}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium">{actionLabel(r.action)}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">{r.action}</div>
                    </td>
                    <td className="max-w-[260px] truncate px-4 py-2.5 text-muted-foreground">{r.target || "—"}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={r.fail ? "destructive" : "success"} dot>
                        {r.fail ? r.outcome : "réussi"}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone={riskTone[r.risk]}>{RISK_LABELS[r.risk]}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-between border-t px-4 py-2.5 text-sm text-muted-foreground">
            <span>
              Page {page + 1} sur {pages}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
                Précédent
              </Button>
              <Button size="sm" variant="outline" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                Suivant
              </Button>
            </div>
          </div>
        )}
      </section>

      <EntryModal row={open} rows={rows ?? []} onClose={() => setOpen(null)} />
    </div>
  );
}

// ---------------------------------------------------------------------------- analyses

interface Signal {
  level: "critical" | "warning" | "info";
  title: string;
  detail: string;
}

function analyse(f: Row[], all: Row[], period: Period, days: number, now: number) {
  const hourly = period === "24h";
  const times = f.map((r) => r.t);
  let series: BarPoint[];
  if (hourly) {
    const start = now - 23 * HOUR;
    const base = new Date(start);
    base.setMinutes(0, 0, 0);
    const counts = new Array(24).fill(0);
    for (const t of times) {
      const i = Math.floor((t - base.getTime()) / HOUR);
      if (i >= 0 && i < 24) counts[i]++;
    }
    series = counts.map((c, i) => {
      const d = new Date(base.getTime() + i * HOUR);
      return { key: i, label: `${d.getHours()} h`, value: c };
    });
  } else {
    const span = days || Math.max(7, Math.min(365, Math.ceil((now - Math.min(now, ...times)) / DAY) + 1));
    series = dailySeries(times, span, now).map((p) => ({
      key: p.day,
      label: new Date(p.day).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }),
      value: p.count,
    }));
  }
  const values = series.map((p) => p.value);
  const limits = controlLimits(values);
  const z = robustZ(values);
  series = series.map((p, i) => {
    const out = limits.sigma > 0 && p.value > limits.ucl;
    const zi = z[i] ?? 0;
    const robust = zi > 3.5 && p.value >= 3;
    return out || robust ? { ...p, flag: out ? "au-dessus de μ + 3σ" : `z-score robuste ${fmt(zi, 1)}` } : p;
  });
  const anomalies = series.filter((p) => p.flag);

  const failures = f.filter((r) => r.fail).length;
  const prev = days ? all.filter((r) => r.t >= now - 2 * days * DAY && r.t < now - days * DAY).length : 0;
  const delta = days ? pctChange(f.length, prev) : null;
  const ia = interArrivals(times);
  const hourCounts = new Array(24).fill(0);
  for (const t of times) hourCounts[new Date(t).getHours()]++;
  const peakHour = times.length ? hourCounts.indexOf(Math.max(...hourCounts)) : null;
  const actionCounts = countBy(f, (r) => r.action);
  const byRisk = { low: 0, medium: 0, high: 0 };
  for (const r of f) byRisk[r.risk]++;

  const categories = countBy(f, (r) => r.cat).map(([c, n]) => {
    const fails = f.filter((r) => r.cat === c && r.fail).length;
    return { cat: c as Category, count: n, failRate: (fails / n) * 100 };
  });

  // ---------------- règles de détection
  const signals: Signal[] = [];
  const failTimes = f.filter((r) => r.fail).map((r) => r.t);
  for (const b of detectBursts(failTimes, 5 * 60_000, 3)) {
    signals.push({
      level: "critical",
      title: `Rafale d'échecs : ${b.count} en moins de 5 min`,
      detail: `${formatDate(new Date(b.start).toISOString())} → ${formatDate(new Date(b.end).toISOString())}. Possible tentative d'accès ou erreur répétée.`,
    });
  }
  const authFails = f.filter((r) => r.cat === "auth" && r.fail).length;
  if (authFails > 0) signals.push({ level: authFails >= 3 ? "critical" : "warning", title: `${authFails} échec(s) d'authentification`, detail: "Déverrouillage, PIN ou 2FA refusés." });
  const denied = f.filter((r) => r.action === "policy.denied" || r.outcome === "denied").length;
  if (denied > 0) signals.push({ level: "warning", title: `${denied} action(s) refusée(s) par la politique`, detail: "Tentatives bloquées par le mode d'accès d'une application." });
  const reveals = f.filter((r) => r.action === "secret.reveal").length;
  if (reveals > 0) signals.push({ level: reveals >= 10 ? "warning" : "info", title: `${reveals} secret(s) affiché(s) en clair`, detail: "Chaque affichage est une exposition potentielle." });
  const offHigh = f.filter((r) => r.risk === "high" && isOffHours(r.t)).length;
  if (offHigh > 0) signals.push({ level: "warning", title: `${offHigh} action(s) sensible(s) hors heures`, detail: "Actions à sensibilité élevée la nuit ou le week-end." });
  for (const p of anomalies.slice(0, 3)) {
    signals.push({ level: "info", title: `Pic d'activité : ${p.label}`, detail: `${p.value} évènements (${p.flag}).` });
  }

  return {
    hourly,
    total: f.length,
    failures,
    failRate: f.length ? (failures / f.length) * 100 : 0,
    high: byRisk.high,
    byRisk,
    offPct: f.length ? (f.filter((r) => isOffHours(r.t)).length / f.length) * 100 : 0,
    delta,
    series,
    limits: limits.sigma > 0 ? { center: limits.center, ucl: limits.ucl } : undefined,
    anomalies,
    matrix: weekHourMatrix(times),
    topActions: actionCounts.slice(0, 8),
    categories,
    signals,
    perBucketMean: mean(values),
    perBucketSd: stdev(values),
    peak: values.length ? Math.max(...values) : 0,
    iaMedian: ia.length ? median(ia) : null,
    iaP95: ia.length ? quantile(ia, 0.95) : null,
    peakHour,
    actors: new Set(f.map((r) => r.actor)).size,
    actionTypes: actionCounts.length,
    entropy: normalizedEntropy(actionCounts.map(([, n]) => n)),
    first: times.length ? Math.min(...times) : null,
    last: times.length ? Math.max(...times) : null,
  };
}

// ---------------------------------------------------------------------------- composants

function IntegrityBanner({
  chain,
  verifying,
  onVerify,
  total,
  truncated,
}: {
  chain: { ok: true; report: ChainReport } | { ok: false; error: string } | null;
  verifying: boolean;
  onVerify: () => void;
  total: number;
  truncated: boolean;
}) {
  const ok = chain?.ok === true;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-4 rounded-lg border px-4 py-3.5",
        chain === null ? "bg-card" : ok ? "border-success/25 bg-success/5" : "border-destructive/30 bg-destructive/10",
      )}
    >
      <div className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-lg", ok ? "bg-success/15 text-success" : chain ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground")}>
        {ok || !chain ? <ShieldCheck className="h-5 w-5" /> : <ShieldAlert className="h-5 w-5" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-medium">
          {chain === null ? "Vérification de l'intégrité…" : ok ? "Chaîne d'audit intègre" : "Intégrité compromise"}
        </div>
        <div className="text-sm text-muted-foreground">
          {chain === null
            ? "Recalcul de chaque empreinte SHA-256."
            : ok
              ? `${fmt(chain.report.entries)} entrées vérifiées une à une, aucune suppression ni modification. Empreinte de tête : `
              : chain.error}
          {ok && <code className="font-mono text-xs text-foreground">{chain.report.head.slice(0, 16)}…</code>}
          {truncated && ` Analyse limitée aux ${fmt(total)} entrées les plus récentes.`}
        </div>
      </div>
      <Button size="sm" variant="outline" onClick={onVerify} disabled={verifying}>
        {verifying ? <Spinner /> : <CheckCircle2 className="h-3.5 w-3.5" />} Revérifier
      </Button>
    </div>
  );
}

function Kpi({ label, value, sub, tone, spark }: { label: string; value: string; sub: string; tone?: "warning"; spark?: number[] }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card p-4">
      <span className="text-[13px] text-muted-foreground">{label}</span>
      <span className={cn("tabular text-[26px] font-semibold leading-none tracking-tightish", tone === "warning" && "text-warning")}>{value}</span>
      {spark && spark.length > 1 && <Sparkline values={spark} label={`Tendance : ${label}`} className="h-7" />}
      <span className="text-xs text-muted-foreground">{sub}</span>
    </div>
  );
}

function Panel({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border bg-card p-5">
      <div className="mb-4">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, help }: { label: string; value: string; help?: string }) {
  return (
    <div title={help}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 tabular text-lg font-semibold">{value}</dd>
    </div>
  );
}

function Signals({ signals }: { signals: Signal[] }) {
  if (!signals.length) {
    return (
      <div className="flex items-start gap-3 rounded-md border border-success/20 bg-success/5 p-3 text-sm">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        <div>
          <div className="font-medium">Aucun signal</div>
          <div className="text-muted-foreground">Pas de rafale d'échecs, de refus, ni d'activité hors contrôle sur la période.</div>
        </div>
      </div>
    );
  }
  const order = { critical: 0, warning: 1, info: 2 };
  const tone = { critical: "destructive", warning: "warning", info: "default" } as const;
  const lbl = { critical: "critique", warning: "attention", info: "info" };
  return (
    <ul className="space-y-2.5">
      {[...signals]
        .sort((x, y) => order[x.level] - order[y.level])
        .slice(0, 5)
        .map((s, i) => (
          <li key={i} className="rounded-md border p-3">
            <div className="flex items-start justify-between gap-2">
              <span className="text-sm font-medium leading-snug">{s.title}</span>
              <Badge tone={tone[s.level]}>{lbl[s.level]}</Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{s.detail}</p>
          </li>
        ))}
      {signals.length > 5 && <li className="px-1 text-xs text-muted-foreground">+ {signals.length - 5} autre(s) signal(aux) de moindre priorité.</li>}
    </ul>
  );
}

function EntryModal({ row, rows, onClose }: { row: Row | null; rows: Row[]; onClose: () => void }) {
  if (!row) return null;
  const prev = rows.find((r) => r.seq === row.seq - 1);
  const linked = !prev || prev.hash === row.prev_hash;
  return (
    <Modal open title={`Évènement #${row.seq}`} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div>
          <div className="text-base font-semibold">{actionLabel(row.action)}</div>
          <div className="font-mono text-xs text-muted-foreground">{row.action}</div>
        </div>
        <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2">
          <dt className="text-muted-foreground">Date</dt>
          <dd>{new Date(row.ts).toLocaleString("fr-FR", { dateStyle: "full", timeStyle: "medium" })}</dd>
          <dt className="text-muted-foreground">Acteur</dt>
          <dd className="break-all">{row.actor}</dd>
          <dt className="text-muted-foreground">Cible</dt>
          <dd className="break-all">{row.target || "—"}</dd>
          <dt className="text-muted-foreground">Catégorie</dt>
          <dd>{CATEGORY_LABELS[row.cat]}</dd>
          <dt className="text-muted-foreground">Résultat</dt>
          <dd>
            <Badge tone={row.fail ? "destructive" : "success"} dot>
              {row.fail ? row.outcome : "réussi"}
            </Badge>
          </dd>
          <dt className="text-muted-foreground">Sensibilité</dt>
          <dd>
            <Badge tone={riskTone[row.risk]}>{RISK_LABELS[row.risk]}</Badge>
            {isOffHours(row.t) && <span className="ml-2 text-xs text-muted-foreground">hors heures</span>}
          </dd>
        </dl>
        <div>
          <div className="mb-1 text-xs font-medium text-muted-foreground">Détails (aucun secret n'est jamais journalisé)</div>
          <pre className="max-h-48 overflow-auto rounded-md border bg-muted/50 p-3 font-mono text-xs">{prettyDetails(row.details) || "—"}</pre>
        </div>
        <div className="space-y-1.5 rounded-md border p-3">
          <div className="flex items-center gap-2 text-xs font-medium">
            {linked ? <ShieldCheck className="h-3.5 w-3.5 text-success" /> : <ShieldAlert className="h-3.5 w-3.5 text-destructive" />}
            {linked ? "Maillon relié à l'entrée précédente" : "Maillon non relié à l'entrée précédente"}
          </div>
          <div className="font-mono text-[11px] text-muted-foreground">
            <div className="break-all">précédent : {row.prev_hash}</div>
            <div className="break-all text-foreground">empreinte : {row.hash}</div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

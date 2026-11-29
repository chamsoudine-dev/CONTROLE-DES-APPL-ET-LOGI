// Bandeau KPI du tableau de bord : apps en ligne, quota GitHub, alertes, licences à échéance.
import { cn } from "@/lib/utils";

type Tone = "default" | "success" | "warning" | "destructive" | "muted";
const toneText: Record<Tone, string> = {
  default: "text-muted-foreground",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
  muted: "text-muted-foreground",
};

function KPICard({
  title,
  value,
  suffix,
  subtitle,
  tone,
  meter,
}: {
  title: string;
  value: number | string;
  suffix?: string;
  subtitle: string;
  tone: Tone;
  meter?: { ratio: number; tone: Tone };
}) {
  const bar: Record<Tone, string> = {
    default: "bg-primary",
    success: "bg-success",
    warning: "bg-warning",
    destructive: "bg-destructive",
    muted: "bg-muted-foreground",
  };
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border bg-card p-[18px]">
      <span className="text-[13px] text-muted-foreground">{title}</span>
      <span className="tabular text-[28px] font-semibold leading-none tracking-tightish">
        {value}
        {suffix && <span className="text-lg font-medium text-muted-foreground/70">{suffix}</span>}
      </span>
      {meter && (
        <div className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className={cn("h-full rounded-full", bar[meter.tone])} style={{ width: `${Math.round(meter.ratio * 100)}%` }} />
        </div>
      )}
      <span className={cn("text-xs", toneText[tone])}>{subtitle}</span>
    </div>
  );
}

interface DashboardKPIsProps {
  appsOnline: number;
  appsOffline: number;
  alertsCount: number;
  githubRateRemaining: number;
  githubRateLimit: number;
  licensesExpiring: number;
}

export function DashboardKPIs({
  appsOnline,
  appsOffline,
  alertsCount,
  githubRateRemaining,
  githubRateLimit,
  licensesExpiring,
}: DashboardKPIsProps) {
  const total = appsOnline + appsOffline;
  const ratio = githubRateLimit > 0 ? Math.min(1, githubRateRemaining / githubRateLimit) : 0;
  const low = githubRateRemaining < 500;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KPICard
        title="Applications en ligne"
        value={appsOnline}
        suffix={total > 0 ? ` / ${total}` : undefined}
        subtitle={appsOffline > 0 ? `${appsOffline} hors ligne` : "toutes opérationnelles"}
        tone={appsOffline > 0 ? "destructive" : "success"}
      />
      <KPICard
        title="Quota GitHub"
        value={githubRateRemaining}
        meter={{ ratio, tone: low ? "warning" : "success" }}
        subtitle={`sur ${githubRateLimit} requêtes / heure`}
        tone={low ? "warning" : "muted"}
      />
      <KPICard
        title="Alertes"
        value={alertsCount}
        subtitle={alertsCount > 0 ? "à traiter" : "aucune"}
        tone={alertsCount > 0 ? "warning" : "success"}
      />
      <KPICard
        title="Licences"
        value={licensesExpiring}
        subtitle={licensesExpiring > 0 ? "expirent sous 30 jours" : "aucune échéance proche"}
        tone={licensesExpiring > 0 ? "warning" : "muted"}
      />
    </div>
  );
}

/** Compte les licences actives qui expirent dans les 30 prochains jours. */
export function countExpiring(licenses: { expires_at?: string | null; status: string }[], now = Date.now()): number {
  const limit = now + 30 * 24 * 60 * 60 * 1000;
  return licenses.filter((l) => l.status === "active" && l.expires_at && new Date(l.expires_at).getTime() <= limit).length;
}

export type { DashboardKPIsProps };

// Bandeau KPI du tableau de bord : apps en ligne/hors ligne, alertes, quota GitHub, licences à échéance
import * as React from "react";
import { AlertCircle, Cloud, Github, CalendarCheck } from "lucide-react";
import { call, type App, type RateState } from "@/lib/api";
import { Card, CardTitle } from "@/components/ui";
import type { License } from "@/lib/api";

interface KPICardProps {
  icon: React.ReactNode;
  title: string;
  value: number | string;
  subtitle: string;
  tone: "default" | "success" | "warning" | "destructive" | "muted";
}

function KPICard({ icon, title, value, subtitle, tone }: KPICardProps) {
  const toneColors = {
    default: "text-muted-foreground",
    success: "text-success",
    warning: "text-warning",
    destructive: "text-destructive",
    muted: "text-muted-foreground",
  };

  return (
    <Card className="h-full">
      <CardTitle>
        <div className="flex items-center gap-3">
          <span className="rounded-md bg-muted p-2">{icon}</span>
          <div>
            <p className="text-xs font-medium text-muted-foreground">{title}</p>
            <p className={`text-2xl font-bold ${toneColors[tone]}`}>{value}</p>
          </div>
        </div>
      </CardTitle>
      <p className="text-xs text-muted-foreground">{subtitle}</p>
    </Card>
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
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <KPICard
        icon={<Cloud className="h-5 w-5" />}
        title="Applications en ligne"
        value={appsOnline}
        subtitle={`${appsOffline} hors ligne`}
        tone={appsOffline > 0 ? "muted" : "success"}
      />
      <KPICard
        icon={<Github className="h-5 w-5" />}
        title="Quota GitHub"
        value={githubRateRemaining}
        subtitle={`sur ${githubRateLimit}`}
        tone={githubRateRemaining < 500 ? "warning" : "muted"}
      />
      <KPICard
        icon={<AlertCircle className="h-5 w-5" />}
        title="Alertes"
        value={alertsCount}
        subtitle={alertsCount > 0 ? "à traiter" : "aucune"}
        tone={alertsCount > 0 ? "destructive" : "success"}
      />
      <KPICard
        icon={<CalendarCheck className="h-5 w-5" />}
        title="Licences"
        value={licensesExpiring}
        subtitle={licensesExpiring > 0 ? "à échanger" : "au ok"}
        tone={licensesExpiring > 0 ? "warning" : "muted"}
      />
    </div>
  );
}

// Hook pour charger les KPI
export function useDashboardKPIs() {
  const [data, setData] = React.useState<{
    appsOnline: number;
    appsOffline: number;
    githubRateRemaining: number;
    githubRateLimit: number;
    licensesExpiring: number;
  }>({
    appsOnline: 0,
    appsOffline: 0,
    githubRateRemaining: 0,
    githubRateLimit: 5000,
    licensesExpiring: 0,
  });

  const load = React.useCallback(async () => {
    try {
      const [apps, rate, licenses] = await Promise.all([
        call<App[]>("apps_list"),
        call<RateState>("github_rate"),
        call<License[]>("licenses_list"),
      ]);

      // Compter apps en ligne
      let online = 0;
      for (const app of apps) {
        try {
          const status = await call<{ online: boolean | null }>("app_status", { appId: app.id });
          if (status?.online === true) online++;
        } catch {
          // ignorer
        }
      }

      // Compter licences expirées dans les 30 prochains jours
      const now = new Date();
      const thirtyDays = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const expiring = licenses.filter(l =>
        l.expires_at && new Date(l.expires_at) <= thirtyDays && l.status === "active"
      ).length;

      setData({
        appsOnline: online,
        appsOffline: apps.length - online,
        githubRateRemaining: rate.remaining,
        githubRateLimit: rate.limit,
        licensesExpiring: expiring,
      });
    } catch {
      // ignorer les erreurs silencieusement
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  return data;
}
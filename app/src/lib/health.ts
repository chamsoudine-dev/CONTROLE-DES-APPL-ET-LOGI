// Score de santé global (0–100) affiché sur l'accueil. Pondérations explicites et testées.

export interface HealthInput {
  monitored: number; // applis surveillées (non désactivées)
  online: number;
  alerts: number;
  quotaRemaining: number | null;
  quotaLimit: number | null;
  expiringLicenses: number;
  syncConflicts: number;
}

export interface HealthPart {
  label: string;
  points: number;
  max: number;
}

/**
 * Disponibilité 50 pts, alertes 20 pts (−5 par alerte), quota GitHub 10 pts,
 * licences à renouveler 10 pts (−2 par licence), synchronisation 10 pts (−5 par conflit).
 * Sans appli surveillée, la disponibilité est considérée comme pleine.
 */
export function healthScore(i: HealthInput): { score: number; parts: HealthPart[] } {
  const availability = i.monitored > 0 ? (i.online / i.monitored) * 50 : 50;
  const alerts = Math.max(0, 20 - 5 * i.alerts);
  const quota = i.quotaLimit && i.quotaRemaining !== null ? Math.min(1, i.quotaRemaining / i.quotaLimit) * 10 : 10;
  const licenses = Math.max(0, 10 - 2 * i.expiringLicenses);
  const sync = Math.max(0, 10 - 5 * i.syncConflicts);
  const parts: HealthPart[] = [
    { label: "Disponibilité", points: availability, max: 50 },
    { label: "Alertes", points: alerts, max: 20 },
    { label: "Quota GitHub", points: quota, max: 10 },
    { label: "Licences", points: licenses, max: 10 },
    { label: "Synchronisation", points: sync, max: 10 },
  ];
  return { score: Math.round(parts.reduce((a, p) => a + p.points, 0)), parts };
}

export function healthLabel(score: number): string {
  if (score >= 90) return "Excellent";
  if (score >= 75) return "Bon";
  if (score >= 50) return "À surveiller";
  return "Critique";
}

export function greeting(d = new Date()): string {
  const h = d.getHours();
  if (h < 5 || h >= 18) return "Bonsoir";
  return "Bonjour";
}

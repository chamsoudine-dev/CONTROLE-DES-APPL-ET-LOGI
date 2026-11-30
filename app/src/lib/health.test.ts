import { describe, expect, it } from "vitest";
import { greeting, healthLabel, healthScore } from "./health";

const base = { monitored: 4, online: 4, alerts: 0, quotaRemaining: 5000, quotaLimit: 5000, expiringLicenses: 0, syncConflicts: 0 };

describe("score de santé", () => {
  it("tout va bien = 100", () => {
    expect(healthScore(base).score).toBe(100);
    expect(healthLabel(100)).toBe("Excellent");
  });

  it("une appli hors ligne et deux alertes font baisser le score", () => {
    const r = healthScore({ ...base, online: 3, alerts: 2 });
    expect(r.score).toBe(Math.round(37.5 + 10 + 10 + 10 + 10));
    expect(r.parts.find((p) => p.label === "Alertes")?.points).toBe(10);
  });

  it("les pénalités ne deviennent jamais négatives", () => {
    const r = healthScore({ ...base, online: 0, alerts: 10, quotaRemaining: 0, expiringLicenses: 20, syncConflicts: 5 });
    expect(r.score).toBe(0);
    expect(healthLabel(0)).toBe("Critique");
  });

  it("sans appli ni quota connu, le score reste plein", () => {
    expect(healthScore({ ...base, monitored: 0, online: 0, quotaRemaining: null, quotaLimit: null }).score).toBe(100);
  });

  it("salutation selon l'heure", () => {
    expect(greeting(new Date(2026, 0, 1, 9))).toBe("Bonjour");
    expect(greeting(new Date(2026, 0, 1, 20))).toBe("Bonsoir");
  });
});

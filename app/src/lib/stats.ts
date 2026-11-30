// Outils statistiques pour l'analyse des journaux (fonctions pures, testées dans stats.test.ts).
// Méthodes classiques du contrôle statistique des procédés et de la détection d'anomalies :
// moyenne / écart-type, quantiles, z-score robuste (médiane + MAD), carte de contrôle de Shewhart
// (μ ± 3σ), lissage exponentiel EWMA, entropie de Shannon, détection de rafales.

export function sum(xs: number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s;
}

export function mean(xs: number[]): number {
  return xs.length ? sum(xs) / xs.length : 0;
}

/** Écart-type d'échantillon (n − 1). */
export function stdev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  let s = 0;
  for (const x of xs) s += (x - m) ** 2;
  return Math.sqrt(s / (xs.length - 1));
}

/** Quantile par interpolation linéaire (q entre 0 et 1). */
export function quantile(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * Math.min(1, Math.max(0, q));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

export const median = (xs: number[]) => quantile(xs, 0.5);

/** Écart absolu médian, mis à l'échelle pour estimer σ d'une loi normale (× 1,4826). */
export function mad(xs: number[]): number {
  if (!xs.length) return 0;
  const m = median(xs);
  return 1.4826 * median(xs.map((x) => Math.abs(x - m)));
}

/** z-score robuste : insensible aux valeurs extrêmes, contrairement à (x − μ) / σ. */
export function robustZ(xs: number[]): number[] {
  const m = median(xs);
  const s = mad(xs) || stdev(xs) || 1;
  return xs.map((x) => (x - m) / s);
}

/** Lissage exponentiel (EWMA), α entre 0 et 1. */
export function ewma(xs: number[], alpha = 0.3): number[] {
  const out: number[] = [];
  let prev: number | null = null;
  for (const x of xs) {
    prev = prev === null ? x : alpha * x + (1 - alpha) * prev;
    out.push(prev);
  }
  return out;
}

export interface ControlLimits {
  center: number;
  sigma: number;
  ucl: number;
  lcl: number;
}

/** Carte de contrôle de Shewhart : centre μ, limites μ ± k·σ (k = 3 par défaut, plancher à 0). */
export function controlLimits(xs: number[], k = 3): ControlLimits {
  const center = mean(xs);
  const sigma = stdev(xs);
  return { center, sigma, ucl: center + k * sigma, lcl: Math.max(0, center - k * sigma) };
}

/** Entropie de Shannon normalisée (0 = une seule valeur, 1 = répartition uniforme). */
export function normalizedEntropy(counts: number[]): number {
  const total = sum(counts);
  const nz = counts.filter((c) => c > 0);
  if (total === 0 || nz.length < 2) return 0;
  let h = 0;
  for (const c of nz) {
    const p = c / total;
    h -= p * Math.log2(p);
  }
  return h / Math.log2(nz.length);
}

/** Compte les occurrences de chaque clé, triées par fréquence décroissante. */
export function countBy<T>(items: T[], key: (t: T) => string): [string, number][] {
  const m = new Map<string, number>();
  for (const it of items) {
    const k = key(it);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

const DAY = 86_400_000;

/** Début du jour local (minuit) pour un instant donné. */
export function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Série quotidienne sur `days` jours se terminant aujourd'hui (jours vides inclus, à 0). */
export function dailySeries(times: number[], days: number, now = Date.now()): { day: number; count: number }[] {
  const end = startOfDay(now);
  const start = end - (days - 1) * DAY;
  const counts = new Array<number>(days).fill(0);
  for (const t of times) {
    const d = startOfDay(t);
    if (d < start || d > end) continue;
    // Arrondi : un changement d'heure (été/hiver) décale minuit d'une heure.
    const i = Math.round((d - start) / DAY);
    if (i >= 0 && i < days) counts[i]!++;
  }
  return counts.map((count, i) => ({ day: start + i * DAY, count }));
}

/** Matrice jour de la semaine (lundi = 0) × heure (0–23). */
export function weekHourMatrix(times: number[]): number[][] {
  const m = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const t of times) {
    const d = new Date(t);
    m[(d.getDay() + 6) % 7]![d.getHours()]!++;
  }
  return m;
}

export interface Burst {
  start: number;
  end: number;
  count: number;
}

/**
 * Rafales : au moins `minCount` évènements dans une fenêtre glissante de `windowMs`.
 * Les fenêtres qui se chevauchent sont fusionnées. `times` peut être dans n'importe quel ordre.
 */
export function detectBursts(times: number[], windowMs: number, minCount: number): Burst[] {
  const t = [...times].sort((a, b) => a - b);
  const out: Burst[] = [];
  let lo = 0;
  for (let hi = 0; hi < t.length; hi++) {
    while (t[hi]! - t[lo]! > windowMs) lo++;
    if (hi - lo + 1 >= minCount) {
      const last = out[out.length - 1];
      if (last && t[lo]! <= last.end) {
        last.end = t[hi]!;
        last.count = Math.max(last.count, hi - lo + 1);
      } else {
        out.push({ start: t[lo]!, end: t[hi]!, count: hi - lo + 1 });
      }
    }
  }
  return out;
}

/** Intervalles successifs (ms) entre évènements triés. */
export function interArrivals(times: number[]): number[] {
  const t = [...times].sort((a, b) => a - b);
  const out: number[] = [];
  for (let i = 1; i < t.length; i++) out.push(t[i]! - t[i - 1]!);
  return out;
}

/** Variation relative en % entre deux périodes ; null si la période de référence est vide. */
export function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / previous) * 100;
}

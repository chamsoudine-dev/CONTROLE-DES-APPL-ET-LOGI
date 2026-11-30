import { describe, expect, it } from "vitest";
import {
  controlLimits,
  countBy,
  dailySeries,
  detectBursts,
  ewma,
  interArrivals,
  mad,
  mean,
  median,
  normalizedEntropy,
  pctChange,
  quantile,
  robustZ,
  stdev,
  weekHourMatrix,
} from "./stats";

describe("statistiques de base", () => {
  it("moyenne, écart-type, quantiles", () => {
    const xs = [2, 4, 4, 4, 5, 5, 7, 9];
    expect(mean(xs)).toBe(5);
    expect(stdev(xs)).toBeCloseTo(2.138, 3);
    expect(median(xs)).toBe(4.5);
    expect(quantile(xs, 0)).toBe(2);
    expect(quantile(xs, 1)).toBe(9);
    expect(quantile([], 0.5)).toBe(0);
  });

  it("MAD et z-score robuste repèrent la valeur aberrante", () => {
    const xs = [10, 11, 9, 10, 12, 10, 95];
    expect(mad(xs)).toBeGreaterThan(0);
    const z = robustZ(xs);
    expect(z[6]!).toBeGreaterThan(10);
    expect(Math.abs(z[0]!)).toBeLessThan(1);
  });

  it("EWMA et limites de contrôle", () => {
    expect(ewma([10, 20], 0.5)).toEqual([10, 15]);
    const c = controlLimits([5, 5, 5, 5]);
    expect(c).toEqual({ center: 5, sigma: 0, ucl: 5, lcl: 5 });
    expect(controlLimits([0, 0, 10]).lcl).toBe(0);
  });

  it("entropie normalisée", () => {
    expect(normalizedEntropy([10, 0, 0])).toBe(0);
    expect(normalizedEntropy([5, 5, 5, 5])).toBeCloseTo(1, 6);
    expect(normalizedEntropy([9, 1])).toBeLessThan(0.5);
  });

  it("comptage et variation", () => {
    expect(countBy(["b", "a", "b"], (x) => x)).toEqual([["b", 2], ["a", 1]]);
    expect(pctChange(15, 10)).toBe(50);
    expect(pctChange(3, 0)).toBeNull();
    expect(pctChange(0, 0)).toBe(0);
  });
});

describe("séries temporelles", () => {
  const now = new Date(2026, 10, 30, 15, 0).getTime();
  const at = (d: number, h: number) => new Date(2026, 10, d, h, 0).getTime();

  it("série quotidienne avec jours vides", () => {
    const s = dailySeries([at(30, 9), at(30, 10), at(28, 1), at(1, 1)], 3, now);
    expect(s.map((x) => x.count)).toEqual([1, 0, 2]);
  });

  it("matrice jour × heure (lundi en premier)", () => {
    // 30/11/2026 est un lundi.
    const m = weekHourMatrix([at(30, 9), at(29, 23)]);
    expect(m[0]![9]).toBe(1);
    expect(m[6]![23]).toBe(1);
  });

  it("rafales et intervalles", () => {
    const t = [0, 1000, 2000, 3000, 60_000, 200_000, 201_000];
    expect(detectBursts(t, 5000, 3)).toEqual([{ start: 0, end: 3000, count: 4 }]);
    expect(detectBursts(t, 5000, 10)).toEqual([]);
    expect(interArrivals([3, 1, 2])).toEqual([1, 1]);
  });
});

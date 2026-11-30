// Graphiques SVG légers, sans dépendance : une seule teinte (l'accent bleu-gris) pour les grandeurs,
// les couleurs d'état réservées aux anomalies (toujours accompagnées d'un libellé).
// Chaque graphique propose une info-bulle au survol et des libellés accessibles.
import * as React from "react";
import { cn } from "@/lib/utils";

const nf = new Intl.NumberFormat("fr-FR");
export const fmt = (n: number, digits = 0) =>
  new Intl.NumberFormat("fr-FR", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);

/** Courbe compacte (tendance), sans axes. */
export function Sparkline({ values, className, label }: { values: number[]; className?: string; label?: string }) {
  if (values.length < 2) return <div className={cn("h-8", className)} />;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${30 - (v / max) * 26}`).join(" ");
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className={cn("h-8 w-full text-primary", className)} role="img" aria-label={label}>
      <polyline points={`0,32 ${pts} 100,32`} fill="currentColor" opacity={0.12} stroke="none" />
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export interface BarPoint {
  key: string | number;
  label: string;
  value: number;
  /** Mise en évidence (anomalie) avec son explication. */
  flag?: string;
}

/**
 * Histogramme temporel avec, en option, la ligne centrale et la limite haute d'une carte de contrôle.
 * Les barres au-dessus de la limite sont marquées (couleur d'alerte + libellé dans l'info-bulle).
 */
export function TimeBars({
  points,
  limits,
  height = 180,
  unit = "évènement(s)",
}: {
  points: BarPoint[];
  limits?: { center: number; ucl: number };
  height?: number;
  unit?: string;
}) {
  const [hover, setHover] = React.useState<number | null>(null);
  const max = Math.max(1, ...points.map((p) => p.value), limits ? limits.ucl : 0) * 1.1;
  const n = points.length || 1;
  const bw = 100 / n;
  const y = (v: number) => height - (v / max) * (height - 8);
  const ticks = [0, max / 2, max].map((t) => Math.round(t));
  const step = Math.max(1, Math.ceil(n / 7));
  const h = hover !== null ? points[hover] : null;

  return (
    <div className="relative">
      <div className="flex gap-2">
        <div className="flex w-8 shrink-0 flex-col justify-between text-right text-[10px] tabular text-muted-foreground" style={{ height }}>
          {[...ticks].reverse().map((t, i) => (
            <span key={i}>{nf.format(t)}</span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" onMouseLeave={() => setHover(null)}>
          <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="block w-full" style={{ height }} role="img" aria-label={`Histogramme : ${points.length} périodes`}>
            {[0.5, 1].map((f) => (
              <line key={f} x1={0} x2={100} y1={height - f * (height - 8) * (Math.max(...ticks) / max)} y2={height - f * (height - 8) * (Math.max(...ticks) / max)} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            <line x1={0} x2={100} y1={height} y2={height} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            {points.map((p, i) => {
              const top = y(p.value);
              const gap = Math.min(bw * 0.25, 0.6);
              return (
                <rect
                  key={p.key}
                  x={i * bw + gap / 2}
                  y={top}
                  width={Math.max(0.2, bw - gap)}
                  height={Math.max(0, height - top)}
                  rx={0.6}
                  className={cn(p.flag ? "fill-warning" : "fill-primary", hover !== null && hover !== i && "opacity-50")}
                />
              );
            })}
            {limits && limits.ucl > 0 && (
              <>
                <line x1={0} x2={100} y1={y(limits.center)} y2={y(limits.center)} className="stroke-muted-foreground" strokeWidth={1} strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
                <line x1={0} x2={100} y1={y(limits.ucl)} y2={y(limits.ucl)} className="stroke-warning" strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
              </>
            )}
          </svg>
          {/* Zones de survol plus larges que les barres */}
          <div className="absolute inset-0 flex">
            {points.map((p, i) => (
              <div key={p.key} className="h-full flex-1" onMouseEnter={() => setHover(i)} />
            ))}
          </div>
          {h && hover !== null && (
            <div
              className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-md border bg-card px-2.5 py-1.5 text-xs shadow-md"
              style={{ left: `${Math.min(88, Math.max(12, (hover + 0.5) * bw))}%` }}
            >
              <div className="font-medium">{h.label}</div>
              <div className="tabular text-muted-foreground">
                {nf.format(h.value)} {unit}
              </div>
              {h.flag && <div className="mt-0.5 font-medium text-warning">⚠ {h.flag}</div>}
            </div>
          )}
          <div className="relative mt-1.5 h-3.5 text-[10px] text-muted-foreground">
            {points.map((p, i) =>
              i % step === 0 ? (
                <span key={p.key} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(i + 0.5) * bw}%` }}>
                  {p.label}
                </span>
              ) : null,
            )}
          </div>
        </div>
      </div>
      {limits && limits.ucl > 0 && (
        <div className="mt-2 flex flex-wrap gap-4 pl-10 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-primary" /> volume
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t border-dashed border-muted-foreground" /> moyenne μ = {fmt(limits.center, 1)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t-2 border-dashed border-warning" /> limite μ + 3σ = {fmt(limits.ucl, 1)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-warning" /> hors contrôle
          </span>
        </div>
      )}
    </div>
  );
}

/** Carte de chaleur (lignes × colonnes) en une seule teinte, de clair (peu) à foncé (beaucoup). */
export function Heatmap({
  matrix,
  rowLabels,
  colLabels,
  cellLabel,
}: {
  matrix: number[][];
  rowLabels: string[];
  colLabels: string[];
  cellLabel: (r: number, c: number, v: number) => string;
}) {
  const [hover, setHover] = React.useState<{ r: number; c: number } | null>(null);
  const max = Math.max(1, ...matrix.flat());
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <div className="grid gap-[2px]" style={{ gridTemplateColumns: `2.25rem repeat(${colLabels.length}, minmax(0, 1fr))` }}>
        {matrix.map((row, r) => (
          <React.Fragment key={r}>
            <div className="pr-1 text-right text-[10px] leading-[14px] text-muted-foreground">{rowLabels[r]}</div>
            {row.map((v, c) => (
              <div
                key={c}
                onMouseEnter={() => setHover({ r, c })}
                aria-label={cellLabel(r, c, v)}
                className={cn("h-[14px] rounded-[3px]", v === 0 ? "bg-muted" : "bg-primary", hover?.r === r && hover?.c === c && "ring-2 ring-foreground/60")}
                style={v === 0 ? undefined : { opacity: 0.18 + 0.82 * (v / max) }}
              />
            ))}
          </React.Fragment>
        ))}
        <div />
        {colLabels.map((l, i) => (
          <div key={i} className="pt-1 text-center text-[10px] text-muted-foreground">
            {i % 3 === 0 ? l : ""}
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{hover ? cellLabel(hover.r, hover.c, matrix[hover.r]?.[hover.c] ?? 0) : "Survolez une case pour le détail."}</span>
        <span className="inline-flex items-center gap-1.5">
          moins
          {[0.18, 0.45, 0.72, 1].map((o) => (
            <span key={o} className="inline-block h-2.5 w-2.5 rounded-[2px] bg-primary" style={{ opacity: o }} />
          ))}
          plus
        </span>
      </div>
    </div>
  );
}

/** Liste de barres horizontales (classement). */
export function RankBars({
  items,
  format = (v) => nf.format(v),
  onSelect,
  selected,
}: {
  items: { key: string; label: React.ReactNode; value: number; tone?: "primary" | "warning" | "destructive" | "success" }[];
  format?: (v: number) => string;
  onSelect?: (key: string) => void;
  selected?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const tone = { primary: "bg-primary", warning: "bg-warning", destructive: "bg-destructive", success: "bg-success" };
  return (
    <ul className="space-y-2">
      {items.map((it) => (
        <li key={it.key}>
          <button
            type="button"
            disabled={!onSelect}
            onClick={() => onSelect?.(it.key)}
            className={cn(
              "group w-full rounded-md px-1.5 py-1 text-left",
              onSelect && "hover:bg-muted/60",
              selected === it.key && "bg-muted",
            )}
          >
            <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate">{it.label}</span>
              <span className="tabular shrink-0 text-muted-foreground">{format(it.value)}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className={cn("h-full rounded-full", tone[it.tone ?? "primary"])} style={{ width: `${(it.value / max) * 100}%` }} />
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Anneau de score (0–100). */
export function ScoreRing({ score, size = 96, label }: { score: number; size?: number; label: string }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const s = Math.max(0, Math.min(100, score));
  const tone = s >= 80 ? "stroke-success" : s >= 50 ? "stroke-warning" : "stroke-destructive";
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={`${label} : ${Math.round(s)} sur 100`}>
      <circle cx={50} cy={50} r={r} fill="none" className="stroke-muted" strokeWidth={8} />
      <circle
        cx={50}
        cy={50}
        r={r}
        fill="none"
        className={tone}
        strokeWidth={8}
        strokeLinecap="round"
        strokeDasharray={`${(s / 100) * c} ${c}`}
        transform="rotate(-90 50 50)"
      />
      <text x={50} y={50} textAnchor="middle" dominantBaseline="central" className="fill-foreground text-[26px] font-semibold tabular">
        {Math.round(s)}
      </text>
    </svg>
  );
}

/** Barre segmentée (répartition d'un total), avec légende. */
export function SegmentBar({ segments }: { segments: { label: string; value: number; className: string }[] }) {
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  return (
    <div>
      <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-muted">
        {segments
          .filter((s) => s.value > 0)
          .map((s) => (
            <div key={s.label} className={cn("h-full first:rounded-l-full last:rounded-r-full", s.className)} style={{ width: `${(s.value / total) * 100}%` }} title={`${s.label} : ${nf.format(s.value)}`} />
          ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {segments.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5">
            <span className={cn("inline-block h-2 w-2 rounded-full", s.className)} />
            {s.label} <span className="tabular text-foreground">{nf.format(s.value)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

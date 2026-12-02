// Small, dependency-free charts. Every value shown is also printed as text next to its mark, so
// the charts double as their own table view and never rely on colour alone.
import type { MetricCI, ReliabilityPoint } from "../lib/data";
import { fmt } from "../lib/format";
import { useI18n } from "../lib/i18n";

export const SERIES = { a: "#6544e0", b: "#d55e00" } as const; // purple vs orange: distinct under CVD, AA on white

export interface DotRow {
  label: string;
  m: MetricCI;
}

/** One dot + 95% interval per row on a shared axis, with an optional reference line. */
export function DotIntervalRows({
  rows, domain, reference, digits = 2, title,
}: { rows: DotRow[]; domain: [number, number]; reference?: number; digits?: number; title: string }) {
  const { lang } = useI18n();
  const [lo, hi] = domain;
  const pos = (v: number) => `${(((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * 100).toFixed(2)}%`;
  return (
    <figure className="card reveal p-4">
      <figcaption className="mb-3 text-sm font-medium">{title}</figcaption>
      <ul className="space-y-1.5">
        {rows.map(({ label, m }, i) => {
          const v = m.value;
          const [a, b] = m.ci95;
          const text = v === null ? "—" : a === null || b === null ? fmt(v, digits, lang) : `${fmt(v, digits, lang)} [${fmt(a, digits, lang)}, ${fmt(b, digits, lang)}]`;
          return (
            <li key={label} className="grid grid-cols-[minmax(6rem,11rem)_1fr_10rem] items-center gap-2 text-xs">
              <span className="leading-tight" title={label}>{label}</span>
              <span className="relative h-4" title={`${label}: ${text}`}>
                {reference !== undefined && (
                  <span className="absolute inset-y-0 border-l border-dashed border-muted/70" style={{ left: pos(reference) }} aria-hidden />
                )}
                {v !== null && a !== null && b !== null && (
                  <span className="anim-bar absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-accent/30" style={{ left: pos(a), width: `calc(${pos(b)} - ${pos(a)})`, ["--origin" as string]: "center", ["--d" as string]: `${200 + i * 70}ms` }} aria-hidden />
                )}
                {v !== null && (
                  <span className="anim-dot absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-panel" style={{ ["--from" as string]: pos(reference ?? (lo + hi) / 2), ["--to" as string]: pos(v), ["--d" as string]: `${200 + i * 70}ms` }} aria-hidden />
                )}
              </span>
              <span className="num whitespace-nowrap text-right text-muted">{text}</span>
            </li>
          );
        })}
      </ul>
      <div className="mt-1 grid grid-cols-[minmax(6rem,11rem)_1fr_10rem] gap-2 text-[10px] text-muted" aria-hidden>
        <span />
        <span className="num flex justify-between">
          <span>{fmt(lo, 1, lang)}</span>
          {reference !== undefined && <span>{fmt(reference, 1, lang)}</span>}
          <span>{fmt(hi, 1, lang)}</span>
        </span>
        <span />
      </div>
    </figure>
  );
}

/** Reliability diagram: observed rate vs predicted probability, two series, Wilson intervals. */
export function ReliabilityChart({
  calibrated, uncalibrated, labels,
}: { calibrated: ReliabilityPoint[]; uncalibrated: ReliabilityPoint[]; labels: { a: string; b: string; x: string; y: string } }) {
  const { lang } = useI18n();
  const W = 360, H = 300, m = { l: 44, r: 12, t: 12, b: 40 };
  const x = (v: number) => m.l + v * (W - m.l - m.r);
  const y = (v: number) => H - m.b - v * (H - m.t - m.b);
  const series: [ReliabilityPoint[], string, string][] = [[uncalibrated, SERIES.b, labels.b], [calibrated, SERIES.a, labels.a]];
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <figure className="card reveal p-4">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-md" role="img" aria-label={`${labels.y} vs ${labels.x}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(0)} x2={x(1)} y1={y(t)} y2={y(t)} className="stroke-line" strokeWidth={1} />
            <text x={m.l - 6} y={y(t) + 3} fontSize={10} textAnchor="end" className="fill-muted">{fmt(t, 2, lang)}</text>
            <text x={x(t)} y={H - m.b + 14} fontSize={10} textAnchor="middle" className="fill-muted">{fmt(t, 2, lang)}</text>
          </g>
        ))}
        <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} className="stroke-muted" strokeDasharray="4 4" strokeWidth={1} />
        {series.map(([pts, color, name], si) => (
          <g key={name}>
            <polyline className="anim-line" pathLength={1} style={{ ["--d" as string]: `${300 + si * 400}ms` }} fill="none" stroke={color} strokeWidth={2} points={pts.map((p) => `${x(p.mean_predicted)},${y(p.observed)}`).join(" ")} />
            {pts.map((p, pi) => (
              <g key={p.bin_lo} className="anim-pop" style={{ ["--d" as string]: `${500 + si * 400 + pi * 60}ms` }}>
                <line x1={x(p.mean_predicted)} x2={x(p.mean_predicted)} y1={y(p.observed_ci95[0])} y2={y(p.observed_ci95[1])} stroke={color} strokeWidth={1.5} opacity={0.6} />
                <circle cx={x(p.mean_predicted)} cy={y(p.observed)} r={Math.min(7, 2.5 + Math.sqrt(p.n) / 3)} fill={color} className="stroke-panel" strokeWidth={2}>
                  <title>{`${name}: ${labels.x} ${fmt(p.mean_predicted, 2, lang)}, ${labels.y} ${fmt(p.observed, 2, lang)} [${fmt(p.observed_ci95[0], 2, lang)}–${fmt(p.observed_ci95[1], 2, lang)}], n = ${p.n}`}</title>
                </circle>
              </g>
            ))}
          </g>
        ))}
        <text x={(x(0) + x(1)) / 2} y={H - 6} fontSize={11} textAnchor="middle" className="fill-ink">{labels.x}</text>
        <text x={12} y={(y(0) + y(1)) / 2} fontSize={11} textAnchor="middle" className="fill-ink" transform={`rotate(-90 12 ${(y(0) + y(1)) / 2})`}>{labels.y}</text>
      </svg>
      <figcaption className="mt-1 flex gap-4 text-xs">
        <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: SERIES.a }} aria-hidden />{labels.a}</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: SERIES.b }} aria-hidden />{labels.b}</span>
      </figcaption>
    </figure>
  );
}

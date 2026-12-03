import { fmt } from "../lib/format";
import type { Lang } from "../lib/data";

export interface CurvePoint {
  frac: number;
  macro_pr_auc: { mean: number; ci95: [number, number]; seed_sd: number };
}
export interface LearningCurveData {
  label: string;
  scheme: string;
  classifier: string;
  n_seeds: number;
  n_boot: number;
  fractions: number[];
  chance: number;
  series: Record<string, CurvePoint[]>;
  tests: Record<string, { mean: number; ci95: [number, number] }>;
  h1_supported: boolean;
  h2_supported: boolean;
}

/** Condition → colour and dash. Blue and orange are distinct under CVD; grey and red are dashed/dotted too. */
export const CURVE_STYLE: Record<string, { color: string; dash?: string }> = {
  B0: { color: "currentColor" },
  B1: { color: "#6b7079", dash: "2 3" },
  PA: { color: "#c2600e" },
  PB: { color: "#1b5fa6" },
  Cxy: { color: "#b3261e", dash: "6 4" },
};

export function LearningCurveChart({
  data,
  conditions,
  names,
  lang,
  ariaLabel,
  xLabel,
  yLabel,
  chanceLabel,
}: {
  data: LearningCurveData;
  conditions: string[];
  names: Record<string, string>;
  lang: Lang;
  ariaLabel: string;
  xLabel: string;
  yLabel: string;
  chanceLabel: string;
}) {
  const W = 640, H = 320, m = { l: 52, r: 16, t: 14, b: 44 };
  const fr = data.fractions;
  const lo = Math.log(Math.min(...fr)), hi = Math.log(Math.max(...fr));
  const x = (f: number) => m.l + ((Math.log(f) - lo) / (hi - lo)) * (W - m.l - m.r);
  const items = conditions.flatMap((c) => {
    const s = data.series[c], st = CURVE_STYLE[c];
    return s && st ? [{ c, s, st }] : [];
  });
  const y0 = 0.25, y1 = 0.7;
  const y = (v: number) => m.t + (1 - (v - y0) / (y1 - y0)) * (H - m.t - m.b);
  const ticks = [0.3, 0.4, 0.5, 0.6, 0.7];
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} className="h-auto w-full text-ink">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={0.1} />
            <text x={m.l - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="currentColor" fillOpacity={0.7} className="num">
              {fmt(v, 1, lang)}
            </text>
          </g>
        ))}
        {fr.map((f) => (
          <text key={f} x={x(f)} y={H - m.b + 18} textAnchor="middle" fontSize={11} fill="currentColor" fillOpacity={0.7} className="num">
            {Math.round(f * 100)}%
          </text>
        ))}
        <text x={(m.l + W - m.r) / 2} y={H - 6} textAnchor="middle" fontSize={11} fill="currentColor" fillOpacity={0.8}>
          {xLabel}
        </text>
        <text transform={`translate(13 ${(m.t + H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11} fill="currentColor" fillOpacity={0.8}>
          {yLabel}
        </text>
        <line x1={m.l} x2={W - m.r} y1={y(data.chance)} y2={y(data.chance)} stroke="currentColor" strokeOpacity={0.55} strokeDasharray="1 3" />
        <text x={W - m.r} y={y(data.chance) + 14} textAnchor="end" fontSize={10} fill="currentColor" fillOpacity={0.7}>
          {chanceLabel} {fmt(data.chance, 2, lang)}
        </text>
        {items.map(({ c, s, st }) => {
          const band = [
            ...s.map((p) => `${x(p.frac)},${y(p.macro_pr_auc.ci95[1])}`),
            ...[...s].reverse().map((p) => `${x(p.frac)},${y(p.macro_pr_auc.ci95[0])}`),
          ].join(" ");
          return (
            <g key={c} color={st.color === "currentColor" ? undefined : st.color}>
              <polygon points={band} fill="currentColor" fillOpacity={c === "B0" ? 0.07 : 0.05} />
            </g>
          );
        })}
        {items.map(({ c, s, st }) => {
          return (
            <g key={c} color={st.color === "currentColor" ? undefined : st.color}>
              <polyline
                points={s.map((p) => `${x(p.frac)},${y(p.macro_pr_auc.mean)}`).join(" ")}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeDasharray={st.dash}
              />
              {s.map((p) => (
                <circle key={p.frac} cx={x(p.frac)} cy={y(p.macro_pr_auc.mean)} r={3.2} fill="currentColor" />
              ))}
            </g>
          );
        })}
      </svg>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink/90">
        {items.map(({ c, st }) => (
          <li key={c} className="flex items-center gap-2">
            <svg width="22" height="8" aria-hidden="true" color={st.color === "currentColor" ? undefined : st.color}>
              <line x1="0" x2="22" y1="4" y2="4" stroke="currentColor" strokeWidth="2" strokeDasharray={st.dash} />
            </svg>
            {names[c]}
          </li>
        ))}
      </ul>
    </div>
  );
}

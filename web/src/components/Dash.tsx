// Dashboard building blocks in the style of the reference: KPI cards, segmented controls,
// dot-matrix bars, a segmented donut, soft bubbles and mini bar strips. They only draw values
// they are given; every value on the site comes from the pipeline's outputs.
import { useMemo, useState, type ReactNode } from "react";
import { BLUES } from "../lib/colors";
import { Icon, type IconName } from "./Icon";

const d = (ms: number) => ({ ["--d" as string]: `${ms}ms` });

export function Card({
  title, action, children, className = "", delay = 0, bodyClass = "",
}: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; delay?: number; bodyClass?: string }) {
  return (
    <section className={`card reveal flex flex-col ${className}`} style={d(delay)}>
      {(title || action) && (
        <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
          {title && <h2 className="text-[14.5px] font-medium text-ink">{title}</h2>}
          {action}
        </header>
      )}
      <div className={`flex-1 p-4 ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function Kpi({
  icon, label, value, sub, trend, delay = 0,
}: {
  icon: IconName;
  label: string;
  value: string;
  sub?: string;
  trend?: { text: string; good: boolean | null };
  delay?: number;
}) {
  return (
    <div className="card reveal p-4" style={d(delay)}>
      <div className="flex items-center gap-1.5 text-[12px] text-muted">
        <Icon name={icon} className="h-3.5 w-3.5" />
        {label}
      </div>
      <div className="num mt-3 text-[26px] font-normal leading-none tracking-tight text-ink">{value}</div>
      {sub && <div className="mt-1.5 text-[12px] text-muted">{sub}</div>}
      {trend && (
        <div className="mt-2.5 flex items-center gap-1 text-[12px] text-muted">
          <span
            className={trend.good === null ? "text-muted" : trend.good ? "text-success" : "text-danger"}
            aria-hidden
          >
            {trend.good === null ? "•" : trend.good ? "↗" : "↘"}
          </span>
          {trend.text}
        </div>
      )}
    </div>
  );
}

export function Segmented<T extends string>({
  options, value, onChange, label,
}: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg max-w-full overflow-x-auto" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === value} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Mix two hex colours. */
function mix(a: string, b: string, t: number): string {
  const p = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return "#" + [0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16).padStart(2, "0")).join("");
}

export interface DotColumn {
  label: string;
  value: number;
  tip: string;
}

/**
 * Columns of small rounded squares, filled in proportion to each value. The highlighted column
 * (hover/focus, or the largest by default) is drawn in the blue scale with a black tooltip.
 */
export function DotMatrix({
  columns, rows = 14, axis, highlight, label, dotCols = 4,
}: { columns: DotColumn[]; rows?: number; axis: string[]; highlight?: number; label: string; dotCols?: number }) {
  const max = Math.max(1, ...columns.map((c) => c.value));
  const defaultHi = highlight ?? columns.findIndex((c) => c.value === max);
  const [hover, setHover] = useState<number | null>(null);
  const hi = hover ?? defaultHi;
  return (
    <figure className="relative pt-12" aria-label={label}>
      <div className="flex gap-3">
        <div className="num flex flex-col justify-between pb-6 text-right text-[11px] text-muted" aria-hidden>
          {axis.map((a) => (
            <span key={a}>{a}</span>
          ))}
        </div>
        <ul className="grid flex-1 gap-2" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
          {columns.map((c, ci) => {
            const filled = c.value > 0 ? Math.max(1, Math.round((c.value / max) * rows)) : 0;
            const on = ci === hi;
            return (
              <li key={c.label} className="relative flex flex-col items-center">
                <button
                  type="button"
                  className="grid w-full max-w-[3.25rem] gap-[3px] rounded-md outline-offset-4"
                  style={{ gridTemplateColumns: `repeat(${dotCols}, minmax(0,1fr))` }}
                  onMouseEnter={() => setHover(ci)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(ci)}
                  onBlur={() => setHover(null)}
                  aria-label={`${c.label}: ${c.tip}`}
                >
                  {Array.from({ length: rows * dotCols }, (_, k) => {
                    const r = rows - 1 - Math.floor(k / dotCols); // 0 = bottom row
                    const isFilled = r < filled;
                    const shade = on
                      ? mix(BLUES[8]!, BLUES[3]!, filled > 1 ? r / (filled - 1) : 0)
                      : "#d9dce1";
                    return (
                      <span
                        key={k}
                        className="anim-pop aspect-square rounded-[2px]"
                        style={{ background: isFilled ? shade : "#f1f2f4", ...d(ci * 50 + r * 18) }}
                      />
                    );
                  })}
                </button>
                {on && (
                  <span className="tip pointer-events-none absolute -top-2 left-1/2 z-10 -translate-x-1/2 -translate-y-full">
                    <span className="block text-[10.5px] text-white/70">{c.label}</span>
                    <span className="num text-[13px] font-semibold">{c.tip}</span>
                  </span>
                )}
                <span className="mt-2 truncate text-[11.5px] text-muted">{c.label}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </figure>
  );
}

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
  /** Optional second colour: the segment is drawn as a gradient (like the reference's peach-to-navy slice). */
  color2?: string;
}

/** Thick donut with white gaps between segments; total in the middle; legend with shares. */
export function Donut({
  segments, total, totalLabel, label, format,
}: { segments: DonutSegment[]; total: string; totalLabel: string; label: string; format: (share: number) => string }) {
  const sum = segments.reduce((s, x) => s + x.value, 0) || 1;
  const [hover, setHover] = useState<number | null>(null);
  const R = 70, W = 30, C = 2 * Math.PI * R, GAP = 3;
  let acc = 0;
  const arcs = segments.map((s, i) => {
    const len = (s.value / sum) * C;
    const a = { i, s, len: Math.max(0, len - GAP), off: acc };
    acc += len;
    return a;
  });
  const hi = hover !== null ? arcs[hover] : null;
  const hiMid = hi ? ((hi.off + hi.len / 2) / C) * 2 * Math.PI - Math.PI / 2 : 0;
  return (
    <figure className="flex flex-wrap items-center gap-6" aria-label={label}>
      <div className="relative">
        <svg viewBox="0 0 200 200" className="h-48 w-48" role="img" aria-label={label}>
          <defs>
            {segments.map((s, i) =>
              s.color2 ? (
                <linearGradient key={i} id={`dg-${i}`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor={s.color2} />
                  <stop offset="1" stopColor={s.color} />
                </linearGradient>
              ) : null,
            )}
          </defs>
          <g transform="rotate(-90 100 100)">
            {arcs.map(({ i, s, len, off }) => (
              <circle
                key={i}
                cx={100}
                cy={100}
                r={R}
                fill="none"
                stroke={s.color2 ? `url(#dg-${i})` : s.color}
                strokeWidth={hover === i ? W + 6 : W}
                strokeDasharray={`${len} ${C - len}`}
                strokeDashoffset={-off}
                className="anim-donut cursor-pointer transition-[stroke-width]"
                style={{ ...d(200 + i * 120), ["--len" as string]: `${len}` }}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <title>{`${s.label}: ${s.value} (${format(s.value / sum)})`}</title>
              </circle>
            ))}
          </g>
          <text x={100} y={98} textAnchor="middle" className="num fill-ink" fontSize={22} fontWeight={600}>
            {total}
          </text>
          <text x={100} y={117} textAnchor="middle" className="fill-muted" fontSize={11}>
            {totalLabel}
          </text>
        </svg>
        {hi && (
          <span
            className="tip pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full"
            style={{ left: `${50 + Math.cos(hiMid) * 42}%`, top: `${50 + Math.sin(hiMid) * 42}%` }}
          >
            <span className="block text-[10.5px] text-white/70">{hi.s.label}</span>
            <span className="num text-[13px] font-semibold">{hi.s.value}</span>
          </span>
        )}
      </div>
      <ul className="min-w-[12rem] flex-1 space-y-2.5 text-[13px]">
        {segments.map((s, i) => (
          <li
            key={s.label}
            className={`flex items-center gap-2.5 rounded-md px-1 ${hover === i ? "bg-panel-2" : ""}`}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <span
              className="h-2.5 w-2.5 rounded-[3px]"
              style={{ background: s.color2 ? `linear-gradient(135deg, ${s.color2}, ${s.color})` : s.color }}
              aria-hidden
            />
            <span className="flex-1 text-ink">{s.label}</span>
            <span className="num text-muted">{format(s.value / sum)}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

export interface Bubble {
  id: string;
  title: string;
  value: string;
  sub: string;
  size: number;
  tone: "peach" | "blue";
  onClick?: () => void;
  ariaLabel: string;
}

/** Greedy circle packing on a strip: biggest first, each placed at the first free spot from the left. */
function pack(sizes: number[], W: number, H: number, rMax: number): { x: number; y: number; r: number }[] {
  const maxS = Math.max(...sizes, 1e-9);
  const out: { x: number; y: number; r: number }[] = [];
  const order = sizes.map((s, i) => [s, i] as const).sort((a, b) => b[0] - a[0]);
  const res: { x: number; y: number; r: number }[] = new Array(sizes.length);
  for (const [s, i] of order) {
    let r = Math.max(rMax * 0.42, rMax * Math.sqrt(s / maxS));
    let placed: { x: number; y: number; r: number } | null = null;
    while (!placed && r > 8) {
      for (let x = r; x <= W - r && !placed; x += 3) {
        // Try heights nearest the middle first.
        const ys: number[] = [];
        for (let y = r; y <= H - r; y += 3) ys.push(y);
        ys.sort((a, b) => Math.abs(a - H / 2) - Math.abs(b - H / 2));
        for (const y of ys)
          if (out.every((o) => Math.hypot(o.x - x, o.y - y) >= o.r + r + 5)) {
            placed = { x, y, r };
            break;
          }
      }
      if (!placed) r *= 0.9;
    }
    placed ??= { x: W / 2, y: H / 2, r };
    out.push(placed);
    res[i] = placed;
  }
  return res;
}

export function Bubbles({ items, label }: { items: Bubble[]; label: string }) {
  const W = 600, H = 250;
  const pos = useMemo(() => pack(items.map((b) => b.size), W, H, 84), [items]);
  return (
    <figure aria-label={label} className="relative w-full" style={{ aspectRatio: `${W} / ${H}` }}>
      {items.map((b, i) => {
        const p = pos[i]!;
        const peach = b.tone === "peach";
        return (
          <button
            key={b.id}
            type="button"
            onClick={b.onClick}
            className="anim-pop absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full text-center transition-transform hover:scale-[1.03]"
            style={{
              left: `${(p.x / W) * 100}%`,
              top: `${(p.y / H) * 100}%`,
              width: `${((2 * p.r) / W) * 100}%`,
              aspectRatio: "1",
              background: peach
                ? "radial-gradient(circle at 50% 50%, #ffffff 0%, #fffaf4 45%, #fde6cc 78%, #f9d3a8 100%)"
                : "radial-gradient(circle at 50% 50%, #ffffff 0%, #f6fbfe 45%, #dcecf8 78%, #bcdcf1 100%)",
              boxShadow: peach ? "0 0 0 6px rgba(246,196,142,0.18)" : "0 0 0 6px rgba(140,195,230,0.18)",
              ...d(150 + i * 110),
            }}
          >
            <span className="text-[10.5px] leading-tight text-ink/70">{b.title}</span>
            <span className="num text-[15px] font-semibold leading-tight text-ink md:text-[17px]">{b.value}</span>
            <span className="num text-[10px] leading-tight text-muted">{b.sub}</span>
            <span className="sr-only">{b.ariaLabel}</span>
          </button>
        );
      })}
    </figure>
  );
}

/** The reference's "Budget" strip: a row of thin bars, the filled share in a navy-to-peach gradient. */
export function MiniBars({ share, bars = 22 }: { share: number; bars?: number }) {
  const n = Math.round(Math.max(0, Math.min(1, share)) * bars);
  return (
    <div className="flex h-8 min-w-0 flex-1 items-end justify-end gap-[3px] overflow-hidden" aria-hidden>
      {Array.from({ length: bars }, (_, i) => (
        <span
          key={i}
          className="anim-grow-y h-full w-[5px] shrink-0 rounded-[2px]"
          style={{
            background: i < n ? "linear-gradient(0deg, #0a2b66 0%, #1b5fa6 45%, #8cc3e6 80%, #f39a3d 92%, #f6c48e 100%)" : "#eef0f2",
            ["--origin" as string]: "bottom",
            ...d(100 + i * 25),
          }}
        />
      ))}
    </div>
  );
}

export function MiniStat({ icon, label, value, share, delay = 0 }: { icon: IconName; label: string; value: string; share: number; delay?: number }) {
  return (
    <div className="card reveal flex items-center gap-3 p-4" style={d(delay)}>
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-panel-2 text-muted" aria-hidden>
        <Icon name={icon} className="h-3.5 w-3.5" />
      </span>
      <div className="w-[8.5rem] shrink-0">
        <div className="text-[13.5px] font-medium text-ink">{label}</div>
        <div className="num text-[12px] leading-snug text-muted">{value}</div>
      </div>
      <MiniBars share={share} />
    </div>
  );
}

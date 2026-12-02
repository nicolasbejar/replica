import { useEffect, useMemo, useState } from "react";
import { PLASMA, colorAt } from "../lib/colors";
import type { CellCollection, Index } from "../lib/data";
import { checkCells, fetchJson } from "../lib/data";
import { fmt } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { prefersReducedMotion } from "../lib/mapStyle";

const W = 440;
const H = 330;
const PAD = 16;
const CYCLE_MS = 8000;
const SCALE = { palette: PLASMA, domain: [0, 1] as [number, number] };

interface Shape {
  h3: string;
  d: string;
  fill: string;
  opacity: number;
  delay: number;
  score: number | null;
}

/**
 * Projects a city's real H3 cells into an SVG (local equirectangular, north up) and orders their
 * entrance by distance from the cell with the highest out-of-city damage score, so the city
 * "lights up" outwards from its hotspot. Colours use the same scale as the Damage Map.
 */
export function layoutCells(cells: CellCollection): { shapes: Shape[]; hot: [number, number] | null; hotScore: number | null } {
  const feats = cells.features;
  if (!feats.length) return { shapes: [], hot: null, hotScore: null };
  const lat0 = feats[0]!.geometry.coordinates[0]![0]![1]!;
  const k = Math.cos((lat0 * Math.PI) / 180);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const f of feats)
    for (const [x, y] of f.geometry.coordinates[0]!) {
      x0 = Math.min(x0, x! * k); x1 = Math.max(x1, x! * k);
      y0 = Math.min(y0, y!); y1 = Math.max(y1, y!);
    }
  const s = Math.min((W - 2 * PAD) / (x1 - x0), (H - 2 * PAD) / (y1 - y0));
  const ox = (W - (x1 - x0) * s) / 2;
  const oy = (H - (y1 - y0) * s) / 2;
  const P = (x: number, y: number): [number, number] => [ox + (x * k - x0) * s, oy + (y1 - y) * s];
  const centroids = feats.map((f) => {
    const r = f.geometry.coordinates[0]!.slice(0, -1);
    let sx = 0, sy = 0;
    for (const [x, y] of r) {
      sx += x!;
      sy += y!;
    }
    return P(sx / r.length, sy / r.length);
  });
  let hi = -1;
  feats.forEach((f, i) => {
    const v = f.properties.p_loco_lgbm;
    if (v !== null && (hi < 0 || v > feats[hi]!.properties.p_loco_lgbm!)) hi = i;
  });
  const hot = hi >= 0 ? centroids[hi]! : null;
  const dist = centroids.map(([x, y]) => (hot ? Math.hypot(x - hot[0], y - hot[1]) : 0));
  const maxD = Math.max(1, ...dist);
  const shapes = feats.map((f, i) => {
    const v = f.properties.p_loco_lgbm;
    const d = "M" + f.geometry.coordinates[0]!.map(([x, y]) => P(x!, y!).map((n) => n.toFixed(1)).join(",")).join("L") + "Z";
    return {
      h3: f.properties.h3,
      d,
      fill: colorAt(SCALE, v),
      // Low scores recede into the card (lavender), high scores glow at full strength.
      opacity: v === null ? 0.25 : 0.28 + 0.72 * v,
      delay: Math.round((dist[i]! / maxD) * 1100),
      score: v,
    };
  });
  return { shapes, hot, hotScore: hi >= 0 ? feats[hi]!.properties.p_loco_lgbm : null };
}

export function HexHero({ index }: { index: Index }) {
  const { t, lang } = useI18n();
  const order = useMemo(() => {
    // Start with the city that has the most graded damage, then the rest.
    return [...index.cities].sort((a, b) => b.n_graded_buildings - a.n_graded_buildings).map((c) => c.id);
  }, [index]);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [cache, setCache] = useState<Record<string, CellCollection>>({});
  const id = order[i % order.length]!;
  const city = index.cities.find((c) => c.id === id)!;
  const cells = cache[id];

  useEffect(() => {
    if (cache[id]) return;
    let live = true;
    fetchJson(`${id}/cells.geojson`, checkCells).then((c) => live && setCache((m) => ({ ...m, [id]: c }))).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id, cache]);

  useEffect(() => {
    if (paused || prefersReducedMotion() || !cells) return;
    const h = window.setTimeout(() => setI((n) => n + 1), CYCLE_MS);
    return () => window.clearTimeout(h);
  }, [i, paused, cells]);

  const layout = useMemo(() => (cells ? layoutCells(cells) : null), [cells]);

  return (
    <figure
      className="card tilt-in relative overflow-hidden p-4 md:p-5"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(28rem_20rem_at_70%_20%,rgba(139,108,246,0.18),transparent_70%)]" aria-hidden />
      <div className="relative flex items-center justify-between gap-2">
        <span className="rounded-full bg-panel-2 px-2.5 py-1 text-xs font-semibold text-accent">
          {city.name} · {t("hero.cells", { n: city.n_cells })}
        </span>
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <span className="glow-pulse inline-block h-2 w-2 rounded-full bg-accent-2" aria-hidden />
          {t("hero.live")}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="relative mx-auto mt-2 block w-full"
        role="img"
        aria-label={t("hero.aria", { city: city.name, n: city.n_cells })}
      >
        <defs>
          <filter id="hex-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
        </defs>
        {layout && (
          <g key={id}>
            {layout.shapes.map((c) => (
              <path
                key={c.h3}
                d={c.d}
                className="hex"
                fill={c.fill}
                fillOpacity={c.opacity}
                stroke="#ffffff"
                strokeWidth={1.4}
                style={{ ["--d" as string]: `${c.delay}ms` }}
              >
                <title>{`${c.h3}: ${t("hero.score")} ${c.score === null ? "—" : fmt(c.score, 2, lang)}`}</title>
              </path>
            ))}
            {layout.hot && (
              <g pointerEvents="none">
                <circle cx={layout.hot[0]} cy={layout.hot[1]} r={18} fill="#f2844b" opacity={0.35} filter="url(#hex-glow)" className="glow-pulse" />
                {[0, 900, 1800].map((d) => (
                  <circle
                    key={d}
                    cx={layout.hot![0]}
                    cy={layout.hot![1]}
                    r={4}
                    fill="none"
                    stroke="var(--color-accent-2)"
                    className="hex-ring"
                    style={{ ["--d" as string]: `${1200 + d}ms` }}
                  />
                ))}
              </g>
            )}
          </g>
        )}
      </svg>
      <figcaption className="relative mt-2 space-y-2 text-xs text-muted">
        <div className="flex items-center gap-2">
          <span>{t("legend.low")}</span>
          <span
            className="h-1.5 flex-1 rounded-full"
            style={{ background: `linear-gradient(to right, ${PLASMA.map((c, j) => `${c}${j === 0 ? "55" : ""}`).join(",")})` }}
            aria-hidden
          />
          <span>{t("legend.high")}</span>
        </div>
        <p>
          {t("hero.caption")}
          {layout?.hotScore != null && <> {t("hero.hot", { v: fmt(layout.hotScore, 2, lang) })}</>}
        </p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("hero.pick")}>
          {order.map((cid, j) => {
            const c = index.cities.find((x) => x.id === cid)!;
            const on = j === i % order.length;
            return (
              <button
                key={cid}
                type="button"
                aria-pressed={on}
                onClick={() => setI(j)}
                className={`rounded-full border px-2.5 py-0.5 transition-colors ${on ? "border-accent bg-accent text-bg" : "border-line hover:bg-panel-2"}`}
              >
                {c.name}
              </button>
            );
          })}
        </div>
      </figcaption>
    </figure>
  );
}

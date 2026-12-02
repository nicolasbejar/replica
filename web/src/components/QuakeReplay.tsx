import { maplibregl } from "../lib/maplibre";
import { useEffect, useRef, useState } from "react";
import { checkBuildings, decodeBuildings } from "../lib/buildings";
import type { Index } from "../lib/data";
import { checkCells, fetchJson } from "../lib/data";
import { centroid } from "../lib/explorer";
import { fmt, fmtInt } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { BASEMAP_URL, loadBasemapStyle, prefersReducedMotion } from "../lib/mapStyle";
import { Icon } from "./Icon";

const CITY = "pereira";
const BANDS = 40;
const SWEEP_MS = 7000;
const HOLD_MS = 2500;
const BASE = "#2a2d34";
const FRONT = "#bfe3ff";
const HIT = "#4a5160";
const DAMAGE = "#ff7a1a";
const DESTROYED = "#ff4d1f";

type Pt = [number, number];

/**
 * An illustrative replay of the shaking reaching one city, built only from real data:
 * Overture footprints in 3D, the direction from the USGS epicentre, and the Copernicus EMS
 * grading. A wavefront sweeps across the city from the epicentre's side; buildings it passes
 * turn orange where Copernicus graded damage in their cell. Timing and speed are not to scale.
 */
export function QuakeReplay({ index }: { index: Index }) {
  const { t, lang } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const [hud, setHud] = useState<{ graded: number; buildings: number; top: number | null } | null>(null);
  const city = index.cities.find((c) => c.id === CITY) ?? index.cities[0]!;

  useEffect(() => {
    if (!ref.current) return;
    let map: maplibregl.Map | null = null;
    let raf = 0;
    let cancelled = false;
    let visible = true;
    const io = new IntersectionObserver((es) => (visible = es.some((e) => e.isIntersecting)));
    io.observe(ref.current);

    (async () => {
      try {
        const [cells, bfile, labels, style] = await Promise.all([
          fetchJson(`${city.id}/cells.geojson`, checkCells),
          fetchJson(`${city.id}/buildings3d.json`, checkBuildings),
          fetchJson<{ features: { geometry: { coordinates: Pt }; properties: { grade: string } }[] }>(`${city.id}/labels.geojson`),
          loadBasemapStyle(BASEMAP_URL),
        ]);
        if (cancelled || !ref.current) return;
        const props = new Map(cells.features.map((f) => [f.properties.h3, f.properties]));
        const feats = decodeBuildings(bfile, props);

        // Local metric-ish frame: x scaled by cos(lat) so directions are true.
        const [w, s, e, n] = city.bbox;
        const c0: Pt = [(w + e) / 2, (s + n) / 2];
        const k = Math.cos((c0[1] * Math.PI) / 180);
        const ep = index.event.epicenter as Pt;
        let ux = (c0[0] - ep[0]) * k, uy = c0[1] - ep[1];
        const ul = Math.hypot(ux, uy);
        ux /= ul; uy /= ul; // unit vector: epicentre -> city
        const along = (p: Pt) => (p[0] - c0[0]) * k * ux + (p[1] - c0[1]) * uy;
        const firstPt = (f: (typeof feats)[number]) => f.geometry.coordinates[0]![0] as Pt;
        const vals = feats.map((f) => along(firstPt(f)));
        const lo = Math.min(...vals), hi = Math.max(...vals);
        const band = (v: number) => Math.min(BANDS - 1, Math.floor(((v - lo) / (hi - lo || 1)) * BANDS));
        for (let i = 0; i < feats.length; i++) {
          const p = feats[i]!.properties;
          const destroyed = Number(p.n_destroyed ?? 0) > 0;
          const graded = destroyed || Number(p.n_damaged ?? 0) + Number(p.n_possibly_damaged ?? 0) > 0;
          p.k = band(vals[i]!);
          p.hit = destroyed ? DESTROYED : graded ? DAMAGE : HIT;
        }
        const pts = labels.features.map((f) => ({
          type: "Feature" as const,
          geometry: f.geometry,
          properties: { k: band(along(f.geometry.coordinates)), w: f.properties.grade === "Destroyed" ? 1 : f.properties.grade === "Damaged" ? 0.7 : 0.4 },
        }));
        const top = [...cells.features]
          .filter((f) => typeof f.properties.p_loco_lgbm === "number")
          .sort((a, b) => b.properties.p_loco_lgbm! - a.properties.p_loco_lgbm!)[0];
        setHud({ graded: city.n_graded_buildings, buildings: feats.length, top: top?.properties.p_loco_lgbm ?? null });
        const focus = top ? centroid(top.geometry) : c0;

        // Wavefront: a segment perpendicular to the epicentre direction, at distance `a` along it.
        const span = (hi - lo) * 0.9;
        const front = (a: number) => {
          const cx = c0[0] + (ux * a) / k, cy = c0[1] + uy * a;
          const vx = -uy, vy = ux;
          return {
            type: "Feature" as const,
            properties: {},
            geometry: { type: "LineString" as const, coordinates: [[cx + (vx * span) / k, cy + vy * span], [cx - (vx * span) / k, cy - vy * span]] },
          };
        };
        const bearing0 = (Math.atan2(ux, uy) * 180) / Math.PI + 70;

        map = new maplibregl.Map({
          container: ref.current,
          style,
          center: focus,
          zoom: 14.7,
          pitch: 62,
          bearing: bearing0,
          interactive: false,
          attributionControl: { compact: true },
          maxPitch: 75,
        });
        const m = map;
        // Decorative canvas: keep it out of the tab order and the accessibility tree.
        m.getCanvas().setAttribute("tabindex", "-1");
        m.getCanvas().setAttribute("aria-hidden", "true");
        m.on("load", () => {
          m.setLight({ anchor: "map", color: "#ffffff", intensity: 0.3, position: [1.3, 300, 35] });
          m.addSource("b", { type: "geojson", data: { type: "FeatureCollection", features: feats } as never });
          m.addSource("lbl", { type: "geojson", data: { type: "FeatureCollection", features: pts } as never });
          m.addSource("wave", { type: "geojson", data: front(lo - 0.002) as never });
          m.addLayer({
            id: "glow", type: "heatmap", source: "lbl", filter: ["<", ["get", "k"], -1],
            paint: {
              "heatmap-weight": ["get", "w"],
              "heatmap-radius": 38,
              "heatmap-intensity": 1.2,
              "heatmap-opacity": 0.75,
              "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(255,90,20,0)", 0.3, "rgba(255,110,30,0.35)", 0.7, "rgba(255,150,60,0.7)", 1, "rgba(255,210,140,0.9)"],
            },
          });
          m.addLayer({
            id: "b", type: "fill-extrusion", source: "b",
            paint: {
              "fill-extrusion-color": BASE,
              "fill-extrusion-height": ["*", ["get", "height"], 1.15],
              "fill-extrusion-opacity": 0.95,
              "fill-extrusion-vertical-gradient": true,
            },
          });
          for (const [id, width, blur, color, op] of [
            ["wave-glow", 26, 18, "#ff3b30", 0.35],
            ["wave-mid", 7, 4, "#ff5a4a", 0.8],
            ["wave-core", 1.6, 0, "#ffe2dc", 1],
          ] as const)
            m.addLayer({ id, type: "line", source: "wave", paint: { "line-width": width, "line-blur": blur, "line-color": color, "line-opacity": op } });

          let K = -99;
          const setBand = (kk: number) => {
            if (kk === K) return;
            K = kk;
            m.setPaintProperty("b", "fill-extrusion-color", [
              "case",
              ["<", ["get", "k"], kk - 1], ["get", "hit"],
              ["<=", ["get", "k"], kk], FRONT,
              BASE,
            ] as maplibregl.ExpressionSpecification);
            m.setFilter("glow", ["<", ["get", "k"], kk]);
          };
          const showWave = (on: boolean) => {
            for (const id of ["wave-glow", "wave-mid", "wave-core"]) m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
          };

          if (prefersReducedMotion()) {
            setBand(BANDS + 2);
            showWave(false);
            setProgress(1);
            return;
          }
          const t0 = performance.now();
          let paused = 0;
          let last = t0;
          const tick = (now: number) => {
            raf = requestAnimationFrame(tick);
            const dt = now - last;
            last = now;
            if (!playingRef.current || !visible) {
              paused += dt;
              return;
            }
            const el = now - t0 - paused;
            const cycle = SWEEP_MS + HOLD_MS;
            const tc = el % cycle;
            const p = Math.min(1, tc / SWEEP_MS);
            const eased = p < 1 ? 1 - Math.pow(1 - p, 1.6) : 1;
            const a = lo - 0.002 + (hi - lo + 0.004) * eased;
            (m.getSource("wave") as maplibregl.GeoJSONSource).setData(front(a) as never);
            showWave(p < 1);
            setBand(p < 1 ? Math.floor(((a - lo) / (hi - lo || 1)) * BANDS) : BANDS + 2);
            m.setBearing(bearing0 + (el / 1000) * 2.2);
            setProgress(p);
          };
          raf = requestAnimationFrame(tick);
        });
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      io.disconnect();
      map?.remove();
    };
  }, [city, index]);

  return (
    <section className="theme-dark reveal relative overflow-hidden rounded-2xl bg-[#0b0b0d] text-ink" aria-label={t("replay.aria", { city: city.name })}>
      <div ref={ref} className="h-[22rem] w-full md:h-[27rem]" />
      {failed && <div className="promo absolute inset-0 !rounded-2xl opacity-60" aria-hidden />}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(11,11,13,0.85)_100%)]" aria-hidden />

      {/* HUD: top-left title and legend */}
      <div className="glass absolute left-3 top-3 max-w-[18rem] p-3 text-[12px]">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-[#ff3b30]/15 px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#ff8a7a]">{t("replay.badge")}</span>
          <span className="font-medium">{city.name}</span>
        </div>
        <ul className="mt-2 space-y-1 text-muted">
          <li className="flex items-center gap-2"><span className="h-0.5 w-4 rounded bg-[#ff5a4a] shadow-[0_0_6px_#ff3b30]" aria-hidden />{t("replay.front")}</li>
          <li className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: DAMAGE }} aria-hidden />{t("replay.damage")}</li>
          <li className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: HIT }} aria-hidden />{t("replay.nodamage")}</li>
        </ul>
      </div>

      {/* HUD: top-right callout with real numbers */}
      {hud && (
        <div className="glass absolute right-3 top-3 hidden w-56 p-3 text-[12px] sm:block">
          <div className="flex items-center gap-2 font-medium">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#ff3b30]/20 text-[#ff8a7a]" aria-hidden>
              <Icon name="pulse" className="h-3.5 w-3.5" />
            </span>
            {t("replay.cardTitle")}
          </div>
          <dl className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <dt className="text-[10.5px] text-muted">{t("kpi.graded")}</dt>
              <dd className="num text-[16px] font-semibold">{fmtInt(hud.graded, lang)}</dd>
            </div>
            <div>
              <dt className="text-[10.5px] text-muted">{t("kpi.b3d")}</dt>
              <dd className="num text-[16px] font-semibold">{fmtInt(hud.buildings, lang)}</dd>
            </div>
            {hud.top !== null && (
              <div className="col-span-2">
                <dt className="text-[10.5px] text-muted">{t("kpi.top")}</dt>
                <dd className="num text-[16px] font-semibold">{fmt(hud.top, 2, lang)}</dd>
              </div>
            )}
          </dl>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-panel-2">
            <div className="h-full rounded-full bg-gradient-to-r from-[#ff3b30] to-[#ffb38a]" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        </div>
      )}

      {/* Bottom: play/pause + caption */}
      <div className="absolute inset-x-3 bottom-9 flex items-end gap-3">
        <button
          type="button"
          onClick={() => setPlaying((v) => !v)}
          aria-label={playing ? t("replay.pause") : t("replay.play")}
          className="pointer-events-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#111214] shadow-lg hover:bg-white/90"
        >
          <Icon name={playing ? "pause" : "play"} className="h-4 w-4" />
        </button>
        <p className="glass px-3 py-2 text-[11.5px] leading-snug text-muted">{t("replay.caption")}</p>
      </div>
    </section>
  );
}

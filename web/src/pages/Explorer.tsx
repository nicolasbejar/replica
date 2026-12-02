import { useCallback, useEffect, useMemo, useState } from "react";
import { CellPanel } from "../components/CellPanel";
import { ExplorerMap, type Insets } from "../components/ExplorerMap";
import { Legend } from "../components/Legend";
import { checkBuildings, decodeBuildings, defaultHeightShare, type Buildings3dFile } from "../lib/buildings";
import { CONFORMAL_COLORS } from "../lib/colors";
import type { CellCollection, Drivers, Imagery, Index } from "../lib/data";
import { checkCells, fetchJson } from "../lib/data";
import { fmt, fmtInt, fmtInterval, fmtPct, rankOf } from "../lib/format";
import {
  CELL_LAYERS, IMAGERY, OVERLAYS, orderByScore, overlayAvailable, parseState, step, toParams,
  type CellLayer, type ExplorerState, type Overlay, type View,
} from "../lib/explorer";
import { useI18n, type Key } from "../lib/i18n";
import { navigate } from "../lib/router";

const IMAGERY_LABEL: Record<string, Key> = {
  none: "explorer.imagery.none",
  before: "explorer.imagery.before",
  after: "explorer.imagery.after",
  swipe: "explorer.imagery.swipe",
  s1: "explorer.imagery.s1",
};
const OVERLAY_LABEL: Record<Overlay, Key> = {
  labels: "explorer.overlay.labels",
  microsoft: "explorer.overlay.microsoft",
  analysed: "explorer.overlay.analysed",
  mmi: "explorer.overlay.mmi",
};

export default function Explorer({ index, params }: { index: Index; params: Record<string, string> }) {
  const { t, lang } = useI18n();
  const state = useMemo(() => parseState(params, index), [params, index]);
  const city = index.cities.find((c) => c.id === state.city)!;
  const [cells, setCells] = useState<CellCollection | null>(null);
  const [imagery, setImagery] = useState<Imagery | null>(null);
  const [drivers, setDrivers] = useState<Drivers | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [swipe, setSwipe] = useState(50);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [bfile, setBfile] = useState<{ city: string; file: Buildings3dFile } | null>(null);
  const [bError, setBError] = useState<string | null>(null);
  const wide = useWide();

  const update = useCallback(
    (patch: Partial<ExplorerState>) => navigate({ page: "explorer", params: toParams({ ...state, ...patch }) }, true),
    [state],
  );

  useEffect(() => {
    let live = true;
    setCells(null);
    setImagery(null);
    fetchJson(`${city.id}/cells.geojson`, checkCells)
      .then((c) => live && setCells(c))
      .catch((e: Error) => live && setError(e.message));
    setDrivers(null);
    if (city.layers.includes("drivers"))
      fetchJson<Drivers>(`${city.id}/drivers.json`).then((d) => live && setDrivers(d)).catch(() => live && setDrivers(null));
    if (city.layers.includes("imagery"))
      fetchJson<Imagery>(`${city.id}/imagery.json`).then((m) => live && setImagery(m)).catch(() => live && setImagery(null));
    return () => {
      live = false;
    };
  }, [city]);

  // 3D buildings: fetched only once 3D is switched on, then kept for the city.
  const has3d = city.layers.includes("buildings3d");
  useEffect(() => {
    if (state.view !== "3d" || !has3d || bfile?.city === city.id) return;
    let live = true;
    setBError(null);
    fetchJson(`${city.id}/buildings3d.json`, checkBuildings)
      .then((file) => live && setBfile({ city: city.id, file }))
      .catch((e: Error) => live && setBError(e.message));
    return () => {
      live = false;
    };
  }, [state.view, has3d, city.id, bfile]);
  const buildings = useMemo(() => {
    if (!cells || !bfile || bfile.city !== city.id) return null;
    return decodeBuildings(bfile.file, new Map(cells.features.map((f) => [f.properties.h3, f.properties])));
  }, [cells, bfile, city.id]);

  const order = useMemo(() => (cells ? orderByScore(cells.features) : []), [cells]);
  const selected = cells?.features.find((f) => f.properties.h3 === state.cell)?.properties ?? null;

  // Keyboard shortcuts: N / P step through cells by score; Esc closes the cell panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "n" || e.key === "N") update({ cell: step(order, state.cell, 1) });
      else if (e.key === "p" || e.key === "P") update({ cell: step(order, state.cell, -1) });
      else if (e.key === "Escape" && state.cell) update({ cell: null });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [order, state.cell, update]);

  const toggleOverlay = (o: Overlay) =>
    update({ overlays: state.overlays.includes(o) ? state.overlays.filter((x) => x !== o) : [...state.overlays, o] });

  const controls = (
    <div className="space-y-5 p-4 text-sm">
      <fieldset>
        <legend className="mb-1 text-xs uppercase tracking-wide text-muted">{t("explorer.cellLayer")}</legend>
        {[
          ...CELL_LAYERS.map((l) => ({ id: l.id as CellLayer, label: l.label })),
          { id: "uncertainty" as CellLayer, label: "explorer.layer.uncertainty" as Key },
          { id: "none" as CellLayer, label: "explorer.layer.none" as Key },
        ].map((l) => (
          <label key={l.id} className="flex items-center gap-2 py-0.5">
            <input type="radio" name="layer" checked={state.layer === l.id} onChange={() => update({ layer: l.id })} className="accent-accent" />
            {t(l.label)}
          </label>
        ))}
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-xs uppercase tracking-wide text-muted">{t("explorer.overlays")}</legend>
        {OVERLAYS.map((o) => {
          const ok = overlayAvailable(o, city);
          return (
            <label key={o} className={`flex items-start gap-2 py-0.5 ${ok ? "" : "text-muted"}`}>
              <input type="checkbox" disabled={!ok} checked={ok && state.overlays.includes(o)} onChange={() => toggleOverlay(o)} className="mt-1 accent-accent" />
              <span>
                {t(OVERLAY_LABEL[o])}
                {!ok && <span className="block text-xs">{t("explorer.overlay.notAvailable")}</span>}
              </span>
            </label>
          );
        })}
      </fieldset>

      {imagery && (
        <fieldset>
          <legend className="mb-1 text-xs uppercase tracking-wide text-muted">{t("explorer.imagery")}</legend>
          {IMAGERY.map((m) => (
            <label key={m} className="flex items-center gap-2 py-0.5">
              <input type="radio" name="imagery" checked={state.imagery === m} onChange={() => update({ imagery: m })} className="accent-accent" />
              {t(IMAGERY_LABEL[m]!)}
            </label>
          ))}
          {state.imagery === "swipe" && (
            <label className="mt-2 block">
              <span className="sr-only">{t("explorer.swipe.label")}</span>
              <input
                type="range" min={0} max={100} value={swipe} onChange={(e) => setSwipe(Number(e.target.value))}
                className="w-full accent-accent" aria-label={t("explorer.swipe.label")}
              />
            </label>
          )}
        </fieldset>
      )}

      <div className="rounded-xl border border-line bg-panel-2/70 p-3">
        <Legend state={state} imagery={imagery} />
        {state.view === "3d" && has3d && (
          <div className="mt-3 border-t border-line pt-3 text-xs">
            <div className="mb-1 font-medium text-ink">{t("legend.b3d.title")}</div>
            <p className="text-muted">
              {bfile?.city === city.id
                ? t("legend.b3d.text", {
                    n: fmtInt(bfile.file.metadata.n_buildings, lang),
                    est: fmtPct(defaultHeightShare(bfile.file), lang),
                    floors: fmtPct(bfile.file.metadata.height_sources.floors / Math.max(1, bfile.file.metadata.n_buildings), lang),
                  })
                : t("explorer.loading")}
            </p>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex gap-2">
          <button type="button" className="rounded-lg border border-line px-2 py-1 hover:bg-panel-2" onClick={() => update({ cell: step(order, state.cell, -1) })}>
            ← {t("explorer.prev")}
          </button>
          <button type="button" className="btn-gradient flex-1 rounded-lg px-2 py-1 font-semibold" onClick={() => update({ cell: step(order, state.cell, 1) })}>
            {t("explorer.next")} →
          </button>
        </div>
        <p className="text-xs text-muted">{t("explorer.keyboardHint")}</p>
        <p className="text-xs text-muted">{index.score_note[lang]}</p>
      </div>
    </div>
  );

  const selRank = selected && cells ? rankOf(selected.p_loco_lgbm, cells.features.map((f) => f.properties.p_loco_lgbm)) : null;
  const callout = selected ? (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-ink">{t("callout.title", { city: city.name })}</span>
        {selRank && <span className="num rounded-full bg-panel-2 px-2 py-0.5 text-[11px] text-accent">#{selRank.rank}/{selRank.of}</span>}
      </div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-[11px] text-muted">{t("cell.score")}</div>
          <div className="num text-xl font-semibold text-ink">{fmt(selected.p_loco_lgbm, 2, lang)}</div>
        </div>
        {typeof selected.count_pred === "number" && (
          <div className="text-right">
            <div className="text-[11px] text-muted">{t("callout.expected")}</div>
            <div className="num text-sm text-ink">
              {fmt(selected.count_pred, 1, lang)}{" "}
              <span className="text-muted">[{fmt(selected.count_lo, 1, lang)}–{fmt(selected.count_hi, 1, lang)}]</span>
            </div>
          </div>
        )}
      </div>
      {selected.conformal_state && (
        <div className="flex items-center gap-1.5 text-[11px] text-muted">
          <span className="inline-block h-2 w-2 rounded-sm" style={{ background: CONFORMAL_COLORS[selected.conformal_state as keyof typeof CONFORMAL_COLORS] }} aria-hidden />
          {t("callout.set")}: {t(`prio.state.${selected.conformal_state}` as Key)}
        </div>
      )}
    </div>
  ) : null;

  const insets: Insets = wide
    ? { top: 64, left: 312, right: selected ? 420 : 56, bottom: 120 }
    : { top: 56, left: 8, right: 8, bottom: selected ? 240 : 96 };

  const auc = city.loco_auc_confirmed;
  const kpis: { label: string; value: string; sub?: string; tone?: "warn" }[] = [
    { label: t("kpi.graded"), value: fmtInt(city.n_graded_buildings, lang), sub: t("kpi.gradedSub") },
    { label: t("kpi.cells"), value: `${fmtInt(city.n_labelled, lang)} / ${fmtInt(city.n_cells, lang)}`, sub: t("kpi.cellsSub") },
    {
      label: t("kpi.auc"),
      value: fmt(auc.value, 2, lang),
      sub: fmtInterval(auc, 2, lang).replace(/^[^[]*/, ""),
      tone: auc.ci95[0] <= 0.5 ? "warn" : undefined,
    },
    { label: t("kpi.sdi"), value: fmt(city.sdi_median, 2, lang), sub: t("kpi.sdiSub") },
    ...(state.view === "3d" && bfile?.city === city.id
      ? [{ label: t("kpi.b3d"), value: fmtInt(bfile.file.metadata.n_buildings, lang), sub: t("kpi.b3dSub", { est: fmtPct(defaultHeightShare(bfile.file), lang) }) }]
      : []),
  ];

  const setView = (v: View) => update({ view: v });

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-bg">
      <h1 className="sr-only">{t("explorer.title")}</h1>
      {error && (
        <p role="alert" className="glass absolute left-1/2 top-20 z-40 -translate-x-1/2 p-3 text-danger">
          {t("explorer.error")} {error}
        </p>
      )}
      {!cells ? (
        <p className="p-6 text-muted" aria-live="polite">{t("explorer.loading")}</p>
      ) : (
        <ExplorerMap
          city={city}
          cells={cells}
          imagery={imagery}
          state={state}
          swipe={swipe}
          onSelect={(h) => update({ cell: h })}
          buildings={state.view === "3d" ? buildings : null}
          insets={insets}
          callout={callout}
        />
      )}
      {/* Vignette so floating panels and the map edge blend, like a control-room screen. */}
      <div className="pointer-events-none absolute inset-0 shadow-[inset_0_0_120px_40px_rgba(7,6,13,0.85)]" aria-hidden />

      {/* Top toolbar: city tabs and 2D / 3D. */}
      <div className="glass absolute left-3 right-3 top-3 z-30 flex items-center gap-2 p-1.5 md:right-auto">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto" role="radiogroup" aria-label={t("explorer.city")}>
          {index.cities.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={state.city === c.id}
              onClick={() => update({ city: c.id, cell: null })}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors ${
                state.city === c.id ? "bg-accent font-semibold text-bg shadow-[0_0_16px_rgba(169,139,255,0.45)]" : "text-ink/80 hover:bg-panel-2"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
        <span className="h-6 w-px bg-line" aria-hidden />
        <div className="flex shrink-0 gap-0.5 rounded-lg bg-panel-2 p-0.5" role="radiogroup" aria-label={t("explorer.view")}>
          {(["2d", "3d"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={state.view === v}
              disabled={v === "3d" && !has3d}
              onClick={() => setView(v)}
              className={`num rounded-md px-2.5 py-1 text-xs font-semibold uppercase transition-colors ${
                state.view === v ? "bg-accent text-bg" : "text-muted hover:text-ink"
              }`}
            >
              {v}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setControlsOpen((v) => !v)}
          aria-expanded={controlsOpen}
          aria-controls="map-controls"
          className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs font-semibold md:hidden"
        >
          {controlsOpen ? t("explorer.hideControls") : t("explorer.showControls")}
        </button>
      </div>

      {/* Left: layers and legend. */}
      <aside
        id="map-controls"
        aria-label={t("explorer.controls")}
        className={`${controlsOpen ? "block" : "hidden"} glass absolute inset-x-2 bottom-2 top-16 z-30 overflow-y-auto md:bottom-[7.25rem] md:left-3 md:right-auto md:top-[4.25rem] md:block md:w-72`}
      >
        {controls}
      </aside>

      {/* Bottom: key numbers for the city, all from index.json. */}
      <section
        aria-label={t("kpi.title", { city: city.name })}
        className="glass absolute bottom-2 left-2 right-2 z-20 flex gap-2 overflow-x-auto p-2 md:bottom-3 md:left-[19.5rem] md:right-3"
      >
        {kpis.map((k) => (
          <div key={k.label} className="min-w-[9.5rem] flex-1 rounded-lg border border-line/70 bg-panel-2/60 px-3 py-2">
            <div className="text-[11px] uppercase tracking-wide text-muted">{k.label}</div>
            <div className={`num text-lg font-semibold ${k.tone === "warn" ? "text-warn" : "text-ink"}`}>{k.value}</div>
            {k.sub && <div className="num truncate text-[11px] text-muted">{k.sub}</div>}
          </div>
        ))}
        {order[0] && (
          <button
            type="button"
            onClick={() => update({ cell: order[0]! })}
            className="min-w-[9.5rem] flex-1 rounded-lg border border-accent/50 bg-accent/10 px-3 py-2 text-left transition-colors hover:bg-accent/20"
          >
            <div className="text-[11px] uppercase tracking-wide text-accent">{t("kpi.top")}</div>
            <div className="num text-lg font-semibold text-ink">
              {fmt(cells?.features.find((f) => f.properties.h3 === order[0])?.properties.p_loco_lgbm ?? null, 2, lang)}
            </div>
            <div className="truncate text-[11px] text-muted">{t("kpi.topSub")} →</div>
          </button>
        )}
      </section>

      {bError && state.view === "3d" && (
        <p role="alert" className="glass absolute bottom-28 left-1/2 z-30 -translate-x-1/2 p-2 text-xs text-danger">
          {t("explorer.error")} {bError}
        </p>
      )}

      {/* Right: details of the selected cell. */}
      {selected && (
        <aside
          aria-live="polite"
          className="callout-in glass absolute inset-x-2 bottom-2 z-40 max-h-[60%] overflow-y-auto md:bottom-[7.25rem] md:left-auto md:right-14 md:top-3 md:max-h-none md:w-[22rem]"
        >
          <CellPanel
            drivers={drivers?.cells[selected.h3] ?? null}
            cell={selected}
            cityName={city.name}
            allScores={cells!.features.map((f) => f.properties.p_loco_lgbm)}
            index={index}
            onClose={() => update({ cell: null })}
          />
        </aside>
      )}
    </div>
  );
}

/** True on screens wide enough for side panels (Tailwind's md breakpoint). */
function useWide(): boolean {
  const q = "(min-width: 768px)";
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

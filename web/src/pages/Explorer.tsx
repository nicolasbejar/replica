import { useCallback, useEffect, useMemo, useState } from "react";
import { CellPanel } from "../components/CellPanel";
import { ExplorerMap } from "../components/ExplorerMap";
import { Legend } from "../components/Legend";
import type { CellCollection, Drivers, Imagery, Index } from "../lib/data";
import { checkCells, fetchJson } from "../lib/data";
import {
  CELL_LAYERS, IMAGERY, OVERLAYS, orderByScore, overlayAvailable, parseState, step, toParams,
  type CellLayer, type ExplorerState, type Overlay,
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
      <label className="block">
        <span className="mb-1 block text-xs uppercase tracking-wide text-muted">{t("explorer.city")}</span>
        <select
          className="w-full rounded border border-line bg-panel-2 px-2 py-1.5"
          value={state.city}
          onChange={(e) => update({ city: e.target.value, cell: null })}
        >
          {index.cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.department})
            </option>
          ))}
        </select>
      </label>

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

      <div className="rounded border border-line bg-panel-2 p-3">
        <Legend state={state} imagery={imagery} />
      </div>

      <div className="space-y-2">
        <div className="flex gap-2">
          <button type="button" className="rounded border border-line px-2 py-1 hover:bg-panel-2" onClick={() => update({ cell: step(order, state.cell, -1) })}>
            ← {t("explorer.prev")}
          </button>
          <button type="button" className="flex-1 rounded bg-accent px-2 py-1 font-semibold text-bg hover:brightness-110" onClick={() => update({ cell: step(order, state.cell, 1) })}>
            {t("explorer.next")} →
          </button>
        </div>
        <p className="text-xs text-muted">{t("explorer.keyboardHint")}</p>
        <p className="text-xs text-muted">{index.score_note[lang]}</p>
      </div>
    </div>
  );

  return (
    <div className="relative flex min-h-0 flex-1">
      <aside
        aria-label={t("explorer.controls")}
        className={`${controlsOpen ? "flex" : "hidden"} absolute inset-x-0 bottom-0 z-20 max-h-[70%] flex-col overflow-y-auto border-t border-line bg-panel md:static md:flex md:max-h-none md:w-80 md:shrink-0 md:border-r md:border-t-0`}
      >
        <h1 className="sr-only">{t("explorer.title")}</h1>
        {controls}
      </aside>

      <div className="relative min-w-0 flex-1">
        {error && (
          <p role="alert" className="absolute left-2 top-2 z-10 rounded bg-panel p-2 text-danger">
            {t("explorer.error")} {error}
          </p>
        )}
        {!cells ? (
          <p className="p-6 text-muted" aria-live="polite">{t("explorer.loading")}</p>
        ) : (
          <ExplorerMap city={city} cells={cells} imagery={imagery} state={state} swipe={swipe} onSelect={(h) => update({ cell: h })} />
        )}
        <button
          type="button"
          onClick={() => setControlsOpen((v) => !v)}
          aria-expanded={controlsOpen}
          className="absolute left-2 top-2 z-30 rounded bg-accent px-3 py-1.5 text-sm font-semibold text-bg shadow md:hidden"
        >
          {controlsOpen ? t("explorer.hideControls") : t("explorer.showControls")}
        </button>
      </div>

      {selected && (
        <aside
          aria-live="polite"
          className="absolute inset-x-0 bottom-0 z-40 max-h-[65%] border-t border-line bg-panel md:static md:max-h-none md:w-96 md:shrink-0 md:border-l md:border-t-0"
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

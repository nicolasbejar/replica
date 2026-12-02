import { useCallback, useEffect, useMemo, useState } from "react";
import { CellPanel } from "../components/CellPanel";
import { Bubbles, Card, DotMatrix, Donut, Kpi, Segmented, type Bubble } from "../components/Dash";
import { ExplorerMap, type Insets } from "../components/ExplorerMap";
import { Icon } from "../components/Icon";
import { PageHeader } from "../components/Shell";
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
  const [layersOpen, setLayersOpen] = useState(false);
  const [bfile, setBfile] = useState<{ city: string; file: Buildings3dFile } | null>(null);
  const [bError, setBError] = useState<string | null>(null);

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

  const selRank = selected && cells ? rankOf(selected.p_loco_lgbm, cells.features.map((f) => f.properties.p_loco_lgbm)) : null;
  const callout = selected ? (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-ink">{t("callout.title", { city: city.name })}</span>
        {selRank && <span className="num rounded-md bg-panel-2 px-1.5 py-0.5 text-[11px] text-ink">#{selRank.rank}/{selRank.of}</span>}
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
              {fmt(selected.count_pred, 1, lang)} <span className="text-muted">[{fmt(selected.count_lo, 1, lang)}–{fmt(selected.count_hi, 1, lang)}]</span>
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

  const insets: Insets = { top: 56, left: 16, right: 16, bottom: 16 };
  const auc = city.loco_auc_confirmed;

  // Display bins of the pipeline's scores (counts only; nothing is estimated here).
  const BINS = 10;
  const hist = useMemo(() => {
    const out = Array.from({ length: BINS }, () => 0);
    for (const f of cells?.features ?? []) {
      const v = f.properties.p_loco_lgbm;
      if (typeof v === "number") out[Math.min(BINS - 1, Math.floor(v * BINS))]! += 1;
    }
    return out;
  }, [cells]);
  const selBin = typeof selected?.p_loco_lgbm === "number" ? Math.min(BINS - 1, Math.floor(selected.p_loco_lgbm * BINS)) : undefined;
  const histMax = Math.max(1, ...hist);
  const step5 = [1, 2, 5, 10, 20, 25, 50].find((x) => x * 4 >= histMax) ?? Math.ceil(histMax / 4);

  const bubbles: Bubble[] = useMemo(
    () =>
      (cells?.features ?? [])
        .filter((f) => typeof f.properties.count_pred === "number")
        .sort((a, b) => b.properties.count_pred! - a.properties.count_pred!)
        .slice(0, 6)
        .map((f) => {
          const p = f.properties;
          const graded = p.n_destroyed + p.n_damaged + p.n_possibly_damaged;
          return {
            id: p.h3,
            title: `#${rankOf(p.p_loco_lgbm, cells!.features.map((x) => x.properties.p_loco_lgbm))?.rank ?? "—"}`,
            value: fmt(p.count_pred, 1, lang),
            sub: `90%: ${fmt(p.count_lo, 1, lang)}–${fmt(p.count_hi, 1, lang)}`,
            size: p.count_pred!,
            tone: graded > 0 ? "peach" : "blue",
            onClick: () => update({ cell: p.h3 }),
            ariaLabel: t("bubbles.aria", { city: city.name, v: fmt(p.count_pred, 1, lang), g: graded }),
          } satisfies Bubble;
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cells, lang, city.name],
  );

  const layerOptions = [
    ...CELL_LAYERS.map((l) => ({ id: l.id as CellLayer, label: t(`layer.short.${l.id}` as Key) })),
    { id: "uncertainty" as CellLayer, label: t("layer.short.uncertainty") },
    { id: "none" as CellLayer, label: t("explorer.layer.none") },
  ];

  const layersPanel = (
    <div id="map-layers" className="glass absolute left-3 top-14 z-20 max-h-[calc(100%-4.5rem)] w-72 space-y-4 overflow-y-auto p-4 text-[13px]">
      <fieldset>
        <legend className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-muted">{t("explorer.overlays")}</legend>
        {OVERLAYS.map((o) => {
          const ok = overlayAvailable(o, city);
          return (
            <label key={o} className={`flex items-start gap-2 py-0.5 ${ok ? "" : "text-muted"}`}>
              <input type="checkbox" disabled={!ok} checked={ok && state.overlays.includes(o)} onChange={() => toggleOverlay(o)} className="mt-0.5 accent-[#111214]" />
              <span>
                {t(OVERLAY_LABEL[o])}
                {!ok && <span className="block text-[11px]">{t("explorer.overlay.notAvailable")}</span>}
              </span>
            </label>
          );
        })}
      </fieldset>
      {imagery && (
        <fieldset>
          <legend className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-muted">{t("explorer.imagery")}</legend>
          {IMAGERY.map((m) => (
            <label key={m} className="flex items-center gap-2 py-0.5">
              <input type="radio" name="imagery" checked={state.imagery === m} onChange={() => update({ imagery: m })} className="accent-[#111214]" />
              {t(IMAGERY_LABEL[m]!)}
            </label>
          ))}
          {state.imagery === "swipe" && (
            <input
              type="range" min={0} max={100} value={swipe} onChange={(e) => setSwipe(Number(e.target.value))}
              className="mt-2 w-full accent-[#111214]" aria-label={t("explorer.swipe.label")}
            />
          )}
        </fieldset>
      )}
    </div>
  );

  return (
    <div>
      <PageHeader
        crumb={t("nav.explorer")}
        title={`${city.name}, ${city.department}`}
        subtitle={index.score_note[lang]}
        action={
          <a href={`#/priorities?city=${city.id}`} className="btn-dark flex h-9 items-center gap-1.5 px-3.5 text-[13px]">
            {t("map.ranked")} <Icon name="arrow" className="h-3.5 w-3.5" />
          </a>
        }
      >
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Segmented<string>
            label={t("explorer.city")}
            value={state.city}
            onChange={(c) => update({ city: c, cell: null })}
            options={index.cities.map((c) => ({ id: c.id, label: c.name }))}
          />
          <Segmented<View>
            label={t("explorer.view")}
            value={state.view}
            onChange={(v) => update({ view: v })}
            options={[
              { id: "2d", label: "2D" },
              ...(has3d ? [{ id: "3d" as View, label: "3D" }] : []),
            ]}
          />
        </div>
      </PageHeader>
      <h1 className="sr-only">{t("explorer.title")}</h1>

      <div className="space-y-4 px-5 pb-10 md:px-8">
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_23rem]">
          <div className="min-w-0 space-y-4">
            <section className="card reveal overflow-hidden" aria-label={t("map.title")}>
              <header className="flex flex-wrap items-center gap-2 px-4 pt-4">
                <h2 className="mr-2 text-[14.5px] font-medium">{t("map.title")}</h2>
                <Segmented<CellLayer> label={t("explorer.cellLayer")} value={state.layer} onChange={(l) => update({ layer: l })} options={layerOptions} />
              </header>
              <div className="relative m-4 h-[30rem] overflow-hidden rounded-xl border border-line md:h-[36rem]">
                {error && (
                  <p role="alert" className="glass absolute left-1/2 top-16 z-30 -translate-x-1/2 p-3 text-danger">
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
                <button
                  type="button"
                  onClick={() => setLayersOpen((v) => !v)}
                  aria-expanded={layersOpen}
                  aria-controls="map-layers"
                  className="btn-light absolute left-3 top-3 z-20 flex h-9 items-center gap-1.5 px-3 text-[12.5px] shadow-sm"
                >
                  <Icon name="layers" /> {t("explorer.showControls")}
                </button>
                {layersOpen && layersPanel}
                <details open className="glass group absolute bottom-3 left-3 z-10 max-h-[calc(100%-5rem)] max-w-[16rem] overflow-y-auto p-3 text-[12px]">
                  <summary className="cursor-pointer list-none text-[12px] font-medium text-ink">
                    <span className="inline-block transition-transform group-open:rotate-90" aria-hidden>›</span> {t("legend.title")}
                  </summary>
                  <div className="mt-2">
                  <Legend state={state} imagery={imagery} />
                  {state.view === "3d" && has3d && (
                    <p className="mt-2 border-t border-line pt-2 text-[11px] text-muted">
                      {bfile?.city === city.id
                        ? t("legend.b3d.text", {
                            n: fmtInt(bfile.file.metadata.n_buildings, lang),
                            est: fmtPct(defaultHeightShare(bfile.file), lang),
                            floors: fmtPct(bfile.file.metadata.height_sources.floors / Math.max(1, bfile.file.metadata.n_buildings), lang),
                          })
                        : t("explorer.loading")}
                    </p>
                  )}
                  </div>
                </details>
                {bError && state.view === "3d" && (
                  <p role="alert" className="glass absolute bottom-3 right-3 z-30 p-2 text-[12px] text-danger">
                    {t("explorer.error")} {bError}
                  </p>
                )}
              </div>
              <footer className="flex flex-wrap items-center gap-2 px-4 pb-4 text-[12px] text-muted">
                <button type="button" className="btn-light px-2.5 py-1.5" onClick={() => update({ cell: step(order, state.cell, -1) })}>
                  ← {t("explorer.prev")}
                </button>
                <button type="button" className="btn-dark px-3 py-1.5" onClick={() => update({ cell: step(order, state.cell, 1) })}>
                  {t("explorer.next")} →
                </button>
                <span className="ml-1">{t("explorer.keyboardHint")}</span>
              </footer>
            </section>

            <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4" role="group" aria-label={t("kpi.title", { city: city.name })}>
              <Kpi icon="building" label={t("kpi.graded")} value={fmtInt(city.n_graded_buildings, lang)} sub={t("kpi.gradedSub")}
                trend={{ text: t("map.destroyed", { n: fmtInt(city.n_destroyed, lang) }), good: null }} />
              <Kpi delay={60} icon="grid" label={t("kpi.cells")} value={`${fmtInt(city.n_labelled, lang)} / ${fmtInt(city.n_cells, lang)}`} sub={t("kpi.cellsSub")}
                trend={{ text: t("map.analysed", { n: fmtInt(city.n_buildings_analysed, lang) }), good: null }} />
              <Kpi delay={120} icon="target" label={t("kpi.auc")} value={fmt(auc.value, 2, lang)} sub={fmtInterval(auc, 2, lang).replace(/^[^[]*/, "")}
                trend={{ text: auc.ci95[0] > 0.5 ? t("map.aucGood") : t("map.aucChance"), good: auc.ci95[0] > 0.5 }} />
              <Kpi delay={180} icon="cube" label={t("kpi.b3d")} value={fmtInt(city.n_buildings3d, lang)}
                sub={t("map.heightKnown", { pct: fmtPct(city.n_buildings3d_height_known / Math.max(1, city.n_buildings3d), lang) })}
                trend={{ text: t("kpi.sdi") + " " + fmt(city.sdi_median, 2, lang), good: null }} />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title={t("map.hist")}>
                <DotMatrix
                  key={city.id}
                  label={t("map.hist")}
                  rows={12}
                  dotCols={2}
                  highlight={selBin}
                  axis={[4, 3, 2, 1, 0].map((i) => String(i * step5))}
                  columns={hist.map((n, i) => ({
                    label: fmt(i / BINS, 1, lang),
                    value: n,
                    tip: t("map.histTip", { n, lo: fmt(i / BINS, 1, lang), hi: fmt((i + 1) / BINS, 1, lang) }),
                  }))}
                />
                <p className="mt-2 text-[11.5px] text-muted">{t("map.histNote")}</p>
              </Card>
              <Card title={t("dash.grades")} delay={80}>
                <Donut
                  key={city.id}
                  label={t("dash.grades")}
                  total={fmtInt(city.n_graded_buildings, lang)}
                  totalLabel={city.name}
                  format={(x) => fmtPct(x, lang)}
                  segments={[
                    { label: t("grade.Destroyed"), value: city.n_destroyed, color: "#0a2b66", color2: "#f6c48e" },
                    { label: t("grade.Damaged"), value: city.n_damaged, color: "#2f78b8" },
                    { label: t("grade.Possibly damaged"), value: city.n_possibly_damaged, color: "#8cc3e6" },
                  ]}
                />
              </Card>
            </div>
          </div>

          <div className="space-y-4 xl:sticky xl:top-4 xl:self-start">
            <section className="card reveal max-h-[44rem] overflow-y-auto" aria-live="polite" aria-label={t("cell.title")}>
              {selected && cells ? (
                <CellPanel
                  drivers={drivers?.cells[selected.h3] ?? null}
                  cell={selected}
                  cityName={city.name}
                  allScores={cells.features.map((f) => f.properties.p_loco_lgbm)}
                  index={index}
                  onClose={() => update({ cell: null })}
                />
              ) : (
                <div className="p-5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-panel-2 text-muted" aria-hidden>
                    <Icon name="target" />
                  </span>
                  <p className="mt-3 text-[14px] font-medium">{t("map.emptyTitle")}</p>
                  <p className="mt-1 text-[12.5px] text-muted">{t("map.emptyText")}</p>
                  {order[0] && (
                    <button type="button" className="btn-dark mt-4 px-3 py-2 text-[12.5px]" onClick={() => update({ cell: order[0]! })}>
                      {t("kpi.top")} →
                    </button>
                  )}
                </div>
              )}
            </section>
            <Card title={t("map.bubbles", { city: city.name })} delay={80}>
              {bubbles.length ? <Bubbles key={city.id} label={t("map.bubbles", { city: city.name })} items={bubbles} /> : <p className="text-[13px] text-muted">{t("explorer.loading")}</p>}
              <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-muted">
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#f9d3a8]" aria-hidden />{t("bubbles.peach")}</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#bcdcf1]" aria-hidden />{t("bubbles.blue")}</span>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

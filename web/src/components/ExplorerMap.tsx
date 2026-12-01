import { maplibregl } from "../lib/maplibre";
import { useEffect, useRef, useState } from "react";
import { CONFORMAL_COLORS, GRADE_COLORS, GRADE_RADIUS, MICROSOFT_COLOR, NO_DATA, fillExpression } from "../lib/colors";
import type { CellCollection, CityMeta, Imagery as ImageryMeta } from "../lib/data";
import { dataUrl } from "../lib/data";
import { CELL_LAYERS, type ExplorerState } from "../lib/explorer";
import { useI18n } from "../lib/i18n";
import { loadBasemapStyle } from "../lib/mapStyle";

type ImgKey = "s2_before" | "s2_after" | "s1_change";
const IMAGE_FILES: Record<ImgKey, string> = {
  s2_before: "s2_before.webp",
  s2_after: "s2_after.webp",
  s1_change: "s1_change.webp",
};

function corners(b: [number, number, number, number]): [[number, number], [number, number], [number, number], [number, number]] {
  const [w, s, e, n] = b;
  return [[w, n], [e, n], [e, s], [w, s]];
}

function setVisible(map: maplibregl.Map, id: string, on: boolean) {
  if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
}

function addImageLayers(map: maplibregl.Map, city: string, imagery: ImageryMeta, keys: ImgKey[], before?: string) {
  for (const k of keys) {
    const id = `img-${k}`;
    if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(id)) map.removeSource(id);
    map.addSource(id, { type: "image", url: dataUrl(`${city}/${IMAGE_FILES[k]}`), coordinates: corners(imagery.bounds) });
    map.addLayer({ id, type: "raster", source: id, layout: { visibility: "none" }, paint: { "raster-opacity": 1, "raster-fade-duration": 0 } }, before);
  }
}

interface Props {
  city: CityMeta;
  cells: CellCollection;
  imagery: ImageryMeta | null;
  state: ExplorerState;
  swipe: number;
  onSelect: (h3: string | null) => void;
}

export function ExplorerMap({ city, cells, imagery, state, swipe, onSelect }: Props) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const topMapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Create the main map once.
  useEffect(() => {
    let cancelled = false;
    loadBasemapStyle().then((style) => {
      if (cancelled || !ref.current) return;
      const map = new maplibregl.Map({
        container: ref.current,
        style,
        bounds: city.bbox,
        fitBoundsOptions: { padding: 40 },
        attributionControl: { compact: true },
        // Keyboard: arrows pan, +/- zoom (MapLibre's built-in handler) once the map has focus.
        keyboard: true,
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
      map.getCanvas().setAttribute("aria-label", t("explorer.title"));
      map.on("load", () => {
        map.addSource("cells", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addSource("labels", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addSource("microsoft", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addSource("analysed", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addSource("microsoft_area", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addSource("mmi", { type: "geojson", data: dataUrl("shakemap_mmi.geojson") });

        map.addLayer({ id: "cells-fill", type: "fill", source: "cells", paint: { "fill-color": "#3a4152", "fill-opacity": 0.7 } });
        map.addLayer({
          id: "cells-line", type: "line", source: "cells", filter: ["==", ["get", "labelled"], true],
          paint: { "line-color": "#9aa6bf", "line-width": 0.6, "line-opacity": 0.7 },
        });
        map.addLayer({
          id: "cells-line-unlabelled", type: "line", source: "cells", filter: ["==", ["get", "labelled"], false],
          paint: { "line-color": "#9aa6bf", "line-width": 0.6, "line-opacity": 0.5, "line-dasharray": [2, 2] },
        });
        map.addLayer({
          id: "analysed", type: "line", source: "analysed",
          paint: { "line-color": "#e6ebf5", "line-width": 1.5, "line-dasharray": [3, 2] },
        });
        map.addLayer({
          id: "microsoft_area", type: "line", source: "microsoft_area",
          paint: { "line-color": MICROSOFT_COLOR, "line-width": 1.5, "line-dasharray": [1, 2] },
        });
        map.addLayer({ id: "mmi", type: "line", source: "mmi", paint: { "line-color": "#ffd84d", "line-width": 1.2, "line-opacity": 0.8 } });
        map.addLayer({
          id: "mmi-label", type: "symbol", source: "mmi",
          layout: { "symbol-placement": "line", "text-field": ["concat", "MMI ", ["get", "mmi"]], "text-size": 11, "text-font": ["Noto Sans Regular"] },
          paint: { "text-color": "#ffd84d", "text-halo-color": "#070b14", "text-halo-width": 1.5 },
        });
        map.addLayer({
          id: "microsoft", type: "circle", source: "microsoft",
          paint: {
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 2, 15, 4],
            "circle-color": "rgba(0,0,0,0)",
            "circle-stroke-color": MICROSOFT_COLOR,
            "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 12, 1, 15, 2],
          },
        });
        map.addLayer({
          id: "labels", type: "circle", source: "labels",
          paint: {
            "circle-color": ["match", ["get", "grade"], "Destroyed", GRADE_COLORS.Destroyed, "Damaged", GRADE_COLORS.Damaged, GRADE_COLORS["Possibly damaged"]],
            // Smaller when zoomed out so points do not hide the cell colours; size still encodes grade.
            "circle-radius": [
              "interpolate", ["linear"], ["zoom"],
              12, ["*", 0.4, ["match", ["get", "grade"], "Destroyed", GRADE_RADIUS.Destroyed, "Damaged", GRADE_RADIUS.Damaged, GRADE_RADIUS["Possibly damaged"]]],
              15, ["match", ["get", "grade"], "Destroyed", GRADE_RADIUS.Destroyed, "Damaged", GRADE_RADIUS.Damaged, GRADE_RADIUS["Possibly damaged"]],
            ],
            "circle-stroke-color": "#070b14",
            "circle-stroke-width": 1,
          },
        });
        map.addLayer({
          id: "cells-selected", type: "line", source: "cells", filter: ["==", ["get", "h3"], ""],
          paint: { "line-color": "#ffd84d", "line-width": 3 },
        });
        map.on("click", (e: maplibregl.MapMouseEvent) => {
          const f = map.queryRenderedFeatures(e.point, { layers: ["cells-fill"] })[0];
          onSelectRef.current(f ? String(f.properties?.h3) : null);
        });
        map.on("mouseenter", "cells-fill", () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", "cells-fill", () => (map.getCanvas().style.cursor = ""));
        mapRef.current = map;
        setReady(true);
      });
    });
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // The map is created once; later changes are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // City data.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("cells") as maplibregl.GeoJSONSource).setData(cells as unknown as Parameters<maplibregl.GeoJSONSource["setData"]>[0]);
    (map.getSource("labels") as maplibregl.GeoJSONSource).setData(dataUrl(`${city.id}/labels.geojson`));
    (map.getSource("analysed") as maplibregl.GeoJSONSource).setData(dataUrl(`${city.id}/analysed.geojson`));
    const hasMs = city.layers.includes("microsoft");
    const empty = { type: "FeatureCollection" as const, features: [] };
    (map.getSource("microsoft") as maplibregl.GeoJSONSource).setData(hasMs ? dataUrl(`${city.id}/microsoft.geojson`) : empty);
    (map.getSource("microsoft_area") as maplibregl.GeoJSONSource).setData(hasMs ? dataUrl(`${city.id}/microsoft_area.geojson`) : empty);
    if (imagery) addImageLayers(map, city.id, imagery, ["s2_before", "s2_after", "s1_change"], "cells-fill");
    map.fitBounds(city.bbox, { padding: 40, duration: 0 });
  }, [ready, city, cells, imagery]);

  // Layer styling and visibility.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const def = CELL_LAYERS.find((l) => l.id === state.layer);
    const uncertainty = state.layer === "uncertainty";
    const swiping = state.imagery === "swipe";
    if (def) map.setPaintProperty("cells-fill", "fill-color", fillExpression(def.prop, def.scale) as maplibregl.ExpressionSpecification);
    if (uncertainty)
      map.setPaintProperty("cells-fill", "fill-color", [
        "match", ["get", "conformal_state"],
        "damage", CONFORMAL_COLORS.damage, "uncertain", CONFORMAL_COLORS.uncertain, "no_damage", CONFORMAL_COLORS.no_damage,
        NO_DATA,
      ] as maplibregl.ExpressionSpecification);
    const imageOn = state.imagery !== "none";
    map.setPaintProperty("cells-fill", "fill-opacity", (def || uncertainty) && !swiping ? (imageOn ? 0.45 : 0.72) : 0);
    setVisible(map, "cells-line", !swiping);
    setVisible(map, "cells-line-unlabelled", !swiping);
    for (const o of ["labels", "microsoft", "analysed", "mmi"] as const) setVisible(map, o, state.overlays.includes(o));
    setVisible(map, "mmi-label", state.overlays.includes("mmi"));
    setVisible(map, "microsoft_area", state.overlays.includes("microsoft"));
    setVisible(map, "img-s2_before", state.imagery === "before" || swiping);
    setVisible(map, "img-s2_after", state.imagery === "after");
    setVisible(map, "img-s1_change", state.imagery === "s1");
    map.setFilter("cells-selected", ["==", ["get", "h3"], state.cell ?? ""]);
  }, [ready, state, imagery]);

  // Swipe: a second, non-interactive map with the "after" image, clipped and kept in sync.
  useEffect(() => {
    const main = mapRef.current;
    if (!ready || !main || state.imagery !== "swipe" || !imagery || !topRef.current) return;
    let top: maplibregl.Map | null = null;
    let cancelled = false;
    const sync = () => top?.jumpTo({ center: main.getCenter(), zoom: main.getZoom(), bearing: main.getBearing(), pitch: main.getPitch() });
    loadBasemapStyle().then((style) => {
      if (cancelled || !topRef.current) return;
      top = new maplibregl.Map({ container: topRef.current, style, interactive: false, attributionControl: false, center: main.getCenter(), zoom: main.getZoom() });
      top.on("load", () => {
        addImageLayers(top!, city.id, imagery, ["s2_after"]);
        setVisible(top!, "img-s2_after", true);
        top!.addSource("analysed", { type: "geojson", data: dataUrl(`${city.id}/analysed.geojson`) });
        if (state.overlays.includes("analysed"))
          top!.addLayer({ id: "analysed", type: "line", source: "analysed", paint: { "line-color": "#e6ebf5", "line-width": 1.5, "line-dasharray": [3, 2] } });
      });
      topMapRef.current = top;
      main.on("move", sync);
    });
    return () => {
      cancelled = true;
      main.off("move", sync);
      top?.remove();
      topMapRef.current = null;
    };
    // Recreate the top map only when swipe mode, imagery or city changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, state.imagery, imagery, city.id]);

  // Fly to the selected cell when chosen from the keyboard or URL.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !state.cell) return;
    const f = cells.features.find((x) => x.properties.h3 === state.cell);
    if (!f) return;
    const ring = f.geometry.coordinates[0]!;
    const xs = ring.map((c) => c[0]!);
    const ys = ring.map((c) => c[1]!);
    const b = new maplibregl.LngLatBounds([Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]);
    if (!map.getBounds().contains(b.getCenter())) map.easeTo({ center: b.getCenter(), duration: 400 });
  }, [ready, state.cell, cells]);

  return (
    <div className="absolute inset-0">
      {/* MapLibre's CSS sets .maplibregl-map { position: relative }, so size it explicitly. */}
      <div ref={ref} className="h-full w-full" />
      {state.imagery === "swipe" && (
        <>
          <div
            ref={topRef}
            className="pointer-events-none !absolute inset-0"
            style={{ clipPath: `inset(0 0 0 ${swipe}%)` }}
            aria-hidden
          />
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-accent" style={{ left: `${swipe}%` }} aria-hidden />
          <span className="pointer-events-none absolute top-2 rounded bg-panel/90 px-2 py-0.5 text-xs" style={{ left: `calc(${swipe}% - 4.5rem)` }}>
            {t("explorer.swipe.before")}
          </span>
          <span className="pointer-events-none absolute top-2 rounded bg-panel/90 px-2 py-0.5 text-xs" style={{ left: `calc(${swipe}% + 0.5rem)` }}>
            {t("explorer.swipe.after")}
          </span>
        </>
      )}
    </div>
  );
}

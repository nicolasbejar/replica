import { maplibregl } from "../lib/maplibre";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CONFORMAL_COLORS, GRADE_COLORS, GRADE_RADIUS, MICROSOFT_COLOR, NO_DATA, fillExpression } from "../lib/colors";
import type { CellCollection, CityMeta, Feature, Imagery as ImageryMeta, Polygon } from "../lib/data";
import type { BuildingProps } from "../lib/buildings";
import { dataUrl } from "../lib/data";
import { CELL_LAYERS, centroid, type ExplorerState } from "../lib/explorer";
import { useI18n } from "../lib/i18n";
import { LIGHT_BASEMAP_URL, loadBasemapStyle } from "../lib/mapStyle";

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

const NEUTRAL_BUILDING = "#cdd3db";
const ACCENT = "#0a2b66";
const CONTOUR = "#d06a12";
const EMPTY = { type: "FeatureCollection" as const, features: [] };

/** Space taken by the floating panels, so the camera centres data in the visible area. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface Props {
  city: CityMeta;
  cells: CellCollection;
  imagery: ImageryMeta | null;
  state: ExplorerState;
  swipe: number;
  onSelect: (h3: string | null) => void;
  buildings: Feature<Polygon, BuildingProps>[] | null;
  insets: Insets;
  /** Rendered as a card pinned above the selected cell. */
  callout?: ReactNode;
}

function cellColor(state: ExplorerState): maplibregl.ExpressionSpecification | string {
  const def = CELL_LAYERS.find((l) => l.id === state.layer);
  if (def) return fillExpression(def.prop, def.scale) as maplibregl.ExpressionSpecification;
  if (state.layer === "uncertainty")
    return [
      "match", ["get", "conformal_state"],
      "damage", CONFORMAL_COLORS.damage, "uncertain", CONFORMAL_COLORS.uncertain, "no_damage", CONFORMAL_COLORS.no_damage,
      NO_DATA,
    ] as maplibregl.ExpressionSpecification;
  return NEUTRAL_BUILDING;
}

export function ExplorerMap({ city, cells, imagery, state, swipe, onSelect, buildings, insets, callout }: Props) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const topMapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [pin, setPin] = useState<{ x: number; y: number } | null>(null);
  const insetsRef = useRef(insets);
  insetsRef.current = insets;
  const viewRef = useRef(state.view);
  viewRef.current = state.view;
  const cellRef = useRef(state.cell);
  cellRef.current = state.cell;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Create the main map once.
  useEffect(() => {
    let cancelled = false;
    loadBasemapStyle(LIGHT_BASEMAP_URL).then((style) => {
      if (cancelled || !ref.current) return;
      const map = new maplibregl.Map({
        container: ref.current,
        style,
        bounds: city.bbox,
        fitBoundsOptions: { padding: 40 },
        maxPitch: 70,
        attributionControl: { compact: true },
        // Keyboard: arrows pan, +/- zoom (MapLibre's built-in handler) once the map has focus.
        keyboard: true,
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }), "top-right");
      map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
      map.getCanvas().setAttribute("aria-label", t("explorer.title"));
      map.on("load", () => {
        map.addSource("cells", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addSource("labels", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addSource("microsoft", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addSource("analysed", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addSource("microsoft_area", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addSource("mmi", { type: "geojson", data: dataUrl("shakemap_mmi.geojson") });
        map.addSource("buildings", { type: "geojson", data: EMPTY });
        // Soft key light from the north-west so extruded walls read as volumes.
        map.setLight({ anchor: "map", color: "#ffffff", intensity: 0.45, position: [1.3, 300, 35] });

        map.addLayer({ id: "cells-fill", type: "fill", source: "cells", paint: { "fill-color": NO_DATA, "fill-opacity": 0.7 } });
        map.addLayer({
          id: "cells-line", type: "line", source: "cells", filter: ["==", ["get", "labelled"], true],
          paint: { "line-color": "#ffffff", "line-width": 0.8, "line-opacity": 0.9 },
        });
        map.addLayer({
          id: "cells-line-unlabelled", type: "line", source: "cells", filter: ["==", ["get", "labelled"], false],
          paint: { "line-color": "#8a909a", "line-width": 0.6, "line-opacity": 0.6, "line-dasharray": [2, 2] },
        });
        map.addLayer({
          id: "analysed", type: "line", source: "analysed",
          paint: { "line-color": "#111214", "line-width": 1.3, "line-dasharray": [3, 2], "line-opacity": 0.75 },
        });
        map.addLayer({
          id: "microsoft_area", type: "line", source: "microsoft_area",
          paint: { "line-color": MICROSOFT_COLOR, "line-width": 1.5, "line-dasharray": [1, 2] },
        });
        map.addLayer({ id: "mmi", type: "line", source: "mmi", paint: { "line-color": CONTOUR, "line-width": 1.2, "line-opacity": 0.85 } });
        map.addLayer({
          id: "mmi-label", type: "symbol", source: "mmi",
          layout: { "symbol-placement": "line", "text-field": ["concat", "MMI ", ["get", "mmi"]], "text-size": 11, "text-font": ["Noto Sans Regular"] },
          paint: { "text-color": CONTOUR, "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
        });
        // 3D: Overture footprints extruded to their height, coloured like the cell they sit in.
        map.addLayer({
          id: "buildings-3d", type: "fill-extrusion", source: "buildings", minzoom: 12,
          layout: { visibility: "none" },
          paint: {
            "fill-extrusion-color": NEUTRAL_BUILDING,
            "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 12, 0, 13.5, ["get", "height"]],
            "fill-extrusion-base": 0,
            "fill-extrusion-opacity": 0.92,
            "fill-extrusion-vertical-gradient": true,
          },
        });
        // A translucent light column over the selected cell, like a beacon.
        map.addLayer({
          id: "cells-selected-3d", type: "fill-extrusion", source: "cells", filter: ["==", ["get", "h3"], ""],
          layout: { visibility: "none" },
          paint: { "fill-extrusion-color": "#1b5fa6", "fill-extrusion-height": 140, "fill-extrusion-opacity": 0.14 },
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
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 12, 0.5, 15, 1.2],
          },
        });
        map.addLayer({
          id: "cells-selected", type: "line", source: "cells", filter: ["==", ["get", "h3"], ""],
          paint: { "line-color": ACCENT, "line-width": 3, "line-blur": 0.5 },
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
    const i = insetsRef.current;
    const padding = { top: i.top + 30, right: i.right + 30, bottom: i.bottom + 30, left: i.left + 30 };
    map.fitBounds(city.bbox, { padding, duration: 0, pitch: 0, bearing: 0 });
    // In 3D, land tilted over the city's top-scored cell (unless a cell is already selected).
    if (viewRef.current === "3d" && !cellRef.current) {
      const top = [...cells.features]
        .filter((f) => typeof f.properties.p_loco_lgbm === "number")
        .sort((a, b) => b.properties.p_loco_lgbm! - a.properties.p_loco_lgbm!)[0];
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      const target = {
        center: top ? centroid(top.geometry) : map.getCenter(),
        pitch: 60,
        bearing: -28,
        zoom: Math.max(map.getZoom() + 1, 14.6),
        padding: { top: i.top, right: i.right, bottom: i.bottom, left: i.left },
      };
      if (reduce) map.jumpTo(target);
      else map.easeTo({ ...target, duration: 1800, essential: true });
    }
  }, [ready, city, cells, imagery]);

  // 3D buildings data.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("buildings") as maplibregl.GeoJSONSource).setData(
      (buildings ? { type: "FeatureCollection", features: buildings } : EMPTY) as Parameters<maplibregl.GeoJSONSource["setData"]>[0],
    );
  }, [ready, buildings]);

  // 2D / 3D camera.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const three = state.view === "3d";
    setVisible(map, "buildings-3d", three);
    setVisible(map, "cells-selected-3d", three);
    if (state.cell && three) return; // the selected-cell effect below tilts around that cell
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const target = three
      ? { pitch: 60, bearing: -28, zoom: Math.max(map.getZoom(), 14.3) }
      : { pitch: 0, bearing: 0, zoom: map.getZoom() };
    if (reduce) map.jumpTo(target);
    else map.easeTo({ ...target, duration: 1600, essential: true });
    // Only the view switch moves the camera here; selecting a cell is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, state.view]);

  // Layer styling and visibility.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const def = CELL_LAYERS.find((l) => l.id === state.layer);
    const uncertainty = state.layer === "uncertainty";
    const swiping = state.imagery === "swipe";
    const color = cellColor(state);
    if (def || uncertainty) map.setPaintProperty("cells-fill", "fill-color", color);
    map.setPaintProperty("buildings-3d", "fill-extrusion-color", color);
    const imageOn = state.imagery !== "none";
    const three = state.view === "3d";
    // In 3D the buildings carry the colour, so the ground cells fade back.
    map.setPaintProperty("cells-fill", "fill-opacity", (def || uncertainty) && !swiping ? (three ? 0.28 : imageOn ? 0.45 : 0.72) : 0);
    setVisible(map, "cells-line", !swiping);
    setVisible(map, "cells-line-unlabelled", !swiping);
    for (const o of ["labels", "microsoft", "analysed", "mmi"] as const) setVisible(map, o, state.overlays.includes(o));
    setVisible(map, "mmi-label", state.overlays.includes("mmi"));
    setVisible(map, "microsoft_area", state.overlays.includes("microsoft"));
    setVisible(map, "img-s2_before", state.imagery === "before" || swiping);
    setVisible(map, "img-s2_after", state.imagery === "after");
    setVisible(map, "img-s1_change", state.imagery === "s1");
    map.setFilter("cells-selected", ["==", ["get", "h3"], state.cell ?? ""]);
    map.setFilter("cells-selected-3d", ["==", ["get", "h3"], state.cell ?? ""]);
  }, [ready, state, imagery]);

  // Keep the callout pinned above the selected cell as the camera moves.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !state.cell) {
      setPin(null);
      return;
    }
    const f = cells.features.find((x) => x.properties.h3 === state.cell);
    if (!f) return;
    const c = centroid(f.geometry);
    const update = () => {
      const p = map.project(c);
      setPin({ x: p.x, y: p.y });
    };
    update();
    map.on("move", update);
    return () => {
      map.off("move", update);
    };
  }, [ready, state.cell, cells]);

  // Swipe: a second, non-interactive map with the "after" image, clipped and kept in sync.
  useEffect(() => {
    const main = mapRef.current;
    if (!ready || !main || state.imagery !== "swipe" || !imagery || !topRef.current) return;
    let top: maplibregl.Map | null = null;
    let cancelled = false;
    const sync = () => top?.jumpTo({ center: main.getCenter(), zoom: main.getZoom(), bearing: main.getBearing(), pitch: main.getPitch() });
    loadBasemapStyle(LIGHT_BASEMAP_URL).then((style) => {
      if (cancelled || !topRef.current) return;
      top = new maplibregl.Map({ container: topRef.current, style, interactive: false, attributionControl: false, center: main.getCenter(), zoom: main.getZoom() });
      top.on("load", () => {
        addImageLayers(top!, city.id, imagery, ["s2_after"]);
        setVisible(top!, "img-s2_after", true);
        top!.addSource("analysed", { type: "geojson", data: dataUrl(`${city.id}/analysed.geojson`) });
        if (state.overlays.includes("analysed"))
          top!.addLayer({ id: "analysed", type: "line", source: "analysed", paint: { "line-color": "#111214", "line-width": 1.3, "line-dasharray": [3, 2] } });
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
    const i = insetsRef.current;
    const three = state.view === "3d";
    map.easeTo({
      center: b.getCenter(),
      duration: three ? 1600 : 700,
      padding: { top: i.top, right: i.right, bottom: i.bottom, left: i.left },
      ...(three ? { pitch: 60, bearing: map.getPitch() > 30 ? map.getBearing() : -28, zoom: Math.max(map.getZoom(), 15) } : {}),
    });
    // Re-run when the view changes so a 2D -> 3D switch with a selected cell tilts around it.
  }, [ready, state.cell, cells, state.view]);

  return (
    <div className="absolute inset-0">
      {/* MapLibre's CSS sets .maplibregl-map { position: relative }, so size it explicitly. */}
      <div ref={ref} className="h-full w-full" />
      {pin && callout && (
        <div className="pointer-events-none absolute z-10" style={{ left: pin.x, top: pin.y }}>
          <div className="pin -translate-x-1/2 -translate-y-1/2" aria-hidden />
          <div className="absolute bottom-4 left-0 h-14 w-px -translate-x-1/2 bg-gradient-to-t from-accent to-transparent" aria-hidden />
          <div key={state.cell} className="callout-in glass pointer-events-auto absolute bottom-[4.5rem] left-0 w-60 -translate-x-1/2 p-3 text-xs">
            {callout}
          </div>
        </div>
      )}
      {state.imagery === "swipe" && (
        <>
          <div
            ref={topRef}
            className="pointer-events-none !absolute inset-0"
            style={{ clipPath: `inset(0 0 0 ${swipe}%)` }}
            aria-hidden
          />
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-accent shadow-[0_0_8px_1px_rgba(27,95,166,0.6)]" style={{ left: `${swipe}%` }} aria-hidden />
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

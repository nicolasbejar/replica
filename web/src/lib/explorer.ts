// Pure explorer logic (no map, no DOM) so it can be unit-tested.
import { CIVIDIS, VIRIDIS, type Scale } from "./colors";
import type { CellProps, CityMeta, Feature, Index, Polygon } from "./data";
import type { Key } from "./i18n";

export type CellLayer = "score" | "mmi" | "sdi" | "s1" | "none";
export type Imagery = "none" | "before" | "after" | "swipe" | "s1";
export type Overlay = "labels" | "microsoft" | "analysed" | "mmi";

export interface LayerDef {
  id: Exclude<CellLayer, "none">;
  prop: keyof CellProps;
  scale: Scale;
  label: Key;
  digits: number;
  note?: Key;
}

// Fixed domains, identical for every city, so colours are comparable across cities.
export const CELL_LAYERS: LayerDef[] = [
  { id: "score", prop: "p_loco_lgbm", scale: { palette: CIVIDIS, domain: [0, 1] }, label: "explorer.layer.score", digits: 2, note: "legend.score.note" },
  { id: "mmi", prop: "mmi", scale: { palette: VIRIDIS, domain: [6, 8.5] }, label: "explorer.layer.mmi", digits: 1 },
  { id: "sdi", prop: "sdi", scale: { palette: VIRIDIS, domain: [0, 1] }, label: "explorer.layer.sdi", digits: 2 },
  { id: "s1", prop: "s1_vv_absz_mean", scale: { palette: VIRIDIS, domain: [0.8, 2] }, label: "explorer.layer.s1", digits: 2 },
];

export const IMAGERY: Imagery[] = ["none", "before", "after", "swipe", "s1"];
export const OVERLAYS: Overlay[] = ["labels", "microsoft", "analysed", "mmi"];
export const DEFAULT_OVERLAYS: Overlay[] = ["labels", "analysed"];

export interface ExplorerState {
  city: string;
  layer: CellLayer;
  imagery: Imagery;
  overlays: Overlay[];
  cell: string | null;
}

export function parseState(params: Record<string, string>, index: Index): ExplorerState {
  const ids = index.cities.map((c) => c.id);
  const city = ids.includes(params.city ?? "") ? params.city! : ids[0]!;
  const layers: CellLayer[] = [...CELL_LAYERS.map((l) => l.id), "none"];
  const layer = layers.includes(params.layer as CellLayer) ? (params.layer as CellLayer) : "score";
  const imagery = IMAGERY.includes(params.img as Imagery) ? (params.img as Imagery) : "none";
  const overlays =
    params.ov === undefined
      ? DEFAULT_OVERLAYS
      : (params.ov.split(",").filter((o) => OVERLAYS.includes(o as Overlay)) as Overlay[]);
  const cell = params.cell && /^[0-9a-f]{15}$/.test(params.cell) ? params.cell : null;
  return { city, layer, imagery, overlays, cell };
}

export function toParams(s: ExplorerState): Record<string, string> {
  const p: Record<string, string> = { city: s.city, layer: s.layer, ov: s.overlays.join(",") };
  if (s.imagery !== "none") p.img = s.imagery;
  if (s.cell) p.cell = s.cell;
  return p;
}

export function overlayAvailable(o: Overlay, city: CityMeta): boolean {
  if (o === "microsoft") return city.layers.includes("microsoft");
  return true;
}

/** Cells sorted by damage score, highest first; cells without a score are left out. */
export function orderByScore(cells: Feature<Polygon, CellProps>[]): string[] {
  return cells
    .filter((f) => typeof f.properties.p_loco_lgbm === "number")
    .sort((a, b) => b.properties.p_loco_lgbm! - a.properties.p_loco_lgbm! || a.properties.h3.localeCompare(b.properties.h3))
    .map((f) => f.properties.h3);
}

/** Next/previous id in `order` relative to `current` (wraps around). */
export function step(order: string[], current: string | null, dir: 1 | -1): string | null {
  if (order.length === 0) return null;
  const i = current ? order.indexOf(current) : -1;
  if (i === -1) return dir === 1 ? order[0]! : order[order.length - 1]!;
  return order[(i + dir + order.length) % order.length]!;
}

export function centroid(poly: Polygon): [number, number] {
  const ring = poly.coordinates[0]!.slice(0, -1);
  const x = ring.reduce((s, c) => s + c[0]!, 0) / ring.length;
  const y = ring.reduce((s, c) => s + c[1]!, 0) / ring.length;
  return [x, y];
}

/** Which public sources actually contributed data to this cell (ids match index.sources). */
export function cellSources(p: CellProps): string[] {
  const s = ["usgs", "overture", "s1"];
  if (p.frac_analysed > 0) s.unshift("cems");
  if ((p.s2_valid_frac ?? 0) > 0) s.push("s2");
  if ((p.ms_frac_valid ?? 0) > 0) s.push("microsoft");
  if (p.sdi !== null) s.push("dane");
  return s;
}

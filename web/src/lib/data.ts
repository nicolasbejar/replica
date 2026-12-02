// Typed access to the pipeline outputs in /public/data. The site never invents numbers:
// everything rendered comes from these files, and the guards below reject files that do not
// match the contract (tested against the real outputs in data.contract.test.ts).

export type Lang = "en" | "es";
export type Localized = Record<Lang, string>;
export interface Interval {
  value: number;
  ci95: [number, number];
}

export interface CityMeta {
  id: string;
  name: string;
  department: string;
  bbox: [number, number, number, number];
  n_cells: number;
  n_labelled: number;
  n_graded_buildings: number;
  n_destroyed: number;
  n_damaged: number;
  n_possibly_damaged: number;
  n_buildings_analysed: number;
  sdi_median: number;
  n_buildings3d: number;
  n_buildings3d_height_known: number;
  loco_auc_confirmed: Interval;
  layers: string[];
}

export interface Source {
  id: string;
  name: string;
  provider: string;
  license: string;
  url: string;
  role: Localized;
}

export interface Index {
  meta: { disclaimer: string; generated_utc: string; pipeline_commit: string; attribution: string[] };
  event: {
    usgs_id: string;
    time_utc: string;
    epicenter: [number, number];
    magnitude: number | null;
    mag_type: string | null;
    depth_km: number | null;
    place: string | null;
    pager_alert: string | null;
    shakemap_version: number;
  };
  headline: {
    graded_buildings: number;
    labelled_cells: number;
    n_cities: number;
    loco_macro_auc_confirmed: Interval;
    capture_top20?: {
      model_expected_count: number;
      baseline_exposure_buildings: number;
      baseline_shaking_mmi: number;
      oracle_true_count: number;
      share_of_cells: number;
      worst_city: string;
      worst_value: number;
    } | null;
  };
  cities: CityMeta[];
  sources: Source[];
  score_note: Localized;
  calibration_note?: Localized;
}

/** Properties of one H3 cell as exported by pipeline/export.py (nullable where data is missing). */
export interface CellProps {
  h3: string;
  city: string;
  labelled: boolean;
  frac_analysed: number;
  y_any: number;
  y_confirmed: number;
  n_buildings: number | null;
  n_buildings_analysed: number;
  n_possibly_damaged: number;
  n_damaged: number;
  n_destroyed: number;
  built_fraction: number | null;
  mmi: number | null;
  pga_pctg: number | null;
  mmi_std: number | null;
  sdi: number | null;
  persons_2018: number | null;
  ms_frac_valid: number | null;
  ms_n_buildings: number | null;
  ms_n_damaged: number | null;
  ms_y: number | null;
  s1_vv_lr_mean: number | null;
  s1_vv_absz_mean: number | null;
  s1_vh_absz_mean: number | null;
  s2_d_bright_mean: number | null;
  s2_valid_frac: number | null;
  p_loco_lgbm: number | null;
  p_loco_lgbm_confirmed: number | null;
  // Milestone 4 (absent in older outputs).
  p_cal?: number | null;
  conformal_state?: ConformalState | null;
  count_pred?: number | null;
  count_lo?: number | null;
  count_hi?: number | null;
}

export type ConformalState = "damage" | "uncertain" | "no_damage" | "empty";

export interface Driver {
  feature: string;
  shap: number;
  value: number | null;
}
export interface Drivers {
  disclaimer: string;
  units: string;
  cells: Record<string, Driver[]>;
}

export interface MetricCI {
  value: number | null;
  ci95: [number | null, number | null];
}
export type GroupMetrics = Record<string, MetricCI>;
export interface ReliabilityPoint {
  bin_lo: number;
  bin_hi: number;
  n: number;
  mean_predicted: number;
  observed: number;
  observed_ci95: [number, number];
}
export interface M4Metrics {
  label: string;
  confidence: number;
  threshold: number;
  overall: GroupMetrics;
  audit: Record<"city" | "sdi_within" | "sdi_global", Record<string, GroupMetrics>>;
  reliability: { calibrated: ReliabilityPoint[]; uncalibrated: ReliabilityPoint[]; by_city: Record<string, ReliabilityPoint[]> };
  conformal_sweep: { confidence: number; coverage: number; decisive_share: number; both_share: number; empty_share: number }[];
  prioritization: {
    share_of_cells: number;
    random_expectation: number;
    per_city: Record<string, Record<string, MetricCI>>;
    macro: Record<string, number>;
  };
  counts: Record<string, { graded: number; predicted: number }>;
  notes: Record<string, string>;
}
export interface MulticityMetrics {
  cities: Record<string, { n_labelled: number; n_positive_any: number; n_positive_confirmed: number; sdi_median: number; s2_valid_frac_mean: number }>;
  labels: Record<"y_any" | "y_confirmed", {
    loco: Record<string, { macro_auc: MetricCI; per_city: Record<string, { auc: MetricCI; n: number; n_positive: number }> }>;
    pooled_block_cv: Record<string, { macro_auc: MetricCI }>;
    loco_differences: Record<string, MetricCI>;
    label_filtering: {
      n_disagreeing_cells: number;
      n_training_cells_with_microsoft_coverage: number;
      macro_auc: Record<string, MetricCI | { n: number; min: number; max: number; mean: number; share_ge_filtered: number }>;
      differences: Record<string, MetricCI>;
    };
  }>;
}

export interface Feature<G, P> {
  type: "Feature";
  id?: string | number;
  geometry: G;
  properties: P;
}
export interface FeatureCollection<G, P> {
  type: "FeatureCollection";
  metadata: { disclaimer: string; [k: string]: unknown };
  features: Feature<G, P>[];
}
export type Polygon = { type: "Polygon"; coordinates: number[][][] };
export type Point = { type: "Point"; coordinates: [number, number] };
export type CellCollection = FeatureCollection<Polygon, CellProps>;
export type LabelCollection = FeatureCollection<Point, { grade: Grade; product: string }>;
export type Grade = "Possibly damaged" | "Damaged" | "Destroyed";

export interface Imagery {
  disclaimer: string;
  bounds: [number, number, number, number];
  s2?: { before_scenes: string[]; after_scenes: string[] };
  s1?: { clip_db: number; palette: string[]; orbits: number };
}

export const REQUIRED_CELL_KEYS: (keyof CellProps)[] = [
  "h3", "city", "labelled", "y_any", "y_confirmed", "n_buildings_analysed",
  "n_possibly_damaged", "n_damaged", "n_destroyed", "mmi", "sdi", "p_loco_lgbm",
];

export function dataUrl(path: string): string {
  return `${import.meta.env.BASE_URL}data/${path}`;
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Data contract: ${msg}`);
}

export function checkIndex(x: unknown): Index {
  const d = x as Index;
  assert(d && typeof d === "object", "index is not an object");
  assert(/Not for operational use/.test(d.meta?.disclaimer ?? ""), "index lacks disclaimer");
  assert(Array.isArray(d.cities) && d.cities.length > 0, "index has no cities");
  assert(Array.isArray(d.sources) && d.sources.length > 0, "index has no sources");
  for (const c of d.cities) {
    assert(typeof c.id === "string" && c.bbox.length === 4, `bad city ${String(c.id)}`);
    assert(c.layers.includes("cells"), `city ${c.id} has no cells layer`);
  }
  return d;
}

export function checkCells(x: unknown): CellCollection {
  const d = x as CellCollection;
  assert(d?.type === "FeatureCollection", "cells is not a FeatureCollection");
  assert(/Not for operational use/.test(d.metadata?.disclaimer ?? ""), "cells lack disclaimer");
  for (const f of d.features) {
    for (const k of REQUIRED_CELL_KEYS) assert(k in f.properties, `cell missing ${k}`);
    const p = f.properties.p_loco_lgbm;
    assert(p === null || (p >= 0 && p <= 1), `score out of range in ${f.properties.h3}`);
  }
  return d;
}

const cache = new Map<string, Promise<unknown>>();

export function fetchJson<T>(path: string, check?: (x: unknown) => T): Promise<T> {
  if (!cache.has(path)) {
    cache.set(
      path,
      fetch(dataUrl(path)).then((r) => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
        return r.json();
      }),
    );
  }
  return cache.get(path)!.then((x) => (check ? check(x) : (x as T)));
}

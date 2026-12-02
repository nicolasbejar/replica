// Contract tests: the UI's expectations checked against the REAL pipeline outputs in
// public/data. If the pipeline changes a field the UI relies on, these fail in CI.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkBuildings, decodeBuildings, defaultHeightShare } from "./buildings";
import { checkCells, checkIndex, type Imagery, type Index } from "./data";
import type { Key } from "./i18n";
import { DICTS } from "./i18n";

const DATA = join(__dirname, "../../public/data");
const read = (p: string): unknown => JSON.parse(readFileSync(join(DATA, p), "utf8"));
const index: Index = checkIndex(read("index.json"));

describe("index.json", () => {
  it("passes the contract and carries the disclaimer", () => {
    expect(index.meta.disclaimer).toMatch(/Not for operational use/);
    expect(index.cities.length).toBe(index.headline.n_cities);
  });
  it("headline numbers equal the sums over cities", () => {
    expect(index.cities.reduce((s, c) => s + c.n_graded_buildings, 0)).toBe(index.headline.graded_buildings);
    expect(index.cities.reduce((s, c) => s + c.n_labelled, 0)).toBe(index.headline.labelled_cells);
  });
  it("every source has a licence, a URL and a role in both languages", () => {
    for (const s of index.sources) {
      expect(s.license.length).toBeGreaterThan(0);
      expect(s.url).toMatch(/^https:\/\//);
      expect(s.role.en && s.role.es).toBeTruthy();
    }
  });
  it("every grade in the data has a translation", () => {
    for (const g of ["Destroyed", "Damaged", "Possibly damaged"]) expect(DICTS.es[`grade.${g}` as Key]).toBeTruthy();
  });
});

describe.each(index.cities.map((c) => [c.id, c] as const))("city %s", (id, city) => {
  it("has every file its layers promise", () => {
    const files = ["cells.geojson", "labels.geojson", "analysed.geojson"];
    if (city.layers.includes("microsoft")) files.push("microsoft.geojson", "microsoft_area.geojson");
    if (city.layers.includes("imagery")) files.push("imagery.json", "s2_before.webp", "s2_after.webp", "s1_change.webp");
    for (const f of files) expect(existsSync(join(DATA, id, f)), f).toBe(true);
  });
  it("cells pass the contract and match the index counts", () => {
    const cells = checkCells(read(`${id}/cells.geojson`));
    expect(city.n_destroyed + city.n_damaged + city.n_possibly_damaged).toBe(city.n_graded_buildings);
    expect(cells.features.length).toBe(city.n_cells);
    expect(cells.features.filter((f) => f.properties.labelled).length).toBe(city.n_labelled);
    const scored = cells.features.filter((f) => f.properties.p_loco_lgbm !== null).length;
    expect(scored).toBe(cells.features.length); // every cell gets an out-of-city score
  });
  it("graded points in labels.geojson are all inside the cell counts", () => {
    const labels = read(`${id}/labels.geojson`) as { features: unknown[] };
    expect(labels.features.length).toBeGreaterThanOrEqual(city.n_graded_buildings);
  });
  it("3D buildings decode inside the city box and sit in exported cells", () => {
    if (!city.layers.includes("buildings3d")) return;
    const file = checkBuildings(read(`${id}/buildings3d.json`));
    const cells = checkCells(read(`${id}/cells.geojson`));
    const props = new Map(cells.features.map((f) => [f.properties.h3, f.properties]));
    const feats = decodeBuildings(file, props);
    expect(feats.length).toBe(file.metadata.n_buildings);
    const s = file.metadata.height_sources;
    expect(s.measured + s.floors + s.default).toBe(feats.length);
    expect(defaultHeightShare(file)).toBeGreaterThanOrEqual(0);
    const [w, so, e, n] = city.bbox;
    for (const f of feats.slice(0, 2000)) {
      expect(props.has(f.properties.h3)).toBe(true);
      expect(f.properties.height).toBeGreaterThanOrEqual(2);
      const [x, y] = f.geometry.coordinates[0]![0]!;
      expect(x!).toBeGreaterThan(w - 0.01);
      expect(x!).toBeLessThan(e + 0.01);
      expect(y!).toBeGreaterThan(so - 0.01);
      expect(y!).toBeLessThan(n + 0.01);
    }
  });
  it("imagery bounds are a valid lon/lat box around the cells", () => {
    if (!city.layers.includes("imagery")) return;
    const im = read(`${id}/imagery.json`) as Imagery;
    const [w, s, e, n] = im.bounds;
    expect(w).toBeLessThan(e);
    expect(s).toBeLessThan(n);
    expect(w).toBeLessThanOrEqual(city.bbox[0] + 0.01);
    expect(e).toBeGreaterThanOrEqual(city.bbox[2] - 0.01);
  });
});

describe("Milestone 4 outputs", () => {
  const m4 = (read("m4/metrics.json") as { metrics: import("./data").M4Metrics }).metrics;
  it("cover every city and carry the disclaimer", () => {
    expect(JSON.stringify(read("m4/metrics.json"))).toMatch(/Not for operational use/);
    expect(Object.keys(m4.audit.city).sort()).toEqual(index.cities.map((c) => c.id).sort());
  });
  it("every cell has a calibrated probability, a conformal state and an ordered count interval", () => {
    for (const c of index.cities) {
      const cells = checkCells(read(`${c.id}/cells.geojson`));
      for (const f of cells.features) {
        const p = f.properties;
        expect(p.p_cal).toBeGreaterThanOrEqual(0);
        expect(p.p_cal).toBeLessThanOrEqual(1);
        expect(["damage", "uncertain", "no_damage", "empty"]).toContain(p.conformal_state);
        expect(p.count_lo!).toBeLessThanOrEqual(p.count_hi! + 1e-9);
        expect(p.count_pred!).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it("drivers exist for every cell and name only features the UI can translate", () => {
    for (const c of index.cities) {
      const d = read(`${c.id}/drivers.json`) as import("./data").Drivers;
      const cells = checkCells(read(`${c.id}/cells.geojson`));
      expect(Object.keys(d.cells).length).toBe(cells.features.length);
      for (const ds of Object.values(d.cells))
        for (const x of ds) expect(DICTS.en[`feat.${x.feature}` as Key], x.feature).toBeTruthy();
    }
  });
  it("the directions stated in the limitations text still hold", () => {
    // methods.lim2 says calibration is too high in Cali and too low in Pereira and Buenaventura.
    const gap = (c: string) => m4.audit.city[c]!.calibration_in_the_large!.value!;
    expect(gap("cali")).toBeGreaterThan(0);
    expect(gap("pereira")).toBeLessThan(0);
    expect(gap("buenaventura")).toBeLessThan(0);
  });
  it("the prioritization warning names the city where the ranking does worst", () => {
    const pc = m4.prioritization.per_city;
    const worst = Object.entries(pc).sort((a, b) => a[1].model_expected_count!.value! - b[1].model_expected_count!.value!)[0]![0];
    expect(worst).toBe("buenaventura"); // also stated in README and prio.intervalNote
  });
});

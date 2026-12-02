import { describe, expect, it } from "vitest";
import { BLUES, CIVIDIS, NO_DATA, PLASMA, VIRIDIS, colorAt, fillExpression, luminance } from "./colors";
import type { CellProps, Feature, Index, Polygon } from "./data";
import { CELL_LAYERS, DEFAULT_OVERLAYS, cellSources, centroid, orderByScore, parseState, step, toParams } from "./explorer";
import { fmt, fmtInterval, fmtProb, mmiRoman, rankOf } from "./format";
import { DICTS, translate } from "./i18n";
import { parseHash, toHash } from "./router";

describe("colour scales", () => {
  it.each([["cividis", CIVIDIS], ["viridis", VIRIDIS], ["plasma", PLASMA], ["blues (reversed)", [...BLUES].reverse()]])("%s gets brighter monotonically", (_, pal) => {
    const lum = pal.map(luminance);
    for (let i = 1; i < lum.length; i++) expect(lum[i]!).toBeGreaterThan(lum[i - 1]!);
  });
  it("maps endpoints, clamps outside the domain and greys out missing values", () => {
    const s = { palette: CIVIDIS, domain: [0, 1] as [number, number] };
    expect(colorAt(s, 0)).toBe(CIVIDIS[0]);
    expect(colorAt(s, 1)).toBe(CIVIDIS[CIVIDIS.length - 1]);
    expect(colorAt(s, -5)).toBe(CIVIDIS[0]);
    expect(colorAt(s, 5)).toBe(CIVIDIS[CIVIDIS.length - 1]);
    expect(colorAt(s, null)).toBe(NO_DATA);
    expect(colorAt(s, Number.NaN)).toBe(NO_DATA);
  });
  it("builds a MapLibre expression that handles missing values", () => {
    const e = fillExpression("p", { palette: CIVIDIS, domain: [0, 1] });
    expect(e[0]).toBe("case");
    expect(e[e.length - 1]).toBe(NO_DATA);
  });
});

describe("translations", () => {
  it("Spanish and English have exactly the same keys, none empty", () => {
    expect(Object.keys(DICTS.es).sort()).toEqual(Object.keys(DICTS.en).sort());
    for (const lang of ["en", "es"] as const)
      for (const [k, v] of Object.entries(DICTS[lang])) expect(v.trim(), `${lang}:${k}`).not.toBe("");
  });
  it("uses the same placeholders in both languages", () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of Object.keys(DICTS.en) as (keyof typeof DICTS.en)[]) expect(ph(DICTS.es[k]), k).toBe(ph(DICTS.en[k]));
  });
  it("always shows the research-prototype disclaimer", () => {
    expect(translate("en", "banner.prototype")).toMatch(/not for operational use/i);
    expect(translate("es", "banner.prototype")).toMatch(/no apto para uso operativo/i);
  });
  it("interpolates variables", () => {
    expect(translate("en", "cell.scoreRank", { rank: 2, of: 10, city: "Cali" })).toBe("rank 2 of 10 in Cali");
  });
  it("never calls the score a probability", () => {
    for (const lang of ["en", "es"] as const) {
      expect(translate(lang, "explorer.layer.score")).not.toMatch(/probab/i);
      expect(translate(lang, "cell.score")).not.toMatch(/probab/i);
    }
  });
});

describe("router", () => {
  it("round-trips routes", () => {
    const r = { page: "explorer" as const, params: { city: "cali", layer: "mmi" } };
    expect(parseHash(toHash(r))).toEqual(r);
    expect(parseHash("#/")).toEqual({ page: "landing", params: {} });
    expect(parseHash("#/unknown")).toEqual({ page: "landing", params: {} });
    expect(toHash({ page: "methods", params: {} })).toBe("#/methods");
  });
});

describe("formatting", () => {
  it("formats numbers per language and handles missing values", () => {
    expect(fmt(0.5, 2, "en")).toBe("0.50");
    expect(fmt(0.5, 2, "es")).toBe("0,50");
    expect(fmt(null)).toBe("—");
    expect(fmtInterval({ value: 0.69, ci95: [0.6, 0.76] })).toBe("0.69 [0.60–0.76]");
  });
  it("ranks descending and ignores nulls", () => {
    expect(rankOf(0.9, [0.1, 0.9, null, 0.5])).toEqual({ rank: 1, of: 3 });
    expect(rankOf(0.1, [0.1, 0.9, null, 0.5])).toEqual({ rank: 3, of: 3 });
    expect(rankOf(null, [0.1])).toBeNull();
  });
  it("never prints a probability as certainty", () => {
    expect(fmtProb(1)).toBe("> 0.99");
    expect(fmtProb(0)).toBe("< 0.01");
    expect(fmtProb(0.5, "es")).toBe("0,50");
  });
  it("writes MMI as Roman numerals", () => {
    expect(mmiRoman(8.2)).toBe("VIII");
    expect(mmiRoman(7.5)).toBe("VIII");
    expect(mmiRoman(null)).toBe("—");
  });
});

const sq = (x: number): Polygon => ({ type: "Polygon", coordinates: [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 1], [x, 0]]] });
const cell = (h3: string, p: number | null, extra: Partial<CellProps> = {}): Feature<Polygon, CellProps> => ({
  type: "Feature",
  geometry: sq(0),
  properties: { h3, p_loco_lgbm: p, frac_analysed: 1, s2_valid_frac: 1, ms_frac_valid: 0, sdi: 0.1, ...extra } as CellProps,
});

describe("explorer logic", () => {
  const index = { cities: [{ id: "pereira" }, { id: "cali" }] } as unknown as Index;
  it("falls back to safe defaults for bad URL parameters", () => {
    const s = parseState({ city: "atlantis", layer: "nope", img: "x", cell: "not-a-cell" }, index);
    expect(s).toEqual({ city: "pereira", layer: "score", imagery: "none", overlays: DEFAULT_OVERLAYS, cell: null, view: "2d" });
  });
  it("round-trips state through URL parameters", () => {
    const s = { city: "cali", layer: "mmi" as const, imagery: "swipe" as const, overlays: ["labels" as const], cell: "8966e643453ffff", view: "3d" as const };
    expect(parseState(toParams(s), index)).toEqual(s);
  });
  it("orders cells by score and skips unscored ones", () => {
    const order = orderByScore([cell("a", 0.2), cell("b", 0.9), cell("c", null), cell("d", 0.5)]);
    expect(order).toEqual(["b", "d", "a"]);
    expect(step(order, null, 1)).toBe("b");
    expect(step(order, "a", 1)).toBe("b");
    expect(step(order, "b", -1)).toBe("a");
    expect(step([], null, 1)).toBeNull();
  });
  it("lists only sources that contributed to a cell", () => {
    expect(cellSources(cell("x", 0.5).properties)).toEqual(["cems", "usgs", "overture", "s1", "s2", "dane"]);
    expect(cellSources(cell("y", 0.5, { frac_analysed: 0, s2_valid_frac: 0, ms_frac_valid: 0.5, sdi: null }).properties)).toEqual([
      "usgs", "overture", "s1", "microsoft",
    ]);
  });
  it("computes polygon centroids", () => {
    expect(centroid(sq(2))).toEqual([2.5, 0.5]);
  });
  it("every cell layer has a fixed domain and a colour-blind-safe palette", () => {
    for (const l of CELL_LAYERS) {
      expect(l.scale.domain[1]).toBeGreaterThan(l.scale.domain[0]);
      expect([BLUES, CIVIDIS]).toContain(l.scale.palette);
    }
  });
});

import { priorityFactor, priorityRows, toCsv } from "./explorer";

describe("prioritization", () => {
  const p = (h3: string, count: number, sdi: number | null, lo = 0, hi = 10) =>
    ({ city: "x", props: { h3, count_pred: count, count_lo: lo, count_hi: hi, sdi, labelled: true,
      n_possibly_damaged: 0, n_damaged: 1, n_destroyed: 0, conformal_state: "uncertain" } as unknown as CellProps });
  it("weights expected damage by (1 + w·SDI), with no boost when SDI is unknown", () => {
    expect(priorityFactor(0.5, 2)).toBe(2);
    expect(priorityFactor(null, 2)).toBe(1);
    expect(priorityFactor(0.5, 0)).toBe(1);
  });
  it("w = 0 ranks by expected damage; w > 0 can promote deprived cells", () => {
    const cells = [p("a", 3, 0), p("b", 2, 1)];
    expect(priorityRows(cells, 0).map((r) => r.h3)).toEqual(["a", "b"]);
    expect(priorityRows(cells, 1).map((r) => r.h3)).toEqual(["b", "a"]); // 2×2 = 4 > 3
    const r = priorityRows(cells, 1)[0]!;
    expect([r.rank, r.priority, r.lo, r.hi]).toEqual([1, 4, 0, 20]); // interval scales with the weight
  });
  it("skips cells without a count prediction", () => {
    const bad = { city: "x", props: { h3: "z", count_pred: null } as unknown as CellProps };
    expect(priorityRows([bad, p("a", 1, 0)], 1).map((r) => r.h3)).toEqual(["a"]);
  });
  it("writes a CSV with the disclaimer, a header and escaped values", () => {
    const csv = toCsv(priorityRows([p("a", 1.23456, 0.2)], 1), 1, "Research prototype — not for operational use.");
    const lines = csv.trim().split("\n");
    expect(lines[0]).toMatch(/^# Research prototype/);
    expect(lines[1]!.split(",")[0]).toBe("rank");
    expect(lines[2]).toBe("1,x,a,1.481,0.000,12.000,1.235,0.200,uncertain,true,1,1.0");
  });
});

describe("home sections", () => {
  it("treats every page but the explorer as a section of the home page", async () => {
    const { isHomeSection, sectionId, parseHash } = await import("./router");
    expect(isHomeSection("explorer")).toBe(false);
    for (const p of ["landing", "priorities", "validation", "methods"] as const) expect(isHomeSection(p)).toBe(true);
    expect(sectionId("landing")).toBe("overview");
    expect(parseHash("#/v1").page).toBe("landing");
  });
});

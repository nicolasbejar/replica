// Decoder for the pipeline's compact 3D building file (`<city>/buildings3d.json`).
// Pure functions, so they are unit-tested against the real data files.
import type { CellProps, Feature, Polygon } from "./data";

export interface Buildings3dFile {
  metadata: {
    n_buildings: number;
    height_sources: { measured: number; floors: number; default: number };
    floor_height_m: number;
    default_height_m: number;
    coord_scale: number;
    origin: [number, number];
    source: string;
  };
  cells: string[];
  buildings: number[][];
}

export interface BuildingProps {
  h3: string;
  height: number;
  /** 0 measured, 1 from floor count, 2 one-storey default */
  hsrc: number;
  [k: string]: unknown;
}

export function checkBuildings(x: unknown): Buildings3dFile {
  const f = x as Buildings3dFile;
  if (!f || !Array.isArray(f.cells) || !Array.isArray(f.buildings) || !f.metadata?.origin)
    throw new Error("buildings3d.json: unexpected format");
  return f;
}

/**
 * Turns the quantized rows into GeoJSON polygons. Each building also carries the properties of
 * the H3 cell it sits in, so the map can colour buildings with the same expression as cells.
 */
export function decodeBuildings(file: Buildings3dFile, cellProps: Map<string, CellProps>): Feature<Polygon, BuildingProps>[] {
  const { origin, coord_scale: k } = file.metadata;
  const out: Feature<Polygon, BuildingProps>[] = [];
  for (const row of file.buildings) {
    const [ci, hdm, hsrc, x0, y0, ...deltas] = row as [number, number, number, number, number, ...number[]];
    let x = x0;
    let y = y0;
    const ring: number[][] = [[origin[0] + x * k, origin[1] + y * k]];
    for (let i = 0; i + 1 < deltas.length; i += 2) {
      x += deltas[i]!;
      y += deltas[i + 1]!;
      ring.push([origin[0] + x * k, origin[1] + y * k]);
    }
    ring.push(ring[0]!);
    const h3 = file.cells[ci]!;
    out.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [ring] },
      properties: { ...(cellProps.get(h3) ?? {}), h3, height: hdm / 10, hsrc },
    });
  }
  return out;
}

/** Share of buildings whose height is the one-storey default (no Overture height or floors). */
export function defaultHeightShare(file: Buildings3dFile): number {
  const s = file.metadata.height_sources;
  const n = s.measured + s.floors + s.default;
  return n ? s.default / n : 0;
}

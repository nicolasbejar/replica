// Basemap: OpenFreeMap's dark style (OpenStreetMap data, no API key). If it fails to load
// (offline, blocked), the map falls back to a plain background so data layers still render.
export const BASEMAP_URL = "https://tiles.openfreemap.org/styles/dark";

export const FALLBACK_STYLE = {
  version: 8 as const,
  sources: {},
  layers: [{ id: "background", type: "background" as const, paint: { "background-color": "#0b1020" } }],
};

export async function loadBasemapStyle(): Promise<string | typeof FALLBACK_STYLE> {
  try {
    const r = await fetch(BASEMAP_URL, { method: "GET" });
    if (r.ok) return BASEMAP_URL;
  } catch {
    /* fall through */
  }
  return FALLBACK_STYLE;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

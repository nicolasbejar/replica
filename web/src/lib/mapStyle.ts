// Basemaps: OpenFreeMap (OpenStreetMap data, no API key): "dark" for the Damage Map, "positron"
// (light) for the home page. If a style fails to load (offline, blocked), the map falls back to
// a plain background so data layers still render.
export const BASEMAP_URL = "https://tiles.openfreemap.org/styles/dark";
export const LIGHT_BASEMAP_URL = "https://tiles.openfreemap.org/styles/positron";

export const FALLBACK_STYLE = {
  version: 8 as const,
  sources: {},
  layers: [{ id: "background", type: "background" as const, paint: { "background-color": "#eef1f4" } }],
};

export async function loadBasemapStyle(url: string = BASEMAP_URL): Promise<string | typeof FALLBACK_STYLE> {
  try {
    const r = await fetch(url, { method: "GET" });
    if (r.ok) return url;
  } catch {
    /* fall through */
  }
  return FALLBACK_STYLE;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

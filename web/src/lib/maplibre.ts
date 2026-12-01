// MapLibre GL 6 is ESM-only and parses tiles in a separate worker module. Bundlers do not see
// that file, so we let Vite copy it as an asset (`?url`) and tell MapLibre where it lives before
// any map is created. Every component imports MapLibre from here, never from "maplibre-gl".
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

maplibregl.setWorkerUrl(workerUrl);

export { maplibregl };

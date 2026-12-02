"""Static layers for the website (Milestone 3).

Everything the site displays is written here or in `export.py`: map layers, imagery, the city
index and the headline numbers. The browser never computes a statistic of its own.
"""

from __future__ import annotations

import json
import logging
from datetime import timedelta
from pathlib import Path
from typing import Any

import geopandas as gpd
import numpy as np
from rasterio.transform import from_bounds

from . import sources
from .config import city_config, get_paths, load_config
from .export import DISCLAIMER, _clean, _meta
from .grid import assign_lonlat

log = logging.getLogger(__name__)

# ColorBrewer PuOr (colour-blind safe, diverging): backscatter loss -> orange/brown, gain -> purple.
PUOR = [
    "#7f3b08",
    "#b35806",
    "#e08214",
    "#fdb863",
    "#fee0b6",
    "#f7f7f7",
    "#d8daeb",
    "#b2abd2",
    "#8073ac",
    "#542788",
    "#2d004b",
]
S1_CLIP_DB = 4.0
IMAGE_RES_DEG = 0.0001  # ~11 m; matches the 10 m sources without inventing detail

SOURCES = [
    {
        "id": "usgs",
        "name": "USGS ShakeMap us6000tjl2 (v11)",
        "provider": "U.S. Geological Survey",
        "license": "Public domain (acknowledgement requested)",
        "url": "https://earthquake.usgs.gov/earthquakes/eventpage/us6000tjl2/shakemap",
        "role": {
            "en": "Shaking intensity (MMI, PGA) and its uncertainty",
            "es": "Intensidad del sacudimiento (MMI, PGA) y su incertidumbre",
        },
    },
    {
        "id": "cems",
        "name": "Copernicus EMS Rapid Mapping EMSR916",
        "provider": "European Union, Copernicus Emergency Management Service",
        "license": "CEMS On-Demand Mapping terms (free reproduction and adaptation, with attribution)",
        "url": "https://mapping.emergency.copernicus.eu/activations/EMSR916/",
        "role": {
            "en": "Building damage grading used as labels and for validation",
            "es": "Clasificación de daño en edificaciones usada como etiquetas y para validación",
        },
    },
    {
        "id": "microsoft",
        "name": "Predicted Building Damage: Colombia Earthquake 2026",
        "provider": "Microsoft AI for Good Lab, via Microsoft Planetary Computer",
        "license": "CC BY 4.0",
        "url": "https://planetarycomputer.microsoft.com/dataset/predicted-damage-colombia-2026",
        "role": {
            "en": "Baseline to compare against and second (noisy) label; Cali and Pereira only",
            "es": "Línea base de comparación y segunda etiqueta (ruidosa); solo Cali y Pereira",
        },
    },
    {
        "id": "s1",
        "name": "Sentinel-1 RTC",
        "provider": "Copernicus Sentinel data, processed via Microsoft Planetary Computer",
        "license": "Copernicus Sentinel data terms; collection CC BY 4.0",
        "url": "https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc",
        "role": {
            "en": "Radar backscatter change before vs after the event",
            "es": "Cambio de retrodispersión de radar antes y después del evento",
        },
    },
    {
        "id": "s2",
        "name": "Sentinel-2 L2A",
        "provider": "Copernicus Sentinel data, via Microsoft Planetary Computer",
        "license": "Copernicus Sentinel data terms (free and open)",
        "url": "https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a",
        "role": {
            "en": "Cloud-free optical change and the before/after images",
            "es": "Cambio óptico sin nubes e imágenes de antes y después",
        },
    },
    {
        "id": "overture",
        "name": "Overture Maps Buildings (release 2026-10-21.0)",
        "provider": "Overture Maps Foundation (OpenStreetMap, Microsoft, Google and others)",
        "license": "ODbL",
        "url": "https://docs.overturemaps.org/attribution/",
        "role": {
            "en": "Building footprints: exposure and the denominator of every label",
            "es": "Huellas de edificaciones: exposición y denominador de cada etiqueta",
        },
    },
    {
        "id": "dane",
        "name": "DANE CNPV 2018 census blocks, via Mestre Carrillo et al.",
        "provider": "DANE; Zenodo doi:10.5281/zenodo.22015938",
        "license": "CC BY 4.0 (documentation), ODbL (Overture-derived data); DANE terms apply",
        "url": "https://zenodo.org/records/22015938",
        "role": {
            "en": "Service Deprivation Index for vulnerability and the fairness audit",
            "es": "Índice de Privación de Servicios para vulnerabilidad y la auditoría de equidad",
        },
    },
    {
        "id": "basemap",
        "name": "OpenFreeMap basemap",
        "provider": "OpenFreeMap, OpenMapTiles, OpenStreetMap contributors",
        "license": "ODbL (data); styles BSD/CC BY",
        "url": "https://openfreemap.org/",
        "role": {"en": "Background map only", "es": "Solo mapa de fondo"},
    },
]


def _fc(features: list[dict[str, Any]], **meta: Any) -> dict[str, Any]:
    return {"type": "FeatureCollection", "metadata": {"disclaimer": DISCLAIMER, **meta}, "features": features}


def _round_geom(geom: dict[str, Any], nd: int = 6) -> dict[str, Any]:
    def r(c: Any) -> Any:
        if isinstance(c, (list, tuple)) and c and isinstance(c[0], (int, float)):
            return [round(float(c[0]), nd), round(float(c[1]), nd)]
        return [r(x) for x in c]

    return {"type": geom["type"], "coordinates": r(geom["coordinates"])}


def _write(path: Path, obj: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":"), default=_clean, allow_nan=False))


# --------------------------------------------------------------------------- vector layers


def export_labels(city: str) -> None:
    cems = sources.load_cems(city)
    out = get_paths().web / city
    feats = [
        {
            "type": "Feature",
            "geometry": _round_geom(r.geometry.__geo_interface__),
            "properties": {"grade": r["damage_gra"], "product": r["product"]},
        }
        for _, r in cems.damage.iterrows()
    ]
    _write(
        out / "labels.geojson",
        _fc(feats, source="Copernicus Emergency Management Service (© 2026 European Union), EMSR916"),
    )
    area = gpd.GeoSeries([cems.analysed], crs="EPSG:4326").simplify(0.00002)
    _write(
        out / "analysed.geojson",
        _fc(
            [
                {
                    "type": "Feature",
                    "properties": {"products": cems.products},
                    "geometry": _round_geom(area.iloc[0].__geo_interface__),
                }
            ]
        ),
    )


def export_microsoft(city: str) -> bool:
    ms = sources.load_microsoft(city)
    if ms is None:
        return False
    b, mask = ms
    dmg = b[b["damaged"] == 1].copy()
    pts = gpd.GeoDataFrame(dmg.drop(columns="geometry"), geometry=dmg.geometry.centroid, crs=b.crs).to_crs("EPSG:4326")
    feats = [
        {
            "type": "Feature",
            "geometry": _round_geom(r.geometry.__geo_interface__),
            "properties": {"damage_pct_10m": _clean(r["damage_pct_10m"], 3)},
        }
        for _, r in pts.iterrows()
    ]
    out = get_paths().web / city
    src = "Microsoft AI for Good Lab, Predicted Building Damage: Colombia Earthquake 2026 (CC BY 4.0)"
    _write(out / "microsoft.geojson", _fc(feats, source=src, note="Buildings predicted damaged (damaged = 1)."))
    _write(
        out / "microsoft_area.geojson",
        _fc([{"type": "Feature", "properties": {}, "geometry": _round_geom(mask.__geo_interface__)}], source=src),
    )
    return True


def export_shakemap() -> None:
    raw = get_paths().raw / "usgs" / "cont_mmi.json"
    d = json.loads(raw.read_text())
    feats = [
        {"type": "Feature", "properties": {"mmi": f["properties"]["value"]}, "geometry": _round_geom(f["geometry"], 4)}
        for f in d["features"]
    ]
    _write(
        get_paths().web / "shakemap_mmi.geojson", _fc(feats, source="U.S. Geological Survey, ShakeMap us6000tjl2 v11")
    )


# --------------------------------------------------------------------------- imagery


def _hex(c: str) -> tuple[int, int, int]:
    return int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)


def diverging_rgba(values: np.ndarray, clip: float) -> np.ndarray:
    """Map values in [-clip, clip] to PuOr; NaN becomes fully transparent."""
    stops = np.array([_hex(c) for c in PUOR], dtype=float)
    t = (np.clip(values, -clip, clip) + clip) / (2 * clip) * (len(PUOR) - 1)
    t = np.nan_to_num(t, nan=0.0)
    lo = np.floor(t).astype(int).clip(0, len(PUOR) - 2)
    frac = (t - lo)[..., None]
    rgb = stops[lo] * (1 - frac) + stops[lo + 1] * frac
    alpha = np.where(np.isnan(values), 0, 255)[..., None]
    return np.concatenate([rgb, alpha], axis=-1).astype(np.uint8)


def stretch_rgb(stacks: list[np.ndarray], lo_pct: float = 2, hi_pct: float = 98) -> list[np.ndarray]:
    """Joint percentile stretch so before and after use the same scale; NaN -> transparent."""
    vals = np.concatenate([s[~np.isnan(s).any(axis=-1)] for s in stacks])
    lo, hi = np.percentile(vals, lo_pct, axis=0), np.percentile(vals, hi_pct, axis=0)
    out = []
    for s in stacks:
        scaled = np.clip((s - lo) / np.maximum(hi - lo, 1e-6), 0, 1) ** (1 / 1.2) * 255
        alpha = np.where(np.isnan(s).any(axis=-1), 0, 255)[..., None]
        out.append(np.concatenate([np.nan_to_num(scaled), alpha], axis=-1).astype(np.uint8))
    return out


def write_image(path: Path, rgba: np.ndarray, bounds: tuple[float, float, float, float], quality: int = 85) -> None:
    """Write an RGBA array as lossy WebP (alpha kept). Bounds are EPSG:4326 (west, south, east, north)."""
    from rasterio.io import MemoryFile
    from rasterio.shutil import copy as rio_copy

    h, w, _ = rgba.shape
    path.parent.mkdir(parents=True, exist_ok=True)
    with MemoryFile() as mem:
        with mem.open(
            driver="GTiff", width=w, height=h, count=4, dtype="uint8", transform=from_bounds(*bounds, w, h)
        ) as tmp:
            for i in range(4):
                tmp.write(rgba[..., i], i + 1)
        with mem.open() as src:
            rio_copy(src, path, driver="WEBP", QUALITY=quality)
    aux = path.with_suffix(path.suffix + ".aux.xml")
    if aux.exists():
        aux.unlink()


def export_imagery(city: str) -> dict[str, Any]:
    import odc.stac
    import planetary_computer as pc
    import pystac_client

    from .optical import BANDS, clear_composite
    from .sar import POLS, _event_time, log_ratio_db, select_scenes

    cfg = load_config()
    event = _event_time()
    x0, y0, x1, y1 = sources.load_cems(city).analysed.bounds
    pad = 0.006
    bounds = (round(x0 - pad, 4), round(y0 - pad, 4), round(x1 + pad, 4), round(y1 + pad, 4))
    catalog = pystac_client.Client.open(cfg["microsoft"]["stac_api"], modifier=pc.sign_inplace)
    out = get_paths().web / city
    meta: dict[str, Any] = {"disclaimer": DISCLAIMER, "bounds": list(bounds)}

    # Sentinel-2 true colour, clear-pixel medians before and after.
    s2 = cfg["sentinel2"]

    def s2_items(start: str, end: str) -> list:
        return list(
            catalog.search(
                collections=[s2["collection"]],
                bbox=bounds,
                datetime=f"{start}/{end}",
                query={"eo:cloud_cover": {"lt": s2["max_scene_cloud"]}},
            ).items()
        )

    pre = [
        i
        for i in s2_items(str((event - timedelta(days=s2["pre_window_days"])).date()), str(event.date()))
        if i.datetime < event
    ]
    post = [
        i
        for i in s2_items(str(event.date()), str((event + timedelta(days=s2["post_window_days"])).date()))
        if i.datetime > event
    ]
    comps = []
    for items in (pre, post):
        ds = odc.stac.load(
            items,
            bands=[*BANDS, "SCL"],
            bbox=bounds,
            crs="EPSG:4326",
            resolution=IMAGE_RES_DEG,
            groupby="solar_day",
            chunks={},
            resampling={"SCL": "nearest", "*": "bilinear"},
        ).compute()
        comp, _ = clear_composite(ds, s2["clear_scl"])
        comps.append(np.stack([comp[b].values.astype(float) for b in ("B04", "B03", "B02")], axis=-1))
    pre_png, post_png = stretch_rgb(comps)
    write_image(out / "s2_before.webp", pre_png, bounds)
    write_image(out / "s2_after.webp", post_png, bounds)
    meta["s2"] = {"before_scenes": sorted(i.id for i in pre), "after_scenes": sorted(i.id for i in post)}

    # Sentinel-1 VV log-ratio, averaged over orbits.
    s1 = cfg["sentinel1"]
    items = list(
        catalog.search(
            collections=[s1["collection"]],
            bbox=bounds,
            datetime=f"{(event - timedelta(days=s1['pre_window_days'])).date()}/"
            f"{(event + timedelta(days=s1['post_window_days'])).date()}",
        ).items()
    )
    ratios = []
    for orbit in s1["orbits"]:
        orbit_items = [
            i.clone()
            for i in items
            if i.properties.get("sat:relative_orbit") == orbit and all(p in i.assets for p in POLS)
        ]
        for i in orbit_items:
            for p in POLS:
                i.assets[p].roles = ["data"]
        b4, af = select_scenes(orbit_items, event, s1["n_pre"], s1["n_post"])
        if len(b4) < 2 or not af:
            continue
        vb, va = (
            odc.stac.load(
                its,
                bands=["vv"],
                bbox=bounds,
                crs="EPSG:4326",
                resolution=IMAGE_RES_DEG,
                groupby="solar_day",
                chunks={},
            ).compute()["vv"]
            for its in (b4, af)
        )
        ratios.append(log_ratio_db(vb.where(vb > 0).median("time").values, va.where(va > 0).median("time").values))
    if ratios:
        with np.errstate(all="ignore"):
            lr = np.nanmean(np.stack(ratios), axis=0)
        write_image(out / "s1_change.webp", diverging_rgba(lr, S1_CLIP_DB), bounds)
        meta["s1"] = {"clip_db": S1_CLIP_DB, "palette": PUOR, "orbits": len(ratios)}
    (out / "imagery.json").write_text(json.dumps(meta, indent=1))
    log.info("%s imagery written (%d S2 before, %d S2 after scenes)", city, len(pre), len(post))
    return meta


# --------------------------------------------------------------------------- index


# --------------------------------------------------------------------------- 3D buildings

FLOOR_HEIGHT_M = 3.0
DEFAULT_HEIGHT_M = 3.0  # one storey, used when Overture has neither height nor floor count
COORD_SCALE = 1e-6  # degrees per integer unit (~0.1 m)
HEIGHT_SOURCES = ("measured", "floors", "default")


def building_heights(height: np.ndarray, floors: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Height in metres and its source code (0 measured, 1 floors x 3 m, 2 one-storey default)."""
    h = np.asarray(height, dtype=float)
    f = np.asarray(floors, dtype=float)
    has_h = np.isfinite(h) & (h > 0)
    has_f = ~has_h & np.isfinite(f) & (f > 0)
    out = np.where(has_h, h, np.where(has_f, f * FLOOR_HEIGHT_M, DEFAULT_HEIGHT_M))
    src = np.where(has_h, 0, np.where(has_f, 1, 2)).astype(int)
    return np.clip(out, 2.0, 200.0), src


def encode_ring(ring: list[tuple[float, float]], origin: tuple[float, float]) -> list[int]:
    """Quantize a ring (closing point dropped) to integer offsets: first vertex absolute, then deltas."""
    pts = [(round((x - origin[0]) / COORD_SCALE), round((y - origin[1]) / COORD_SCALE)) for x, y in ring[:-1]]
    out = [pts[0][0], pts[0][1]]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:], strict=False):
        out += [x1 - x0, y1 - y0]
    return out


def export_buildings3d(city: str) -> int:
    """Overture footprints inside the city's exported cells, in a compact quantized form.

    The browser decodes this into GeoJSON for MapLibre fill-extrusion. Heights come from
    Overture `height`, else `num_floors` x 3 m, else a one-storey default; the source of each
    height is kept so the site can say how much of the skyline is estimated.
    """
    paths = get_paths()
    release = load_config()["overture"]["release"]
    cells = json.loads((paths.web / city / "cells.geojson").read_text())["features"]
    cell_ids = [f["properties"]["h3"] for f in cells]
    cell_index = {c: i for i, c in enumerate(cell_ids)}
    b = sources.load_buildings(city)
    b = b[b.geometry.notna() & ~b.geometry.is_empty].to_crs("EPSG:4326")
    cent = b.geometry.representative_point()
    h3ids = assign_lonlat(cent.x.to_numpy(), cent.y.to_numpy(), load_config()["grid"]["h3_resolution"])
    keep = np.array([c in cell_index for c in h3ids])
    b, h3ids = b[keep], h3ids[keep]
    metric = load_config()["grid"]["metric_crs"]
    geoms = b.geometry.to_crs(metric).simplify(0.5, preserve_topology=True).to_crs("EPSG:4326")
    heights, src = building_heights(
        b["height"].to_numpy(dtype=float) if "height" in b else np.full(len(b), np.nan),
        b["num_floors"].to_numpy(dtype=float) if "num_floors" in b else np.full(len(b), np.nan),
    )
    xs = [c[0] for f in cells for c in f["geometry"]["coordinates"][0]]
    ys = [c[1] for f in cells for c in f["geometry"]["coordinates"][0]]
    origin = (round(min(xs), 4), round(min(ys), 4))
    rows: list[list[int]] = []
    counts = [0, 0, 0]
    for g, h, s, c in zip(geoms, heights, src, h3ids, strict=True):
        if g is None or g.is_empty:
            continue
        poly = max(g.geoms, key=lambda p: p.area) if g.geom_type == "MultiPolygon" else g
        if poly.geom_type != "Polygon" or len(poly.exterior.coords) < 4:
            continue
        rows.append([cell_index[c], round(float(h) * 10), int(s), *encode_ring(list(poly.exterior.coords), origin)])
        counts[int(s)] += 1
    _write(
        paths.web / city / "buildings3d.json",
        {
            "metadata": {
                "disclaimer": DISCLAIMER,
                "source": f"Overture Maps Foundation, buildings theme, release {release} (ODbL)",
                "n_buildings": len(rows),
                "height_sources": dict(zip(HEIGHT_SOURCES, counts, strict=True)),
                "floor_height_m": FLOOR_HEIGHT_M,
                "default_height_m": DEFAULT_HEIGHT_M,
                "coord_scale": COORD_SCALE,
                "origin": list(origin),
                "format": "buildings: [cell index, height in decimetres, height source (0 measured, 1 floors, "
                "2 default), x0, y0, dx1, dy1, ...] with x, y in coord_scale degrees from origin",
            },
            "cells": cell_ids,
            "buildings": rows,
        },
    )
    log.info("%s: %d buildings for 3D (%s)", city, len(rows), counts)
    return len(rows)


def export_index() -> None:
    cfg = load_config()
    paths = get_paths()
    ev = (
        json.loads((paths.raw / "usgs" / "event.json").read_text())
        if (paths.raw / "usgs" / "event.json").exists()
        else None
    )
    multi = json.loads((paths.web / "multicity" / "metrics.json").read_text())["metrics"]
    cities = []
    total_graded = 0
    total_labelled = 0
    for city in cfg["cities"]:
        cc = city_config(city)
        cells = json.loads((paths.web / city / "cells.geojson").read_text())["features"]
        props = [f["properties"] for f in cells]
        graded = sum((p["n_possibly_damaged"] or 0) + (p["n_damaged"] or 0) + (p["n_destroyed"] or 0) for p in props)
        labelled = sum(1 for p in props if p["labelled"])
        total_graded += graded
        total_labelled += labelled
        xs = [c[0] for f in cells for c in f["geometry"]["coordinates"][0]]
        ys = [c[1] for f in cells for c in f["geometry"]["coordinates"][0]]
        layers = ["cells", "labels", "analysed"]
        if (paths.web / city / "microsoft.geojson").exists():
            layers += ["microsoft", "microsoft_area"]
        if (paths.web / city / "imagery.json").exists():
            layers += ["imagery"]
        if (paths.web / city / "drivers.json").exists():
            layers += ["uncertainty", "drivers"]
        if (paths.web / city / "buildings3d.json").exists():
            layers += ["buildings3d"]
        b3d_path = paths.web / city / "buildings3d.json"
        b3d = json.loads(b3d_path.read_text())["metadata"] if b3d_path.exists() else None
        loco = multi["labels"]["y_confirmed"]["loco"]["lgbm_all"]["per_city"][city]
        cities.append(
            {
                "id": city,
                "name": cc["name"],
                "department": cc["department"],
                "bbox": [min(xs), min(ys), max(xs), max(ys)],
                "n_cells": len(props),
                "n_labelled": labelled,
                "n_graded_buildings": graded,
                "n_destroyed": sum(p["n_destroyed"] or 0 for p in props),
                "n_damaged": sum(p["n_damaged"] or 0 for p in props),
                "n_possibly_damaged": sum(p["n_possibly_damaged"] or 0 for p in props),
                "n_buildings_analysed": sum(p["n_buildings_analysed"] or 0 for p in props),
                "sdi_median": multi["cities"][city]["sdi_median"],
                "n_buildings3d": b3d["n_buildings"] if b3d else 0,
                "n_buildings3d_height_known": (
                    b3d["height_sources"]["measured"] + b3d["height_sources"]["floors"] if b3d else 0
                ),
                "loco_auc_confirmed": loco["auc"],
                "layers": layers,
            }
        )
    macro = multi["labels"]["y_confirmed"]["loco"]["lgbm_all"]["macro_auc"]
    m4_path = paths.web / "m4" / "metrics.json"
    m4 = json.loads(m4_path.read_text())["metrics"] if m4_path.exists() else None
    index = {
        "meta": _meta("all"),
        "event": {
            "usgs_id": cfg["event"]["usgs_id"],
            "time_utc": cfg["event"]["time_utc"],
            "epicenter": cfg["event"]["epicenter"],
            "magnitude": ev["properties"]["mag"] if ev else None,
            "mag_type": ev["properties"]["magType"] if ev else None,
            "depth_km": ev["geometry"]["coordinates"][2] if ev else None,
            "place": ev["properties"]["place"] if ev else None,
            "pager_alert": ev["properties"].get("alert") if ev else None,
            "shakemap_version": cfg["event"]["shakemap"]["version"],
        },
        "headline": {
            "graded_buildings": total_graded,
            "labelled_cells": total_labelled,
            "n_cities": len(cities),
            "loco_macro_auc_confirmed": macro,
            "capture_top20": (
                {
                    **{
                        k: m4["prioritization"]["macro"][k]
                        for k in (
                            "model_expected_count",
                            "baseline_exposure_buildings",
                            "baseline_shaking_mmi",
                            "oracle_true_count",
                        )
                    },
                    "share_of_cells": m4["prioritization"]["share_of_cells"],
                    "worst_city": min(
                        m4["prioritization"]["per_city"].items(), key=lambda kv: kv[1]["model_expected_count"]["value"]
                    )[0],
                    "worst_value": min(
                        v["model_expected_count"]["value"] for v in m4["prioritization"]["per_city"].values()
                    ),
                }
                if m4
                else None
            ),
        },
        "cities": cities,
        "sources": SOURCES,
        "score_note": {
            "en": "Scores come from a model trained only on the other cities. They rank cells; "
            "they are not probabilities (see the calibrated layer).",
            "es": "Los puntajes vienen de un modelo entrenado solo con las otras ciudades. Ordenan celdas; "
            "no son probabilidades (vea la capa calibrada).",
        },
        "calibration_note": {
            "en": "Calibrated on the other cities. Calibration does not transfer well between cities: "
            "see the Validation section before reading these as probabilities.",
            "es": "Calibrada con las otras ciudades. La calibración no se transfiere bien entre ciudades: "
            "consulte la sección de Validación antes de leerla como probabilidad.",
        },
    }
    _write(paths.web / "index.json", index)


def export_web(with_imagery: bool = True) -> None:
    for city in load_config()["cities"]:
        export_labels(city)
        export_microsoft(city)
        if with_imagery:
            export_imagery(city)
        export_buildings3d(city)
    export_shakemap()
    export_index()

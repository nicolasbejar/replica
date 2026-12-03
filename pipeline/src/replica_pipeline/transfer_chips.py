"""Low-label transfer experiment, data stage: cached image chips and proxy targets per H3 cell.

For each city we take the Copernicus analysed area plus a buffer, load the same Sentinel-1 and
Sentinel-2 scenes the main pipeline uses (same windows, orbits and cloud rules), and store small
float16 rasters. Every H3 cell in that region gets a chip centred on its centroid. Most of these
cells have no Copernicus label: they are the "abundant" data the proxy models train on.

Proxy targets per cell (no Copernicus information):
- ShakeMap MMI sampled at the cell centroid (the same grid the pipeline uses).
- Microsoft AI for Good: share of footprints predicted damaged, only where the cell lies mostly
  inside Microsoft's valid-area mask (Pereira and Cali only).

Research prototype, not for operational use.
"""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import timedelta
from pathlib import Path

import geopandas as gpd
import h3
import numpy as np
import pandas as pd
from shapely.geometry import box

from . import grid, sources
from .config import get_paths, load_config
from .evaluate import spatial_blocks
from .optical import BANDS, clear_composite
from .sar import POLS, _event_time, _load, log_ratio_db, select_scenes

log = logging.getLogger(__name__)
CITIES = ["pereira", "cali", "quibdo", "istmina", "buenaventura"]
BUFFER_DEG = 0.027  # ~3 km around the Copernicus analysed area
CHIP_PX = 40  # 400 m at 10 m: covers one res-9 cell (~350 m across) and a little context
MS_MIN_VALID = 0.8  # Microsoft target only where >= 80% of the cell is inside its valid mask
CHANNELS = ["s2_post_red", "s2_post_green", "s2_post_blue", "s1_vv_lr", "s1_vh_lr", "s2_d_bright"]


def chips_dir() -> Path:
    d = get_paths().interim / "transfer"
    d.mkdir(parents=True, exist_ok=True)
    return d


def region_bbox(city: str) -> tuple[float, float, float, float]:
    x0, y0, x1, y1 = sources.load_cems(city).analysed.bounds
    return (x0 - BUFFER_DEG, y0 - BUFFER_DEG, x1 + BUFFER_DEG, y1 + BUFFER_DEG)


def _catalog():  # noqa: ANN202
    import planetary_computer as pc
    import pystac_client

    return pystac_client.Client.open(load_config()["microsoft"]["stac_api"], modifier=pc.sign_inplace)


def build_raster(city: str) -> Path:
    """Sentinel-2 post RGB, Sentinel-1 VV/VH log-ratio (mean over orbits) and the Sentinel-2
    brightness change, on one 10 m UTM grid. Cached as float16."""
    out = chips_dir() / f"{city}_raster.npz"
    if out.exists():
        return out
    import odc.stac

    cfg = load_config()
    crs = cfg["grid"]["metric_crs"]
    s1, s2 = cfg["sentinel1"], cfg["sentinel2"]
    event = _event_time()
    bbox = region_bbox(city)
    cat = _catalog()

    # ---- Sentinel-2: same windows, cloud filter and clear-pixel rule as optical.py.
    def s2_search(start: str, end: str) -> list:
        return list(
            cat.search(
                collections=[s2["collection"]],
                bbox=bbox,
                datetime=f"{start}/{end}",
                query={"eo:cloud_cover": {"lt": s2["max_scene_cloud"]}},
            ).items()
        )

    pre = [
        i
        for i in s2_search(str((event - timedelta(days=s2["pre_window_days"])).date()), str(event.date()))
        if i.datetime < event
    ]
    post = [
        i
        for i in s2_search(str(event.date()), str((event + timedelta(days=s2["post_window_days"])).date()))
        if i.datetime > event
    ]

    def s2_load(items: list):  # noqa: ANN202
        return odc.stac.load(
            items,
            bands=[*BANDS, "SCL"],
            bbox=bbox,
            crs=crs,
            resolution=s2["resolution_m"],
            groupby="solar_day",
            chunks={"x": 2048, "y": 2048},
            resampling={"SCL": "nearest", "*": "bilinear"},
        ).compute()

    pre_c, pre_clear = clear_composite(s2_load(pre), s2["clear_scl"])
    post_c, post_clear = clear_composite(s2_load(post), s2["clear_scl"])
    xs, ys = pre_c.x.values, pre_c.y.values

    def bright(c) -> np.ndarray:  # noqa: ANN001
        return sum(c[b].values.astype("float32") for b in ("B02", "B03", "B04", "B08")) / 4.0

    d_bright = bright(post_c) - bright(pre_c)

    # ---- Sentinel-1: same orbits and scene selection as sar.py, log-ratio per orbit, then mean.
    s1_items = list(
        cat.search(
            collections=[s1["collection"]],
            bbox=bbox,
            datetime=f"{(event - timedelta(days=s1['pre_window_days'])).date()}/"
            f"{(event + timedelta(days=s1['post_window_days'])).date()}",
        ).items()
    )
    lrs: dict[str, list[np.ndarray]] = {p: [] for p in POLS}
    prov_s1 = []
    for orbit in s1["orbits"]:
        oi = [
            i for i in s1_items if i.properties.get("sat:relative_orbit") == orbit and all(p in i.assets for p in POLS)
        ]
        p_pre, p_post = select_scenes(oi, event, s1["n_pre"], s1["n_post"])
        if len(p_pre) < 2 or not p_post:
            continue
        # Load S1 directly onto the Sentinel-2 grid so both share pixels.
        a = _load(p_pre, bbox, crs, s1["resolution_m"]).interp(x=xs, y=ys, method="nearest")
        b = _load(p_post, bbox, crs, s1["resolution_m"]).interp(x=xs, y=ys, method="nearest")
        for pol in POLS:
            lrs[pol].append(
                log_ratio_db(
                    a[pol].where(a[pol] > 0).median("time").values, b[pol].where(b[pol] > 0).median("time").values
                )
            )
        prov_s1.append({"orbit": orbit, "pre_ids": [i.id for i in p_pre], "post_ids": [i.id for i in p_post]})
    with np.errstate(all="ignore"):
        vv = np.nanmean(np.stack(lrs["vv"]), axis=0) if lrs["vv"] else np.full(d_bright.shape, np.nan)
        vh = np.nanmean(np.stack(lrs["vh"]), axis=0) if lrs["vh"] else np.full(d_bright.shape, np.nan)

    post_ok = post_clear.values > 0
    both_ok = post_ok & (pre_clear.values > 0)
    arr = np.stack(
        [
            np.where(post_ok, post_c["B04"].values, np.nan),
            np.where(post_ok, post_c["B03"].values, np.nan),
            np.where(post_ok, post_c["B02"].values, np.nan),
            vv,
            vh,
            np.where(both_ok, d_bright, np.nan),
        ]
    ).astype("float16")
    np.savez_compressed(out, arr=arr, x=xs, y=ys)
    prov = {
        "city": city,
        "bbox": bbox,
        "s2_pre": sorted(i.id for i in pre),
        "s2_post": sorted(i.id for i in post),
        "s1": prov_s1,
        "channels": CHANNELS,
        "crs": crs,
    }
    (chips_dir() / f"{city}_raster_provenance.json").write_text(json.dumps(prov, indent=2))
    log.info("%s raster %s, %d/%d S2 scenes, %d S1 orbits", city, arr.shape, len(pre), len(post), len(prov_s1))
    return out


def region_cells(city: str) -> pd.DataFrame:
    """Every res-9 cell whose centroid is inside the region, with proxy targets and blocks."""
    cfg = load_config()
    res = int(cfg["grid"]["h3_resolution"])
    x0, y0, x1, y1 = region_bbox(city)
    ids = sorted(h3.geo_to_cells(box(x0, y0, x1, y1).__geo_interface__, res))
    g = grid.cells_gdf(ids)
    lat, lon = np.array([h3.cell_to_latlng(c) for c in ids]).T
    df = pd.DataFrame({"h3": ids, "city": city, "lon": lon, "lat": lat})

    shake, _ = sources.load_shakemap()
    df["mmi"] = shake.sample(lon, lat, "MMI")

    crs_m = cfg["grid"]["metric_crs"]
    pts = gpd.GeoSeries(gpd.points_from_xy(lon, lat), crs="EPSG:4326").to_crs(crs_m)
    blocks = spatial_blocks(pts.x.to_numpy(), pts.y.to_numpy(), cfg["evaluation"]["spatial_block_km"] * 1000)
    df["block"] = [f"{city}:{b}" for b in blocks]
    df["x_m"], df["y_m"] = pts.x.to_numpy(), pts.y.to_numpy()

    df["ms_target"] = np.nan
    ms = sources.load_microsoft(city)
    if ms is not None:
        mb, mask = ms
        cent = gpd.GeoDataFrame(mb[["damaged"]], geometry=mb.geometry.centroid, crs=mb.crs).to_crs("EPSG:4326")
        cent["h3"] = grid.assign_points(cent, res)
        agg = cent.groupby("h3")["damaged"].agg(["size", "sum"])
        gm = g.to_crs(crs_m)
        mask_m = gpd.GeoSeries([mask], crs="EPSG:4326").to_crs(crs_m).iloc[0]
        frac_valid = (gm.geometry.intersection(mask_m).area / gm.geometry.area).to_numpy()
        n = agg["size"].reindex(ids).fillna(0).to_numpy()
        k = agg["sum"].reindex(ids).fillna(0).to_numpy()
        ok = (frac_valid >= MS_MIN_VALID) & (n >= 3)
        df.loc[ok, "ms_target"] = k[ok] / n[ok]
        df["ms_n"] = n
    return df


def extract_chips(city: str, cells: pd.DataFrame) -> np.ndarray:
    z = np.load(build_raster(city))
    arr, xs, ys = z["arr"], z["x"], z["y"]
    half = CHIP_PX // 2
    out = np.full((len(cells), arr.shape[0], CHIP_PX, CHIP_PX), np.nan, dtype="float16")
    dx = xs[1] - xs[0]
    dy = ys[1] - ys[0]  # negative (north-up)
    for k, (x, y) in enumerate(zip(cells["x_m"].to_numpy(), cells["y_m"].to_numpy(), strict=True)):
        ci = int(round((x - xs[0]) / dx))
        ri = int(round((y - ys[0]) / dy))
        r0, c0 = ri - half, ci - half
        if r0 < 0 or c0 < 0 or r0 + CHIP_PX > arr.shape[1] or c0 + CHIP_PX > arr.shape[2]:
            continue
        out[k] = arr[:, r0 : r0 + CHIP_PX, c0 : c0 + CHIP_PX]
    return out


def build_all() -> Path:
    """Chips and targets for every city, one npz + one parquet, plus a manifest with hashes."""
    frames, chips = [], []
    for city in CITIES:
        cells = region_cells(city)
        c = extract_chips(city, cells)
        keep = ~np.all(np.isnan(c.astype("float32")).reshape(len(c), -1), axis=1)
        frames.append(cells[keep])
        chips.append(c[keep])
        log.info(
            "%s: %d region cells with chips (%d with Microsoft target)",
            city,
            int(keep.sum()),
            int(cells.loc[keep, "ms_target"].notna().sum()),
        )
    table = pd.concat(frames, ignore_index=True)
    X = np.concatenate(chips)
    d = chips_dir()
    table.to_parquet(d / "region_cells.parquet")
    np.save(d / "chips.npy", X)
    manifest = {
        "n_cells": len(table),
        "chip_px": CHIP_PX,
        "channels": CHANNELS,
        "buffer_deg": BUFFER_DEG,
        "chips_sha256": hashlib.sha256(X.tobytes()).hexdigest(),
        "cells_sha256": hashlib.sha256(pd.util.hash_pandas_object(table, index=False).to_numpy().tobytes()).hexdigest(),
    }
    (d / "chips_manifest.json").write_text(json.dumps(manifest, indent=2))
    return d / "chips.npy"


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    build_all()

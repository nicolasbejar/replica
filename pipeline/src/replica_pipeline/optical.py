"""Sentinel-2 L2A spectral change per H3 cell, only where pixels are cloud-free.

Pre- and post-event composites are per-pixel medians over scenes in each window, keeping only
pixels whose Scene Classification (SCL) is a clear class. Each cell reports how much of it was
observed clear after the event (`s2_clear_frac_post`): in cloudy towns this is the honest answer
to "can optical imagery see here at all?", and it is itself a fairness variable.
"""

from __future__ import annotations

import json
import logging
from datetime import timedelta

import numpy as np
import pandas as pd
import xarray as xr

from . import grid, sources
from .config import get_paths, load_config
from .sar import _event_time

log = logging.getLogger(__name__)
BANDS = ("B02", "B03", "B04", "B08", "B11")


def normalized_difference(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.asarray((a - b) / (a + b))


def clear_composite(ds: xr.Dataset, clear_classes: list[int]) -> tuple[xr.Dataset, xr.DataArray]:
    """Median of clear pixels over time and the fraction of scenes in which each pixel was clear."""
    clear = ds["SCL"].isin(clear_classes)
    masked = ds[list(BANDS)].where(clear)
    return masked.median("time"), clear.mean("time")


def optical_features(city: str) -> pd.DataFrame:
    import odc.stac
    import planetary_computer as pc
    import pystac_client
    from pyproj import Transformer

    cfg = load_config()
    s2 = cfg["sentinel2"]
    crs = cfg["grid"]["metric_crs"]
    res_h3 = int(cfg["grid"]["h3_resolution"])
    event = _event_time()
    x0, y0, x1, y1 = sources.load_cems(city).analysed.bounds
    bbox = (x0 - 0.003, y0 - 0.003, x1 + 0.003, y1 + 0.003)
    catalog = pystac_client.Client.open(cfg["microsoft"]["stac_api"], modifier=pc.sign_inplace)

    def search(start: str, end: str) -> list:
        return list(
            catalog.search(
                collections=[s2["collection"]],
                bbox=bbox,
                datetime=f"{start}/{end}",
                query={"eo:cloud_cover": {"lt": s2["max_scene_cloud"]}},
            ).items()
        )

    pre = [
        i
        for i in search(str((event - timedelta(days=s2["pre_window_days"])).date()), str(event.date()))
        if i.datetime < event
    ]
    post = [
        i
        for i in search(str(event.date()), str((event + timedelta(days=s2["post_window_days"])).date()))
        if i.datetime > event
    ]
    prov = {"pre": sorted(i.id for i in pre), "post": sorted(i.id for i in post)}
    (get_paths().interim / f"{city}_optical_provenance.json").write_text(json.dumps(prov, indent=2))
    log.info("%s: %d pre and %d post Sentinel-2 scenes", city, len(pre), len(post))
    if not pre or not post:
        log.warning("%s: no usable Sentinel-2 scenes; optical features will be missing", city)
        return pd.DataFrame(columns=["h3"])

    def load(items: list) -> xr.Dataset:
        return odc.stac.load(
            items,
            bands=[*BANDS, "SCL"],
            bbox=bbox,
            crs=crs,
            resolution=s2["resolution_m"],
            groupby="solar_day",
            chunks={},
            resampling={"SCL": "nearest", "*": "bilinear"},
        ).compute()

    pre_c, pre_clear = clear_composite(load(pre), s2["clear_scl"])
    post_c, post_clear = clear_composite(load(post), s2["clear_scl"])

    def indices(c: xr.Dataset) -> dict[str, np.ndarray]:
        b = {k: c[k].values.astype("float64") for k in BANDS}
        return {
            "ndvi": normalized_difference(b["B08"], b["B04"]),
            "ndbi": normalized_difference(b["B11"], b["B08"]),
            "bright": (b["B02"] + b["B03"] + b["B04"] + b["B08"]) / 4.0,
        }

    ipre, ipost = indices(pre_c), indices(post_c)
    xs, ys = np.meshgrid(pre_c.x.values, pre_c.y.values)
    lon, lat = Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform(xs.ravel(), ys.ravel())
    cells = grid.assign_lonlat(np.asarray(lon), np.asarray(lat), res_h3)
    df = pd.DataFrame({"h3": cells})
    for k in ("ndvi", "ndbi", "bright"):
        df[f"s2_d_{k}"] = (ipost[k] - ipre[k]).ravel()
    df["clear_pre"] = (pre_clear.values > 0).ravel()
    df["clear_post"] = (post_clear.values > 0).ravel()
    g = df.groupby("h3")
    out = pd.DataFrame(
        {
            "s2_clear_frac_pre": g["clear_pre"].mean(),
            "s2_clear_frac_post": g["clear_post"].mean(),
        }
    )
    valid = df[df["clear_pre"] & df["clear_post"]]
    gv = valid.groupby("h3")
    for k in ("ndvi", "ndbi", "bright"):
        out[f"s2_d_{k}_mean"] = gv[f"s2_d_{k}"].mean()
    out["s2_d_bright_p90"] = gv["s2_d_bright"].quantile(0.9)
    # Features are only trusted where at least half the cell was seen clear in both periods.
    both = gv.size() / g.size()
    out["s2_valid_frac"] = both.reindex(out.index).fillna(0.0)
    unreliable = out["s2_valid_frac"] < 0.5
    out.loc[unreliable, [c for c in out.columns if c.startswith("s2_d_")]] = np.nan
    out.index.name = "h3"
    return out.reset_index()

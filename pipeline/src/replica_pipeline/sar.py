"""Sentinel-1 RTC backscatter change per H3 cell.

For each relative orbit we take the median of the last `n_pre` pre-event acquisitions and the
first `n_post` post-event acquisitions (same orbit, so viewing geometry matches), and compute the
log-ratio in dB. Collapsed buildings typically *lose* double-bounce backscatter, so we keep the
signed distribution (mean, 10th and 90th percentiles), not only magnitudes. The change is also
expressed relative to each pixel's own pre-event temporal variability (a z-score), which
down-weights pixels that are always noisy (vegetation, water).
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
import xarray as xr

from . import grid, sources
from .config import load_config

log = logging.getLogger(__name__)
POLS = ("vv", "vh")
CHANGE_DB = 2.0  # |log-ratio| threshold for the "changed pixel" fraction
MIN_STD_DB = 0.5  # floor for the pre-event temporal std


def _event_time() -> datetime:
    return datetime.fromisoformat(load_config()["event"]["time_utc"].replace("Z", "+00:00"))


def select_scenes(items: list, event: datetime, n_pre: int, n_post: int) -> tuple[list, list]:
    """Last `n_pre` items strictly before and first `n_post` strictly after `event` (one orbit)."""
    ordered = sorted(items, key=lambda i: i.datetime)
    pre = [i for i in ordered if i.datetime < event][-n_pre:]
    post = [i for i in ordered if i.datetime > event][:n_post]
    return pre, post


def log_ratio_db(pre: np.ndarray, post: np.ndarray) -> np.ndarray:
    """10*log10(post/pre) for linear backscatter; non-positive values become NaN."""
    with np.errstate(divide="ignore", invalid="ignore"):
        pre_v = np.where(pre > 0, pre, np.nan)
        post_v = np.where(post > 0, post, np.nan)
        return np.asarray(10 * np.log10(post_v / pre_v))


def _load(items: list, bbox: tuple[float, float, float, float], crs: str, res: float) -> xr.Dataset:
    import odc.stac

    # Some RTC items tag the VH asset with roles ["data", "overview"]; odc-stac then ignores it.
    # Normalise roles on copies so both polarisations load consistently.
    items = [i.clone() for i in items]
    for i in items:
        for pol in POLS:
            i.assets[pol].roles = ["data"]
    return odc.stac.load(
        items,
        bands=list(POLS),
        bbox=bbox,
        crs=crs,
        resolution=res,
        groupby="solar_day",
        chunks={},
        resampling="bilinear",
    ).compute()


def aggregate_pixels(cells: np.ndarray, values: dict[str, np.ndarray]) -> pd.DataFrame:
    """Per-cell summary statistics for flat pixel arrays keyed by feature stem."""
    frames = []
    for stem, v in values.items():
        df = pd.DataFrame({"h3": cells, "v": v}).dropna()
        g = df.groupby("h3")["v"]
        if stem.endswith("_lr"):
            frames.append(
                pd.DataFrame(
                    {
                        f"{stem}_mean": g.mean(),
                        f"{stem}_p10": g.quantile(0.10),
                        f"{stem}_p90": g.quantile(0.90),
                        f"{stem}_frac_change": g.apply(lambda s: float((s.abs() > CHANGE_DB).mean())),
                    }
                )
            )
        else:
            frames.append(pd.DataFrame({f"{stem}_mean": g.mean()}))
    return pd.concat(frames, axis=1)


def sar_features(city: str, placebo_shift_days: int = 0) -> pd.DataFrame:
    """Per-cell SAR change. With `placebo_shift_days` > 0 the "event" is moved that many days
    earlier and all post scenes must precede the real event: a negative control."""
    import planetary_computer as pc
    import pystac_client

    cfg = load_config()
    s1 = cfg["sentinel1"]
    res_h3 = int(cfg["grid"]["h3_resolution"])
    crs = cfg["grid"]["metric_crs"]
    real_event = _event_time()
    event = real_event - timedelta(days=placebo_shift_days)
    cems = sources.load_cems(city)
    x0, y0, x1, y1 = cems.analysed.bounds
    bbox = (x0 - 0.003, y0 - 0.003, x1 + 0.003, y1 + 0.003)
    catalog = pystac_client.Client.open(cfg["microsoft"]["stac_api"], modifier=pc.sign_inplace)
    search = catalog.search(
        collections=[s1["collection"]],
        bbox=bbox,
        datetime=f"{(event - timedelta(days=s1['pre_window_days'])).date()}/"
        f"{(event + timedelta(days=s1['post_window_days'])).date()}",
    )
    items = list(search.items())

    per_orbit: list[pd.DataFrame] = []
    provenance = []
    for orbit in s1["orbits"]:
        orbit_items = [
            i for i in items if i.properties.get("sat:relative_orbit") == orbit and all(p in i.assets for p in POLS)
        ]
        pre, post = select_scenes(orbit_items, event, s1["n_pre"], s1["n_post"])
        if placebo_shift_days:
            post = [i for i in post if i.datetime < real_event]
        if len(pre) < 2 or not post:
            log.warning("orbit %s: not enough scenes (pre=%d, post=%d)", orbit, len(pre), len(post))
            continue
        ds_pre = _load(pre, bbox, crs, s1["resolution_m"])
        ds_post = _load(post, bbox, crs, s1["resolution_m"])
        xs, ys = np.meshgrid(ds_pre.x.values, ds_pre.y.values)
        from pyproj import Transformer

        lon, lat = Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform(xs.ravel(), ys.ravel())
        cell_ids = grid.assign_lonlat(np.asarray(lon), np.asarray(lat), res_h3)
        values: dict[str, np.ndarray] = {}
        for pol in POLS:
            pre_lin = ds_pre[pol].where(ds_pre[pol] > 0)
            post_lin = ds_post[pol].where(ds_post[pol] > 0)
            lr = log_ratio_db(pre_lin.median("time").values, post_lin.median("time").values)
            std_db = (10 * xr.apply_ufunc(np.log10, pre_lin)).std(dim="time").values
            z = lr / np.maximum(std_db, MIN_STD_DB)
            values[f"s1_{pol}_lr"] = lr.ravel()
            values[f"s1_{pol}_absz"] = np.abs(z).ravel()
        per_orbit.append(aggregate_pixels(cell_ids, values))
        provenance.append(
            {
                "orbit": orbit,
                "pre": [str(i.datetime.date()) for i in pre],
                "post": [str(i.datetime.date()) for i in post],
                "pre_ids": [i.id for i in pre],
                "post_ids": [i.id for i in post],
            }
        )
        log.info("orbit %s: pre %s, post %s", orbit, provenance[-1]["pre"], provenance[-1]["post"])
    if not per_orbit:
        raise RuntimeError(f"No usable Sentinel-1 orbit for {city}")
    # Average each feature over the available orbits (ascending + descending).
    feats = pd.concat(per_orbit).groupby(level=0).mean()
    feats.index.name = "h3"
    feats.attrs["provenance"] = provenance
    feats["s1_n_orbits"] = len(per_orbit)
    import json

    from .config import get_paths

    tag = f"_placebo{placebo_shift_days}" if placebo_shift_days else ""
    (get_paths().interim / f"{city}_sar{tag}_provenance.json").write_text(json.dumps(provenance, indent=2))
    return feats.reset_index()

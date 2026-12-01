"""Join per-cell tables and define the feature groups used by every model."""

from __future__ import annotations

import geopandas as gpd
import pandas as pd

from .config import get_paths

SHAKING = ["mmi", "pga_pctg", "pgv_cms", "mmi_std"]
EXPOSURE = ["n_buildings", "built_fraction", "mean_footprint_m2"]
SAR = [
    "s1_vv_lr_mean",
    "s1_vv_lr_p10",
    "s1_vv_lr_p90",
    "s1_vv_lr_frac_change",
    "s1_vv_absz_mean",
    "s1_vh_lr_mean",
    "s1_vh_lr_p10",
    "s1_vh_lr_p90",
    "s1_vh_lr_frac_change",
    "s1_vh_absz_mean",
]
OPTICAL = ["s2_d_ndvi_mean", "s2_d_ndbi_mean", "s2_d_bright_mean", "s2_d_bright_p90"]
CHANGE = SAR + OPTICAL
VULNERABILITY = ["sdi"]
LOCATION = ["lon", "lat"]
PLACEBO_SAR = ["placebo_" + c for c in SAR]


def load_city_table(city: str) -> gpd.GeoDataFrame:
    interim = get_paths().interim
    cells = gpd.read_parquet(interim / f"{city}_cells.parquet")
    for name in ("sar", "optical"):
        path = interim / f"{city}_{name}.parquet"
        if path.exists():
            extra = pd.read_parquet(path)
            if len(extra.columns) > 1:
                cells = cells.merge(extra, on="h3", how="left")
    placebo = interim / f"{city}_sar_placebo.parquet"
    if placebo.exists():
        pl = pd.read_parquet(placebo).set_index("h3")[SAR].add_prefix("placebo_")
        cells = cells.merge(pl, left_on="h3", right_index=True, how="left")
    for col in SAR + OPTICAL + PLACEBO_SAR + ["s2_clear_frac_post", "s2_valid_frac"]:
        if col not in cells.columns:
            cells[col] = float("nan")
    return cells

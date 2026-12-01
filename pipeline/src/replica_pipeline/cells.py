"""Assemble the per-cell table: labels, shaking, exposure, Microsoft baseline, vulnerability."""

from __future__ import annotations

import logging

import geopandas as gpd
import numpy as np
import pandas as pd

from . import grid, sources
from .config import load_config

log = logging.getLogger(__name__)


def _counts(keys: pd.Series, name: str) -> pd.Series:
    return keys.value_counts().rename(name)


def build_cells(city: str) -> gpd.GeoDataFrame:
    cfg = load_config()
    res = int(cfg["grid"]["h3_resolution"])
    crs_m = cfg["grid"]["metric_crs"]

    cems = sources.load_cems(city)
    cells = grid.cover(cems.analysed, res, crs_m).rename(columns={"frac_in": "frac_analysed"})
    cells["city"] = city
    cells = cells.set_index("h3")
    centroids = cells.to_crs(crs_m).geometry.centroid.to_crs("EPSG:4326")
    cells["lon"], cells["lat"] = centroids.x.to_numpy(), centroids.y.to_numpy()

    # ---- buildings (Overture). Only buildings inside the analysed area can be negatives.
    b = sources.load_buildings(city)
    b_m = b.to_crs(crs_m)
    cent = gpd.GeoDataFrame(b[["id"]], geometry=b_m.geometry.centroid, crs=crs_m).to_crs("EPSG:4326")
    cent["area_m2"] = b_m.geometry.area.to_numpy()
    cent["h3"] = grid.assign_points(cent, res)
    cent["analysed"] = cent.geometry.within(cems.analysed)
    cent = cent[cent["h3"].isin(cells.index)]
    ana = cent[cent["analysed"]]
    cells = cells.join(_counts(cent["h3"], "n_buildings")).join(_counts(ana["h3"], "n_buildings_analysed"))
    cells = cells.join(cent.groupby("h3")["area_m2"].sum().rename("footprint_m2"))
    cell_area = cells.to_crs(crs_m).geometry.area
    cells["built_fraction"] = cells["footprint_m2"].fillna(0) / cell_area
    cells["mean_footprint_m2"] = cells["footprint_m2"] / cells["n_buildings"]

    # ---- Copernicus labels: graded points inside the analysed area.
    d = cems.damage.copy()
    d = d[d.geometry.within(cems.analysed)]
    d["h3"] = grid.assign_points(d, res)
    for cls in sources.DAMAGE_CLASSES:
        col = "n_" + cls.lower().replace(" ", "_")
        cells = cells.join(_counts(d.loc[d["damage_gra"] == cls, "h3"], col))
    cells = cells.join(_counts(d["h3"], "n_damaged_any"))
    count_cols = [c for c in cells.columns if c.startswith("n_")]
    cells[count_cols] = cells[count_cols].fillna(0).astype(int)
    cells["n_damaged_confirmed"] = cells["n_damaged"] + cells["n_destroyed"]
    cells["y_any"] = (cells["n_damaged_any"] > 0).astype(int)
    cells["y_confirmed"] = (cells["n_damaged_confirmed"] > 0).astype(int)
    min_frac = float(cfg["grid"]["min_analysed_fraction"])
    cells["labelled"] = (cells["frac_analysed"] >= min_frac) & (cells["n_buildings_analysed"] > 0)

    # ---- ShakeMap (sampled at cell centroids; the grid is ~1 km so values vary little within a city).
    shake, unc = sources.load_shakemap()
    lon, lat = cells["lon"].to_numpy(), cells["lat"].to_numpy()
    cells["mmi"] = shake.sample(lon, lat, "MMI")
    cells["pga_pctg"] = shake.sample(lon, lat, "PGA")
    cells["pgv_cms"] = shake.sample(lon, lat, "PGV")
    cells["mmi_std"] = unc.sample(lon, lat, "STDMMI")
    cells["vs30"] = shake.sample(lon, lat, "SVEL")

    # ---- Microsoft AI for Good baseline (per-footprint predictions aggregated to cells).
    ms = sources.load_microsoft(city)
    if ms is not None:
        mb, mask = ms
        mc = gpd.GeoDataFrame(mb.drop(columns="geometry"), geometry=mb.geometry.centroid, crs=mb.crs)
        mc = mc.to_crs("EPSG:4326")
        mc["h3"] = grid.assign_points(mc, res)
        mc = mc[mc["h3"].isin(cells.index)]
        g = mc.groupby("h3")
        cells = cells.join(g.size().rename("ms_n_buildings"))
        cells = cells.join(g["damaged"].sum().rename("ms_n_damaged"))
        cells = cells.join((g["unknown_pct"].mean()).rename("ms_unknown_mean"))
        cells = cells.join(g["damage_pct_10m"].max().rename("ms_damage_pct10_max"))
        cm = cells.to_crs(crs_m)
        mask_m = gpd.GeoSeries([mask], crs="EPSG:4326").to_crs(crs_m).iloc[0]
        cells["ms_frac_valid"] = (cm.geometry.intersection(mask_m).area / cm.geometry.area).to_numpy()
        cells[["ms_n_buildings", "ms_n_damaged"]] = cells[["ms_n_buildings", "ms_n_damaged"]].fillna(0)
        cells["ms_y"] = (cells["ms_n_damaged"] > 0).astype(int)
    else:
        for c in ("ms_n_buildings", "ms_n_damaged", "ms_unknown_mean", "ms_damage_pct10_max", "ms_frac_valid", "ms_y"):
            cells[c] = np.nan

    # ---- Vulnerability: census-block SDI attached to buildings (Zenodo package), averaged per cell.
    v = sources.load_vulnerability(city)
    v["h3"] = grid.assign_lonlat(v["longitude"].to_numpy(), v["latitude"].to_numpy(), res)
    blocks = v.drop_duplicates(["h3", "COD_DANE_A"])
    gv = v.groupby("h3")
    cells = cells.join(gv["sdi"].mean().rename("sdi"))
    cells = cells.join(gv["COD_DANE_A"].nunique().rename("n_census_blocks"))
    cells = cells.join(blocks.groupby("h3")["TP27_PERSO"].sum(min_count=1).rename("persons_2018"))
    cells = cells.join(gv.size().rename("zenodo_n_buildings"))

    log.info(
        "%s: %d cells, %d labelled, %d positive (any), %d positive (confirmed)",
        city,
        len(cells),
        int(cells["labelled"].sum()),
        int(cells.loc[cells["labelled"], "y_any"].sum()),
        int(cells.loc[cells["labelled"], "y_confirmed"].sum()),
    )
    return gpd.GeoDataFrame(cells.reset_index(), geometry="geometry", crs="EPSG:4326")

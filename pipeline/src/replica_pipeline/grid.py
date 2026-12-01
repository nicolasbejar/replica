"""H3 grid helpers.

Unit of analysis: H3 resolution 9 cells (~0.1 km², ~174 m edge). A cell holds on the order of
a thousand 10 m Sentinel pixels, enough for stable change statistics, while staying small
enough to point a field team at a few blocks. Buildings would be too small for 10 m imagery.
"""

from __future__ import annotations

import geopandas as gpd
import h3
import numpy as np
import pandas as pd
from shapely.geometry import Polygon
from shapely.geometry.base import BaseGeometry


def cell_polygon(cell: str) -> Polygon:
    # h3 returns (lat, lng); shapely wants (x=lng, y=lat).
    return Polygon([(lng, lat) for lat, lng in h3.cell_to_boundary(cell)])


def cells_gdf(cells: list[str]) -> gpd.GeoDataFrame:
    return gpd.GeoDataFrame(
        {"h3": cells}, geometry=[cell_polygon(c) for c in cells], crs="EPSG:4326"
    )


def cover(area: BaseGeometry, res: int, metric_crs: str) -> gpd.GeoDataFrame:
    """All cells at `res` that overlap `area` (EPSG:4326), with the share of each cell inside it."""
    edge_m = h3.average_hexagon_edge_length(res, unit="m")
    area_m = gpd.GeoSeries([area], crs="EPSG:4326").to_crs(metric_crs)
    buffered = area_m.buffer(2 * edge_m).to_crs("EPSG:4326").iloc[0]
    polys = [buffered] if buffered.geom_type == "Polygon" else list(buffered.geoms)
    cells: set[str] = set()
    for p in polys:
        cells |= set(h3.geo_to_cells(p.__geo_interface__, res))
    g = cells_gdf(sorted(cells)).to_crs(metric_crs)
    inside = g.geometry.intersection(area_m.iloc[0]).area
    g["frac_in"] = (inside / g.geometry.area).clip(0, 1).to_numpy()
    g = g[g["frac_in"] > 0].to_crs("EPSG:4326").reset_index(drop=True)
    return g


def assign_points(points: gpd.GeoDataFrame, res: int) -> pd.Series:
    """H3 cell id for each point (EPSG:4326)."""
    pts = points.to_crs("EPSG:4326").geometry
    return pd.Series(
        [h3.latlng_to_cell(y, x, res) for x, y in zip(pts.x.to_numpy(), pts.y.to_numpy(), strict=True)],
        index=points.index,
        dtype="object",
    )


def assign_lonlat(lon: np.ndarray, lat: np.ndarray, res: int) -> np.ndarray:
    return np.array([h3.latlng_to_cell(y, x, res) for x, y in zip(lon, lat, strict=True)], dtype=object)

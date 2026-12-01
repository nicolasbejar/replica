"""Readers that turn raw downloads into tidy, typed tables. No modelling happens here."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
from scipy.interpolate import RegularGridInterpolator
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union

from .config import city_config, get_paths, load_config

DAMAGE_CLASSES = ("Possibly damaged", "Damaged", "Destroyed")
CONFIRMED_CLASSES = ("Damaged", "Destroyed")
SDI_COMPONENTS = {  # (lacking, having) dwelling counts per census block, CNPV 2018
    "electricity": ("TP19_EE_2", "TP19_EE_1"),
    "water": ("TP19_ACU_2", "TP19_ACU_1"),
    "sewerage": ("TP19_ALC_2", "TP19_ALC_1"),
    "gas": ("TP19_GAS_2", "TP19_GAS_1"),
    "waste": ("TP19_RECB2", "TP19_RECB1"),
    "internet": ("TP19_INTE2", "TP19_INTE1"),
}


# --------------------------------------------------------------------------- Copernicus EMS


@dataclass
class CemsCity:
    analysed: BaseGeometry  # AOI minus "not analysed" areas, EPSG:4326
    damage: gpd.GeoDataFrame  # one point per graded building
    products: list[str]


def _layer(gpkg: Path, prefix: str) -> str | None:
    names = [str(n) for n, _ in pyogrio.list_layers(gpkg)]
    return next((n for n in names if n.startswith(prefix)), None)


def load_cems(city: str) -> CemsCity:
    root = get_paths().raw / "cems" / "products"
    analysed_parts, damage_parts = [], []
    products = city_config(city)["cems_products"]
    for product in products:
        gpkg = root / product / f"{product}.gpkg"
        aoi_layer = _layer(gpkg, "areaOfInterestA")
        dmg_layer = _layer(gpkg, "builtUpP")
        if aoi_layer is None or dmg_layer is None:
            raise ValueError(f"{gpkg} lacks AOI or builtUp layer")
        aoi = gpd.read_file(gpkg, layer=aoi_layer).to_crs("EPSG:4326")
        area = unary_union(aoi.geometry.to_numpy())
        na_layer = _layer(gpkg, "notAnalysedA")
        if na_layer is not None:
            na = gpd.read_file(gpkg, layer=na_layer).to_crs("EPSG:4326")
            if len(na):
                area = area.difference(unary_union(na.geometry.to_numpy()))
        analysed_parts.append(area)
        d = gpd.read_file(gpkg, layer=dmg_layer).to_crs("EPSG:4326")
        d = d[d["damage_gra"].isin(DAMAGE_CLASSES)].copy()
        d["product"] = product
        damage_parts.append(d[["damage_gra", "obj_type", "product", "geometry"]])
    damage = gpd.GeoDataFrame(pd.concat(damage_parts, ignore_index=True), crs="EPSG:4326")
    return CemsCity(unary_union(analysed_parts), damage, list(products))


# --------------------------------------------------------------------------- USGS ShakeMap


@dataclass
class ShakeGrid:
    lons: np.ndarray  # ascending
    lats: np.ndarray  # ascending
    fields: dict[str, np.ndarray]  # each (nlat, nlon), lat ascending

    def sample(self, lon: np.ndarray, lat: np.ndarray, field: str) -> np.ndarray:
        f = RegularGridInterpolator(
            (self.lats, self.lons), self.fields[field], bounds_error=False, fill_value=np.nan
        )
        return np.asarray(f(np.column_stack([lat, lon])))


def parse_shakemap_grid(path: Path) -> ShakeGrid:
    """Parse a ShakeMap `grid.xml` / `uncertainty.xml` into regular 2-D arrays."""
    ns = "{http://earthquake.usgs.gov/eqcenter/shakemap}"
    tree = ET.parse(path)
    root = tree.getroot()
    spec = root.find(f"{ns}grid_specification")
    if spec is None:
        raise ValueError(f"{path}: missing grid_specification")
    nlon, nlat = int(spec.attrib["nlon"]), int(spec.attrib["nlat"])
    names = [
        e.attrib["name"]
        for e in sorted(root.findall(f"{ns}grid_field"), key=lambda e: int(e.attrib["index"]))
    ]
    data_el = root.find(f"{ns}grid_data")
    if data_el is None or data_el.text is None:
        raise ValueError(f"{path}: missing grid_data")
    arr = np.array(data_el.text.split(), dtype=float).reshape(-1, len(names))
    if arr.shape[0] != nlon * nlat:
        raise ValueError(f"{path}: expected {nlon * nlat} rows, got {arr.shape[0]}")
    lon_i, lat_i = names.index("LON"), names.index("LAT")
    order = np.lexsort((arr[:, lon_i], arr[:, lat_i]))  # lat ascending, then lon ascending
    arr = arr[order]
    lons = arr[:nlon, lon_i]
    lats = arr[::nlon, lat_i]
    fields = {
        n: arr[:, i].reshape(nlat, nlon) for i, n in enumerate(names) if n not in ("LON", "LAT")
    }
    return ShakeGrid(lons, lats, fields)


def load_shakemap() -> tuple[ShakeGrid, ShakeGrid]:
    raw = get_paths().raw / "usgs"
    return parse_shakemap_grid(raw / "grid.xml"), parse_shakemap_grid(raw / "uncertainty.xml")


# --------------------------------------------------------------------------- Microsoft AI for Good


def load_microsoft(city: str) -> tuple[gpd.GeoDataFrame, BaseGeometry] | None:
    item = city_config(city).get("ms_item")
    if not item:
        return None
    raw = get_paths().raw / "ms"
    b = gpd.read_file(raw / f"{item}_overture-buildings.gpkg")
    mask = gpd.read_file(raw / f"{item}_valid-area-mask.geojson").to_crs("EPSG:4326")
    return b, unary_union(mask.geometry.to_numpy())


# --------------------------------------------------------------------------- Buildings


def load_buildings(city: str) -> gpd.GeoDataFrame:
    release = load_config()["overture"]["release"]
    path = get_paths().raw / "overture" / f"{city}_{release}.parquet"
    return gpd.read_parquet(path)


# --------------------------------------------------------------------------- Vulnerability


def service_deprivation(blocks: pd.DataFrame) -> pd.Series:
    """Service Deprivation Index: mean share of dwellings lacking each of six services.

    Same definition as Mestre Carrillo et al. (Zenodo 10.5281/zenodo.22015938), recomputed here
    from the raw CNPV 2018 block counts. NaN when any component has no dwellings.
    """
    shares = []
    for lacking, having in SDI_COMPONENTS.values():
        den = blocks[lacking].astype(float) + blocks[having].astype(float)
        shares.append((blocks[lacking].astype(float) / den.where(den > 0)).to_numpy())
    stacked = np.column_stack(shares)
    sdi = np.where(np.isnan(stacked).any(axis=1), np.nan, np.nan_to_num(stacked).mean(axis=1))
    return pd.Series(sdi, index=blocks.index, name="sdi")


def load_vulnerability(city: str) -> pd.DataFrame:
    """Per-building census-block attributes for the city's AOIs (from the Zenodo package)."""
    cfg = load_config()["zenodo"]
    path = get_paths().raw / "zenodo" / "x" / cfg["csv"]
    cols = ["AOI", "longitude", "latitude", "COD_DANE_A", "DENSIDAD", "TP27_PERSO", "TP51_13_ED"]
    cols += [c for pair in SDI_COMPONENTS.values() for c in pair]
    df = pd.read_csv(path, usecols=cols, low_memory=False)
    df = df[df["AOI"].isin(city_config(city)["zenodo_aois"])].copy()
    df["sdi"] = service_deprivation(df)
    return df

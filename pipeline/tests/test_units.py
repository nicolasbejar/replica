"""Offline unit tests: no network, no cached data."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import geopandas as gpd
import h3
import numpy as np
import pandas as pd
import pytest
from sklearn.model_selection import StratifiedGroupKFold

from replica_pipeline import grid
from replica_pipeline.config import city_config, load_config
from replica_pipeline.evaluate import spatial_blocks
from replica_pipeline.export import _clean
from replica_pipeline.metrics import AUC, agreement, block_bootstrap_ci, paired_block_bootstrap_diff
from replica_pipeline.optical import normalized_difference
from replica_pipeline.sar import log_ratio_db, select_scenes
from replica_pipeline.sources import parse_shakemap_grid, service_deprivation

CRS_M = "EPSG:32618"
PEREIRA = (4.81, -75.70)


# ----------------------------------------------------------------- config


def test_every_city_has_labels_and_known_keys() -> None:
    cfg = load_config()
    assert cfg["grid"]["h3_resolution"] == 9
    for city in cfg["cities"]:
        c = city_config(city)
        assert c["cems_products"], city
        assert c["zenodo_aois"], city
        assert set(c) >= {"name", "cems_products", "zenodo_aois", "ms_item"}


def test_unknown_city_raises() -> None:
    with pytest.raises(KeyError):
        city_config("manizales")  # no Copernicus grading exists for Manizales


# ----------------------------------------------------------------- grid


def test_cover_cell_fully_inside_has_fraction_one() -> None:
    cell = h3.latlng_to_cell(*PEREIRA, 9)
    area = grid.cell_polygon(cell).buffer(0.01)
    g = grid.cover(area, 9, CRS_M).set_index("h3")
    assert g.loc[cell, "frac_in"] == pytest.approx(1.0, abs=1e-6)
    assert (g["frac_in"] > 0).all() and (g["frac_in"] <= 1).all()


def test_cover_single_cell_partial_neighbours() -> None:
    cell = h3.latlng_to_cell(*PEREIRA, 9)
    g = grid.cover(grid.cell_polygon(cell), 9, CRS_M).set_index("h3")
    assert g.loc[cell, "frac_in"] == pytest.approx(1.0, abs=1e-3)
    others = g.drop(index=cell)
    assert (others["frac_in"] < 0.01).all()  # neighbours only touch along edges


def test_assign_points_matches_h3() -> None:
    pts = gpd.GeoDataFrame(geometry=gpd.points_from_xy([-75.70, -76.52], [4.81, 3.45]), crs="EPSG:4326")
    got = grid.assign_points(pts, 9).tolist()
    assert got == [h3.latlng_to_cell(4.81, -75.70, 9), h3.latlng_to_cell(3.45, -76.52, 9)]


# ----------------------------------------------------------------- shakemap


def _write_grid(path: Path) -> None:
    rows = []
    for lat in (1.0, 0.0):  # ShakeMap writes north to south
        for lon in (0.0, 1.0):
            rows.append(f"{lon} {lat} {lon + 2 * lat + 5} 10")
    path.write_text(
        '<?xml version="1.0"?><shakemap_grid xmlns="http://earthquake.usgs.gov/eqcenter/shakemap">'
        '<grid_specification nlon="2" nlat="2"/>'
        '<grid_field index="1" name="LON"/><grid_field index="2" name="LAT"/>'
        '<grid_field index="3" name="MMI"/><grid_field index="4" name="PGA"/>'
        f"<grid_data>\n{chr(10).join(rows)}\n</grid_data></shakemap_grid>"
    )


def test_parse_and_bilinear_sample(tmp_path: Path) -> None:
    p = tmp_path / "grid.xml"
    _write_grid(p)
    g = parse_shakemap_grid(p)
    assert list(g.lats) == [0.0, 1.0] and list(g.lons) == [0.0, 1.0]
    # MMI = lon + 2*lat + 5 is linear, so bilinear interpolation is exact.
    v = g.sample(np.array([0.5, 0.25]), np.array([0.5, 0.75]), "MMI")
    np.testing.assert_allclose(v, [0.5 + 1 + 5, 0.25 + 1.5 + 5])
    assert np.isnan(g.sample(np.array([5.0]), np.array([5.0]), "MMI"))[0]


# ----------------------------------------------------------------- vulnerability


def test_service_deprivation_index() -> None:
    cols = {}
    for lacking, having in [
        ("TP19_EE_2", "TP19_EE_1"),
        ("TP19_ACU_2", "TP19_ACU_1"),
        ("TP19_ALC_2", "TP19_ALC_1"),
        ("TP19_GAS_2", "TP19_GAS_1"),
        ("TP19_RECB2", "TP19_RECB1"),
        ("TP19_INTE2", "TP19_INTE1"),
    ]:
        cols[lacking] = [0, 5, 1]
        cols[having] = [10, 5, 0]
    df = pd.DataFrame(cols)
    df.loc[2, "TP19_EE_2"] = 0  # block 2: no dwellings reported for electricity -> undefined
    sdi = service_deprivation(df)
    assert sdi[0] == 0.0
    assert sdi[1] == pytest.approx(0.5)
    assert np.isnan(sdi[2])


# ----------------------------------------------------------------- satellite helpers


def test_log_ratio_db() -> None:
    lr = log_ratio_db(np.array([1.0, 1.0, 0.0]), np.array([10.0, 0.1, 1.0]))
    np.testing.assert_allclose(lr[:2], [10.0, -10.0])
    assert np.isnan(lr[2])


def test_select_scenes_splits_on_event_and_orders() -> None:
    event = datetime(2026, 8, 10, 12, 34, tzinfo=UTC)
    items = [SimpleNamespace(datetime=event + timedelta(days=d)) for d in (-30, -2, 3, -14, 9, 15, -26)]
    pre, post = select_scenes(items, event, n_pre=2, n_post=2)
    assert [(i.datetime - event).days for i in pre] == [-14, -2]
    assert [(i.datetime - event).days for i in post] == [3, 9]


def test_normalized_difference() -> None:
    np.testing.assert_allclose(normalized_difference(np.array([3.0]), np.array([1.0])), [0.5])


# ----------------------------------------------------------------- evaluation


def test_spatial_blocks_group_nearby_points() -> None:
    b = spatial_blocks(np.array([10.0, 990.0, 1010.0]), np.array([5.0, 5.0, 5.0]), 1000)
    assert b[0] == b[1] != b[2]


def test_group_kfold_never_splits_a_block() -> None:
    rng = np.random.default_rng(0)
    groups = np.repeat(np.arange(12), 8)
    y = rng.integers(0, 2, len(groups))
    cv = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=1)
    for train, test in cv.split(np.zeros(len(y)), y, groups):
        assert set(groups[train]).isdisjoint(groups[test])


def test_bootstrap_ci_contains_point_and_is_deterministic() -> None:
    rng = np.random.default_rng(1)
    y = rng.integers(0, 2, 200)
    s = y + rng.normal(0, 1, 200)
    g = np.repeat(np.arange(20), 10)
    p, lo, hi = block_bootstrap_ci(y, s, g, AUC, n_boot=300, seed=3)
    assert lo <= p <= hi
    assert (p, lo, hi) == block_bootstrap_ci(y, s, g, AUC, n_boot=300, seed=3)


def test_paired_diff_of_identical_scores_is_zero() -> None:
    rng = np.random.default_rng(2)
    y = rng.integers(0, 2, 100)
    s = rng.normal(size=100)
    d = paired_block_bootstrap_diff(y, s, s, np.repeat(np.arange(10), 10), AUC, n_boot=200)
    assert d["diff"] == 0 and d["ci95"] == [0.0, 0.0]


def test_agreement_counts() -> None:
    a = agreement(np.array([1, 1, 0, 0, 1]), np.array([1, 0, 1, 0, 1]))
    assert (a["both_damaged"], a["only_a"], a["only_b"], a["both_undamaged"]) == (2, 1, 1, 1)
    assert a["observed_agreement"] == pytest.approx(0.6)
    assert a["b_precision_vs_a"] == pytest.approx(2 / 3)


def test_clean_json_values() -> None:
    assert _clean(float("nan")) is None
    assert _clean(np.float32(1.234567)) == 1.2346
    assert _clean(np.bool_(True)) is True
    assert _clean(np.int64(3)) == 3


# ----------------------------------------------------------------- web layers


def test_diverging_rgba_endpoints_and_nan() -> None:
    from replica_pipeline.web_layers import PUOR, diverging_rgba

    out = diverging_rgba(np.array([[-10.0, 0.0, 10.0, np.nan]]), clip=4.0)
    assert tuple(out[0, 0, :3]) == tuple(int(PUOR[0][i : i + 2], 16) for i in (1, 3, 5))
    assert tuple(out[0, 2, :3]) == tuple(int(PUOR[-1][i : i + 2], 16) for i in (1, 3, 5))
    assert tuple(out[0, 1, :3]) == (0xF7, 0xF7, 0xF7)  # zero change is the neutral midpoint
    assert list(out[0, :, 3]) == [255, 255, 255, 0]


def test_stretch_rgb_uses_one_scale_for_before_and_after() -> None:
    from replica_pipeline.web_layers import stretch_rgb

    before = np.full((2, 2, 3), 100.0)
    after = np.full((2, 2, 3), 300.0)
    after[0, 0] = np.nan
    b, a = stretch_rgb([before, after])
    assert (b[..., :3] < a[1, 1, :3]).all()  # brighter scene stays brighter: no per-image normalisation
    assert a[0, 0, 3] == 0 and b[0, 0, 3] == 255


def test_building_heights_prefer_measured_then_floors_then_default():
    import numpy as np

    from replica_pipeline.web_layers import DEFAULT_HEIGHT_M, building_heights

    h, src = building_heights(np.array([12.0, np.nan, np.nan, 0.0]), np.array([2.0, 4.0, np.nan, np.nan]))
    assert h.tolist() == [12.0, 12.0, DEFAULT_HEIGHT_M, DEFAULT_HEIGHT_M]
    assert src.tolist() == [0, 1, 2, 2]


def test_encode_ring_roundtrip():
    from replica_pipeline.web_layers import COORD_SCALE, encode_ring

    origin = (-75.7, 4.8)
    ring = [(-75.69, 4.81), (-75.6899, 4.81), (-75.6899, 4.8101), (-75.69, 4.81)]
    enc = encode_ring(ring, origin)
    x, y = enc[0], enc[1]
    pts = [(x, y)]
    for i in range(2, len(enc), 2):
        x, y = x + enc[i], y + enc[i + 1]
        pts.append((x, y))
    back = [(origin[0] + a * COORD_SCALE, origin[1] + b * COORD_SCALE) for a, b in pts]
    for (a, b), (c, d) in zip(back, ring[:-1], strict=True):
        assert abs(a - c) < 1e-6 and abs(b - d) < 1e-6

"""Integration checks on real outputs. Skipped unless the cached data and outputs exist
(`make pereira` first). They pin facts verified in docs/DATA_SOURCES.md."""

from __future__ import annotations

import json

import pytest

from replica_pipeline.config import get_paths

paths = get_paths()
CELLS = paths.interim / "pereira_cells.parquet"
WEB = paths.web / "pereira"

pytestmark = pytest.mark.skipif(not CELLS.exists(), reason="Pereira outputs not built")


def test_copernicus_counts_match_verified_product() -> None:
    from replica_pipeline.sources import load_cems

    cems = load_cems("pereira")
    counts = cems.damage["damage_gra"].value_counts().to_dict()
    assert counts == {"Damaged": 85, "Destroyed": 76, "Possibly damaged": 21}


def test_cell_table_invariants() -> None:
    import geopandas as gpd

    c = gpd.read_parquet(CELLS)
    assert c["h3"].is_unique
    assert c["frac_analysed"].between(0, 1).all()
    assert (c["n_damaged_any"] == c["n_possibly_damaged"] + c["n_damaged"] + c["n_destroyed"]).all()
    assert (c["y_confirmed"] <= c["y_any"]).all()
    assert int(c["n_damaged_any"].sum()) == 182  # every graded point lands in a cell
    labelled = c[c["labelled"]]
    assert (labelled["n_buildings_analysed"] > 0).all()
    # ShakeMap must vary little inside one city: a guard against sampling the wrong grid.
    assert labelled["mmi"].between(7.5, 8.5).all()


def test_web_outputs_carry_disclaimer_and_provenance() -> None:
    m = json.loads((WEB / "metrics.json").read_text())
    assert "Not for operational use" in m["meta"]["disclaimer"]
    assert any(k.startswith("cems/") for k in m["meta"]["inputs"])
    g = json.loads((WEB / "cells.geojson").read_text())
    assert "Not for operational use" in g["metadata"]["disclaimer"]
    assert len(g["features"]) == m["summary"]["n_cells"]

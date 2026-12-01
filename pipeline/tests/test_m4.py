"""Offline tests for Milestone 4 (calibration, conformal wrappers, fairness metrics)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest
from mapie.classification import SplitConformalClassifier

from replica_pipeline.export import sanitize
from replica_pipeline.fairness import capture_at, ece, reliability, terciles
from replica_pipeline.uncertainty import LABEL, ProbaPassthrough, ValuePassthrough, cross_fitted_calibration


def test_passthroughs_return_their_input() -> None:
    p = ProbaPassthrough().fit(None, None).predict_proba(np.array([[0.2], [0.9]]))
    np.testing.assert_allclose(p, [[0.8, 0.2], [0.1, 0.9]])
    np.testing.assert_allclose(ValuePassthrough().fit(None, None).predict(np.array([[3.0]])), [3.0])


def test_mapie_on_passthrough_covers_at_the_requested_level() -> None:
    rng = np.random.default_rng(0)
    p = rng.uniform(size=4000)
    y = (rng.uniform(size=4000) < p).astype(int)  # perfectly calibrated scores
    scc = SplitConformalClassifier(ProbaPassthrough().fit(None, None), confidence_level=0.9, prefit=True)
    scc.conformalize(p[:2000].reshape(-1, 1), y[:2000])
    _, sets = scc.predict_set(p[2000:].reshape(-1, 1))
    sets = np.asarray(sets)[:, :, 0]
    covered = sets[np.arange(2000), y[2000:]]
    assert covered.mean() == pytest.approx(0.9, abs=0.03)


def test_cross_fitted_calibration_never_uses_a_citys_own_labels() -> None:
    # City "b" has labels that are the exact inverse of its scores. If its own labels leaked into
    # its isotonic map, its calibrated scores would track the inverted labels.
    rng = np.random.default_rng(1)
    rows = []
    for city, invert in (("a", False), ("b", True), ("c", False)):
        s = rng.uniform(size=200)
        y = (s > 0.5).astype(int)
        rows.append(pd.DataFrame({"city": city, LABEL: 1 - y if invert else y, "s": s}))
    train = pd.concat(rows, ignore_index=True)
    cal = cross_fitted_calibration(train, train["s"].to_numpy())
    b = (train["city"] == "b").to_numpy()
    assert np.corrcoef(cal[b], train.loc[b, "s"])[0, 1] > 0.8  # follows a and c, not b's own labels


def test_ece_and_reliability() -> None:
    y = np.array([0, 0, 1, 1])
    assert ece(y, np.array([0.0, 0.0, 1.0, 1.0])) == 0.0
    assert ece(y, np.array([1.0, 1.0, 0.0, 0.0])) == pytest.approx(1.0)
    pts = reliability(np.array([0, 1, 1, 1]), np.array([0.05, 0.95, 0.95, 0.95]), bins=10)
    assert [p["n"] for p in pts] == [1, 3]
    for p in pts:
        lo, hi = p["observed_ci95"]
        assert 0 <= lo <= p["observed"] <= hi <= 1


def test_capture_at() -> None:
    counts = np.array([10.0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    assert capture_at(counts, np.arange(10)[::-1].astype(float), 0.2) == 1.0  # best cell ranked first
    assert capture_at(counts, np.arange(10).astype(float), 0.2) == 0.0
    assert np.isnan(capture_at(np.zeros(5), np.ones(5)))


def test_terciles_handle_missing_and_constant() -> None:
    t = terciles(pd.Series([1.0, 2, 3, 4, 5, 6, np.nan]))
    assert t.tolist() == ["low", "low", "mid", "mid", "high", "high", "unknown"]
    assert set(terciles(pd.Series([1.0, 1, 1]))) == {"unknown"}


def test_sanitize_makes_valid_json() -> None:
    import json

    out = sanitize({"a": float("nan"), "b": [1.0, float("inf")], "c": np.float32(0.5)})
    assert out == {"a": None, "b": [1.0, None], "c": 0.5}
    json.dumps(out, allow_nan=False)

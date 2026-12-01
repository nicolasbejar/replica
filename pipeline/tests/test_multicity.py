"""Offline tests for Milestone 2 validation logic, on synthetic data."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from replica_pipeline import multicity as M
from replica_pipeline.metrics import AUC


def _toy(n_per_city: int = 60, seed: int = 0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    rows = []
    for c in ("a", "b", "c"):
        x = rng.normal(size=n_per_city)
        y = (x + rng.normal(scale=0.8, size=n_per_city) > 0).astype(int)
        for i in range(n_per_city):
            rows.append({"city": c, "block": f"{c}:{i // 6}", "x": x[i], "y_any": y[i]})
    return pd.DataFrame(rows)


def test_loco_never_trains_on_test_city(monkeypatch: pytest.MonkeyPatch) -> None:
    df = _toy()
    seen: list[tuple[set[str], set[str]]] = []

    def spy(
        kind: str, cols: list[str], train: pd.DataFrame, y: np.ndarray, test: pd.DataFrame, seed: int
    ) -> np.ndarray:
        seen.append((set(train["city"]), set(test["city"])))
        return np.zeros(len(test))

    monkeypatch.setattr(M, "fit_predict", spy)
    M.loco_predict(df, "logistic", ["x"], "y_any", seed=0)
    assert len(seen) == 3
    for train_cities, test_cities in seen:
        assert len(test_cities) == 1 and train_cities.isdisjoint(test_cities)


def test_loco_drop_mask_removes_rows(monkeypatch: pytest.MonkeyPatch) -> None:
    df = _toy()
    sizes: dict[str, int] = {}

    def spy(
        kind: str, cols: list[str], train: pd.DataFrame, y: np.ndarray, test: pd.DataFrame, seed: int
    ) -> np.ndarray:
        sizes[test["city"].iloc[0]] = len(train)
        return np.zeros(len(test))

    monkeypatch.setattr(M, "fit_predict", spy)
    drop = {c: np.zeros(len(df), dtype=bool) for c in "abc"}
    drop["a"][df.index[df["city"] == "b"][:10]] = True
    M.loco_predict(df, "logistic", ["x"], "y_any", seed=0, drop=drop)
    assert sizes == {"a": 110, "b": 120, "c": 120}


def test_loco_logistic_learns_signal() -> None:
    df = _toy(n_per_city=120)
    s = M.loco_predict(df, "logistic", ["x"], "y_any", seed=0)
    assert not np.isnan(s).any()
    assert AUC(df["y_any"].to_numpy(), s) > 0.75


def test_macro_bootstrap_point_is_mean_of_city_aucs() -> None:
    df = _toy()
    s = df["x"].to_numpy()
    expected = np.mean([AUC(g["y_any"].to_numpy(), g["x"].to_numpy()) for _, g in df.groupby("city")])
    r = M.macro_bootstrap(df, s, "y_any", AUC, seed=0, n_boot=200)
    assert r["value"] == pytest.approx(expected)
    assert r["ci95"][0] <= r["value"] <= r["ci95"][1]
    d = M.macro_bootstrap(df, s, "y_any", AUC, seed=0, n_boot=100, s_ref=s)
    assert d["value"] == 0 and d["ci95"] == [0.0, 0.0]


def test_lgbm_hyperparameters_are_fixed() -> None:
    p = M.lgbm(0).get_params()
    assert (p["num_leaves"], p["n_estimators"], p["learning_rate"]) == (7, 300, 0.03)

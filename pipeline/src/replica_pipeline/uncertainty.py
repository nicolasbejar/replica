"""Milestone 4: calibrated probabilities, conformal uncertainty, damaged-building counts, SHAP.

Everything is out-of-city. For a held-out city c:

1. Outer models (classifier and Poisson count model) are trained on the labelled cells of the
   other cities and score every cell of c.
2. Inner leave-one-city-out within the training cities gives out-of-sample scores for every
   training cell. These are the only data used to calibrate and conformalize.
3. Isotonic calibration is fitted on the inner scores and applied to c's outer scores. The
   conformity scores of training city d use an isotonic map fitted *without* d (cross-fitting),
   so no score is calibrated on its own label.
4. MAPIE (split conformal, prefit) turns those out-of-sample scores into 90% prediction sets for
   "damage in this cell" and 90% intervals for the number of damaged buildings. We pass the
   precomputed scores through identity estimators so MAPIE never sees in-sample predictions.

Cities are not exchangeable, so the conformal guarantee does not formally carry over to a new
city. Coverage is therefore *measured* per city and per group in `fairness.py`, not assumed.
"""

from __future__ import annotations

import logging
from typing import Any

import numpy as np
import pandas as pd
from lightgbm import LGBMClassifier, LGBMRegressor
from mapie.classification import SplitConformalClassifier
from mapie.regression import SplitConformalRegressor
from sklearn.base import BaseEstimator, ClassifierMixin, RegressorMixin
from sklearn.isotonic import IsotonicRegression

from . import features as F
from .multicity import lgbm

log = logging.getLogger(__name__)

FEATURES = F.SHAKING + F.EXPOSURE + F.CHANGE + F.VULNERABILITY
LABEL = "y_any"
COUNT = "n_damaged_any"
CONFIDENCE = 0.9  # pre-registered level used on the map
LEVELS = (0.5, 0.6, 0.7, 0.8, 0.9)  # reported to show the confidence/decisiveness trade-off
TOP_DRIVERS = 3


class ProbaPassthrough(ClassifierMixin, BaseEstimator):
    """Prefit 'classifier' whose single input column already is P(y = 1)."""

    def fit(self, X: Any, y: Any) -> ProbaPassthrough:
        self.classes_ = np.array([0, 1])
        return self

    def predict_proba(self, X: Any) -> np.ndarray:
        p = np.clip(np.asarray(X, dtype=float).reshape(-1), 0.0, 1.0)
        return np.column_stack([1 - p, p])

    def predict(self, X: Any) -> np.ndarray:
        return (self.predict_proba(X)[:, 1] >= 0.5).astype(int)


class ValuePassthrough(RegressorMixin, BaseEstimator):
    """Prefit 'regressor' whose single input column already is the prediction."""

    def fit(self, X: Any, y: Any) -> ValuePassthrough:
        return self

    def predict(self, X: Any) -> np.ndarray:
        return np.asarray(X, dtype=float).reshape(-1)


def count_model(seed: int) -> LGBMRegressor:
    return LGBMRegressor(
        objective="poisson",
        n_estimators=300,
        learning_rate=0.03,
        num_leaves=7,
        min_child_samples=10,
        subsample=0.8,
        subsample_freq=1,
        colsample_bytree=0.8,
        reg_lambda=1.0,
        random_state=seed,
        verbose=-1,
    )


def _fit_clf(X: pd.DataFrame, y: np.ndarray, seed: int) -> LGBMClassifier:
    return lgbm(seed).fit(X, y)


def _isotonic(scores: np.ndarray, y: np.ndarray) -> IsotonicRegression:
    return IsotonicRegression(y_min=0.0, y_max=1.0, out_of_bounds="clip").fit(scores, y)


def inner_oof(train: pd.DataFrame, cols: list[str], seed: int) -> tuple[np.ndarray, np.ndarray]:
    """Leave-one-city-out scores (probability, expected count) for every training row."""
    p = np.full(len(train), np.nan)
    mu = np.full(len(train), np.nan)
    for d in train["city"].unique():
        te = (train["city"] == d).to_numpy()
        tr = ~te
        y = train.loc[tr, LABEL].to_numpy()
        if len(np.unique(y)) == 2:
            p[te] = np.asarray(_fit_clf(train.loc[tr, cols], y, seed).predict_proba(train.loc[te, cols]))[:, 1]
        mu[te] = count_model(seed).fit(train.loc[tr, cols], train.loc[tr, COUNT]).predict(train.loc[te, cols])
    return p, mu


def cross_fitted_calibration(train: pd.DataFrame, p_inner: np.ndarray) -> np.ndarray:
    """Calibrated inner scores where city d's scores use an isotonic map fitted without d."""
    out = np.full(len(train), np.nan)
    y = train[LABEL].to_numpy()
    for d in train["city"].unique():
        te = (train["city"] == d).to_numpy()
        ok = ~te & ~np.isnan(p_inner)
        out[te] = _isotonic(p_inner[ok], y[ok]).predict(p_inner[te])
    return out


def top_drivers(model: LGBMClassifier, X: pd.DataFrame, k: int = TOP_DRIVERS) -> list[list[dict[str, Any]]]:
    """SHAP values (log-odds) of the model that produced each score; the k largest by magnitude."""
    import shap

    sv = shap.TreeExplainer(model).shap_values(X)
    sv = np.asarray(sv[1] if isinstance(sv, list) else sv)
    if sv.ndim == 3:  # (n, features, classes) in some shap versions
        sv = sv[:, :, 1]
    vals = X.to_numpy(dtype=float)
    out = []
    for i in range(len(X)):
        order = np.argsort(-np.abs(sv[i]))[:k]
        out.append(
            [
                {
                    "feature": X.columns[j],
                    "shap": float(sv[i, j]),
                    "value": None if np.isnan(vals[i, j]) else float(vals[i, j]),
                }
                for j in order
            ]
        )
    return out


def run_nested(full: pd.DataFrame, seed: int) -> pd.DataFrame:
    """Per-cell out-of-city outputs for every cell of every city (labelled or not)."""
    lab = full[full["labelled"]].reset_index(drop=True)
    cols = [c for c in FEATURES if lab[c].notna().any()]
    rows = []
    for c in sorted(full["city"].unique()):
        train = lab[lab["city"] != c].reset_index(drop=True)
        test = full[full["city"] == c].reset_index(drop=True)
        y_tr = train[LABEL].to_numpy()

        clf = _fit_clf(train[cols], y_tr, seed)
        cnt = count_model(seed).fit(train[cols], train[COUNT])
        raw = np.asarray(clf.predict_proba(test[cols]))[:, 1]
        mu = cnt.predict(test[cols])

        p_in, mu_in = inner_oof(train, cols, seed)
        ok = ~np.isnan(p_in)
        iso = _isotonic(p_in[ok], y_tr[ok])
        cal = iso.predict(raw)
        cal_in = cross_fitted_calibration(train, p_in)

        # Conformal classification sets on calibrated, out-of-sample scores.
        okc = ~np.isnan(cal_in)
        scc = SplitConformalClassifier(
            ProbaPassthrough().fit(None, None), confidence_level=list(LEVELS), conformity_score="lac", prefit=True
        )
        scc.conformalize(cal_in[okc].reshape(-1, 1), y_tr[okc])
        _, all_sets = scc.predict_set(cal.reshape(-1, 1))
        all_sets = np.asarray(all_sets)  # (n, classes, levels)
        sets = all_sets[:, :, LEVELS.index(CONFIDENCE)]

        # Conformal intervals for the damaged-building count. Counts are mostly zero and their spread
        # grows with the mean, so we conformalize on the square-root scale (variance-stabilising for
        # Poisson counts) with the absolute score, then square the bounds back.
        scr = SplitConformalRegressor(
            ValuePassthrough(), confidence_level=CONFIDENCE, conformity_score="absolute", prefit=True
        )
        scr.conformalize(np.sqrt(mu_in).reshape(-1, 1), np.sqrt(train[COUNT].to_numpy()))
        _, iv = scr.predict_interval(np.sqrt(mu).reshape(-1, 1))
        iv = np.asarray(iv)[:, :, 0]
        cap = (
            test["n_buildings_analysed"]
            .where(test["n_buildings_analysed"] > 0, test["n_buildings"])
            .fillna(0)
            .to_numpy()
        )
        lo = np.clip(iv[:, 0], 0, None) ** 2
        hi = np.minimum(np.clip(iv[:, 1], 0, None) ** 2, np.maximum(cap, 0))
        hi = np.maximum(hi, lo)

        drivers = top_drivers(clf, test[cols])
        for i in range(len(test)):
            rows.append(
                {
                    "h3": test.at[i, "h3"],
                    "city": c,
                    "p_raw": float(raw[i]),
                    "p_cal": float(cal[i]),
                    "set_no_damage": bool(sets[i, 0]),
                    "set_damage": bool(sets[i, 1]),
                    "count_pred": float(mu[i]),
                    "count_lo": float(lo[i]),
                    "count_hi": float(hi[i]),
                    "drivers": drivers[i],
                    **{
                        f"set_{int(lv * 100)}": int(all_sets[i, 0, k]) + 2 * int(all_sets[i, 1, k])
                        for k, lv in enumerate(LEVELS)
                    },  # 1 = {no damage}, 2 = {damage}, 3 = both, 0 = empty
                }
            )
        log.info("%s: calibrated; conformal threshold set; %d cells scored", c, len(test))
    out = pd.DataFrame(rows)
    out["uncertain"] = out["set_no_damage"] & out["set_damage"]
    out["conformal_state"] = np.select(
        [out["uncertain"], out["set_damage"], out["set_no_damage"]], ["uncertain", "damage", "no_damage"], "empty"
    )
    return out

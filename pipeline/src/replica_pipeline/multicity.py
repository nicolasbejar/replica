"""Milestone 2: all labelled cities, LightGBM, leave-one-city-out validation, label filtering.

Design fixed before looking at results:
- Leave-one-city-out (LOCO) is the primary test: can a model trained elsewhere rank cells in a city
  it has never seen? Pooled spatial-block CV is reported alongside as the optimistic reference.
- Hyperparameters are fixed a priori for ~500 training cells; nothing is tuned on test folds.
- Label-noise experiment: in training cities covered by Microsoft AI for Good, drop cells where
  Copernicus and Microsoft disagree. Control: drop the same number of randomly chosen cells from the
  same pool (repeated), so a gain cannot come merely from having less data.
- Metrics: per-city AUC/AP with block-bootstrap 95% CIs; the macro average across cities is
  bootstrapped by resampling blocks within every city at once.
"""

from __future__ import annotations

import json
import logging
from typing import Any

import numpy as np
import pandas as pd
from lightgbm import LGBMClassifier
from sklearn.model_selection import StratifiedGroupKFold

from . import features as F
from .config import get_paths, load_config
from .evaluate import _logistic, spatial_blocks
from .metrics import AP, AUC, Metric, block_bootstrap_ci

log = logging.getLogger(__name__)

ALL = F.SHAKING + F.EXPOSURE + F.CHANGE + F.VULNERABILITY
EXPERIMENTS: dict[str, tuple[str, list[str]]] = {
    "shaking": ("logistic", F.SHAKING),
    "exposure": ("logistic", F.EXPOSURE),
    "change": ("logistic", F.CHANGE),
    "shaking+exposure+change": ("logistic", F.SHAKING + F.EXPOSURE + F.CHANGE),
    "lgbm_all": ("lgbm", ALL),
    "lgbm_no_vulnerability": ("lgbm", F.SHAKING + F.EXPOSURE + F.CHANGE),
    "control_sar_placebo": ("logistic", F.PLACEBO_SAR),
}
LABELS = ("y_any", "y_confirmed")


def lgbm(seed: int) -> LGBMClassifier:
    return LGBMClassifier(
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


def make_model(kind: str, seed: int) -> Any:
    return lgbm(seed) if kind == "lgbm" else _logistic()


def load_all(cities: list[str]) -> pd.DataFrame:
    cfg = load_config()
    frames = []
    for city in cities:
        t = F.load_city_table(city)
        cent = t.to_crs(cfg["grid"]["metric_crs"]).geometry.centroid
        blocks = spatial_blocks(cent.x.to_numpy(), cent.y.to_numpy(), cfg["evaluation"]["spatial_block_km"] * 1000)
        t["block"] = [f"{city}:{b}" for b in blocks]
        frames.append(pd.DataFrame(t.drop(columns="geometry")))
    return pd.concat(frames, ignore_index=True)


def _usable(df: pd.DataFrame, cols: list[str]) -> list[str]:
    return [c for c in cols if c in df.columns and df[c].notna().any()]


def fit_predict(
    kind: str, cols: list[str], train: pd.DataFrame, y: np.ndarray, test: pd.DataFrame, seed: int
) -> np.ndarray:
    if len(np.unique(y)) < 2:
        return np.full(len(test), np.nan)
    model = make_model(kind, seed).fit(train[cols], y)
    return np.asarray(model.predict_proba(test[cols])[:, 1])


def loco_predict(
    df: pd.DataFrame, kind: str, cols: list[str], label: str, seed: int, drop: dict[str, np.ndarray] | None = None
) -> np.ndarray:
    """Out-of-city predictions. `drop[city]` is a boolean mask of training rows to exclude when
    `city` is the held-out city (used by the label-filtering experiment)."""
    oof = np.full(len(df), np.nan)
    for city in df["city"].unique():
        test = (df["city"] == city).to_numpy()
        train = ~test
        if drop is not None:
            train &= ~drop[city]
        oof[test] = fit_predict(kind, cols, df[train], df.loc[train, label].to_numpy(), df[test], seed)
    return oof


def loco_predict_all_cells(full: pd.DataFrame, kind: str, cols: list[str], label: str, seed: int) -> np.ndarray:
    """Score every cell of each city (labelled or not) with a model trained only on the labelled
    cells of the other cities. Used for the map; metrics use labelled cells only."""
    out = np.full(len(full), np.nan)
    lab = full["labelled"].to_numpy(dtype=bool)
    for city in full["city"].unique():
        test = (full["city"] == city).to_numpy()
        train = lab & ~test
        out[test] = fit_predict(kind, cols, full[train], full.loc[train, label].to_numpy(), full[test], seed)
    return out


def pooled_block_predict(
    df: pd.DataFrame, kind: str, cols: list[str], label: str, seed: int, n_folds: int
) -> np.ndarray:
    y = df[label].to_numpy()
    cv = StratifiedGroupKFold(n_splits=n_folds, shuffle=True, random_state=seed)
    oof = np.full(len(df), np.nan)
    for tr, te in cv.split(df, y, df["block"]):
        oof[te] = fit_predict(kind, cols, df.iloc[tr], y[tr], df.iloc[te], seed)
    return oof


def per_city_scores(df: pd.DataFrame, s: np.ndarray, label: str, seed: int, n_boot: int) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for city in sorted(df["city"].unique()):
        m = (df["city"] == city).to_numpy()
        y, g = df.loc[m, label].to_numpy(), df.loc[m, "block"].to_numpy()
        res: dict[str, Any] = {"n": int(m.sum()), "n_positive": int(y.sum()), "n_blocks": int(len(np.unique(g)))}
        for name, metric in (("auc", AUC), ("ap", AP)):
            p, lo, hi = block_bootstrap_ci(y, s[m], g, metric, n_boot=n_boot, seed=seed)
            res[name] = {"value": p, "ci95": [lo, hi]}
        out[city] = res
    return out


def macro_bootstrap(
    df: pd.DataFrame, s: np.ndarray, label: str, metric: Metric, seed: int, n_boot: int, s_ref: np.ndarray | None = None
) -> dict[str, Any]:
    """Macro average of `metric` over cities (or of metric(s) - metric(s_ref)), with a bootstrap that
    resamples blocks within each city. Cities where the metric is undefined are skipped."""
    rng = np.random.default_rng(seed)
    cities = sorted(df["city"].unique())
    idx = {c: np.flatnonzero((df["city"] == c).to_numpy()) for c in cities}
    y_all, g_all = df[label].to_numpy(), df["block"].to_numpy()

    def value(sel: dict[str, np.ndarray]) -> float:
        vals = []
        for c in cities:
            i = sel[c]
            v = metric(y_all[i], s[i])
            if s_ref is not None:
                v -= metric(y_all[i], s_ref[i])
            if not np.isnan(v):
                vals.append(v)
        return float(np.mean(vals)) if vals else float("nan")

    point = value(idx)
    if n_boot == 0:
        return {"value": point}
    by_block = {c: {b: idx[c][g_all[idx[c]] == b] for b in np.unique(g_all[idx[c]])} for c in cities}
    stats = []
    for _ in range(n_boot):
        sel = {}
        for c in cities:
            blocks = list(by_block[c])
            pick = rng.choice(len(blocks), size=len(blocks), replace=True)
            sel[c] = np.concatenate([by_block[c][blocks[k]] for k in pick])
        v = value(sel)
        if not np.isnan(v):
            stats.append(v)
    lo, hi = np.quantile(stats, [0.025, 0.975])
    out: dict[str, Any] = {"value": point, "ci95": [float(lo), float(hi)]}
    if s_ref is not None:
        out["p_le_0"] = float(np.mean(np.array(stats) <= 0))
    return out


def label_filter_experiment(df: pd.DataFrame, label: str, seed: int, n_boot: int, n_random: int) -> dict[str, Any]:
    kind, cols = EXPERIMENTS["lgbm_all"]
    cols = _usable(df, cols)
    covered = (df["ms_frac_valid"] >= 0.99).to_numpy() & df["ms_y"].notna().to_numpy()
    disagree = covered & (df[label].to_numpy() != df["ms_y"].fillna(-1).to_numpy())
    cities = df["city"].unique()

    base = loco_predict(df, kind, cols, label, seed)
    drop_f = {c: disagree & (df["city"] != c).to_numpy() for c in cities}
    filt = loco_predict(df, kind, cols, label, seed, drop=drop_f)

    rng = np.random.default_rng(seed)
    random_runs = []
    for r in range(n_random):
        drop_r = {}
        for c in cities:
            pool = np.flatnonzero(covered & (df["city"] != c).to_numpy())
            k = int(drop_f[c].sum())
            m = np.zeros(len(df), dtype=bool)
            m[rng.choice(pool, size=min(k, len(pool)), replace=False)] = True
            drop_r[c] = m
        random_runs.append(loco_predict(df, kind, cols, label, seed + r + 1, drop=drop_r))
    rand_mean = np.nanmean(np.vstack(random_runs), axis=0)

    per_rand_macro = [macro_bootstrap(df, rr, label, AUC, seed, 0)["value"] for rr in random_runs]
    filt_macro = macro_bootstrap(df, filt, label, AUC, seed, 0)["value"]
    return {
        "model": "lgbm_all",
        "n_training_cells_with_microsoft_coverage": int(covered.sum()),
        "n_disagreeing_cells": int(disagree.sum()),
        "disagreement_by_city": {c: int((disagree & (df["city"] == c).to_numpy()).sum()) for c in cities},
        "macro_auc": {
            "all_labels": macro_bootstrap(df, base, label, AUC, seed, n_boot),
            "agreement_filtered": macro_bootstrap(df, filt, label, AUC, seed, n_boot),
            "random_removal_mean_prediction": macro_bootstrap(df, rand_mean, label, AUC, seed, n_boot),
            "random_removal_runs": {
                "n": n_random,
                "min": float(np.min(per_rand_macro)),
                "max": float(np.max(per_rand_macro)),
                "mean": float(np.mean(per_rand_macro)),
                # Like-for-like: share of single random-removal models at least as good as the filtered one.
                "share_ge_filtered": float(np.mean(np.array(per_rand_macro) >= filt_macro)),
            },
        },
        "differences": {
            "filtered_minus_all": macro_bootstrap(df, filt, label, AUC, seed, n_boot, s_ref=base),
            "filtered_minus_random": macro_bootstrap(df, filt, label, AUC, seed, n_boot, s_ref=rand_mean),
        },
        "per_city_auc": {
            "all_labels": {k: v["auc"] for k, v in per_city_scores(df, base, label, seed, n_boot).items()},
            "agreement_filtered": {k: v["auc"] for k, v in per_city_scores(df, filt, label, seed, n_boot).items()},
        },
    }


def run_multicity() -> dict[str, Any]:
    cfg = load_config()
    ev = cfg["evaluation"]
    seed, n_boot = int(ev["seed"]), int(ev.get("n_boot_multicity", 1000))
    cities = list(cfg["cities"])
    full = load_all(cities)
    df = full[full["labelled"]].reset_index(drop=True)
    results: dict[str, Any] = {
        "cities": {
            c: {
                "n_labelled": int((df["city"] == c).sum()),
                "n_positive_any": int(df.loc[df["city"] == c, "y_any"].sum()),
                "n_positive_confirmed": int(df.loc[df["city"] == c, "y_confirmed"].sum()),
                "sdi_median": float(df.loc[df["city"] == c, "sdi"].median()),
                "s2_valid_frac_mean": float(df.loc[df["city"] == c, "s2_valid_frac"].fillna(0).mean()),
            }
            for c in cities
        },
        "labels": {},
    }
    preds = pd.DataFrame({"h3": df["h3"], "city": df["city"]})
    for label in LABELS:
        res: dict[str, Any] = {"loco": {}, "pooled_block_cv": {}}
        loco_scores: dict[str, np.ndarray] = {}
        for name, (kind, cols) in EXPERIMENTS.items():
            use = _usable(df, cols)
            s = loco_predict(df, kind, use, label, seed)
            loco_scores[name] = s
            preds[f"loco_{name}__{label}"] = s
            res["loco"][name] = {
                "features": use,
                "macro_auc": macro_bootstrap(df, s, label, AUC, seed, n_boot),
                "per_city": per_city_scores(df, s, label, seed, n_boot),
            }
            log.info("%s LOCO %-24s macro AUC %.3f", label, name, res["loco"][name]["macro_auc"]["value"])
        for name in ("shaking", "lgbm_all"):
            kind, cols = EXPERIMENTS[name]
            s = pooled_block_predict(df, kind, _usable(df, cols), label, seed, int(ev["n_folds"]))
            res["pooled_block_cv"][name] = {
                "macro_auc": macro_bootstrap(df, s, label, AUC, seed, n_boot),
                "per_city": per_city_scores(df, s, label, seed, n_boot),
            }
        res["loco_differences"] = {
            "lgbm_all_minus_shaking": macro_bootstrap(
                df, loco_scores["lgbm_all"], label, AUC, seed, n_boot, s_ref=loco_scores["shaking"]
            ),
            "change_minus_placebo": macro_bootstrap(
                df, loco_scores["change"], label, AUC, seed, n_boot, s_ref=loco_scores["control_sar_placebo"]
            ),
            "lgbm_all_minus_no_vulnerability": macro_bootstrap(
                df, loco_scores["lgbm_all"], label, AUC, seed, n_boot, s_ref=loco_scores["lgbm_no_vulnerability"]
            ),
        }
        res["label_filtering"] = label_filter_experiment(df, label, seed, n_boot, int(ev.get("n_random_removal", 20)))
        results["labels"][label] = res

    interim = get_paths().interim
    kind, cols = EXPERIMENTS["lgbm_all"]
    all_cells = pd.DataFrame({"h3": full["h3"], "city": full["city"], "labelled": full["labelled"]})
    for label in LABELS:
        all_cells[f"loco_lgbm_all__{label}"] = loco_predict_all_cells(full, kind, _usable(df, cols), label, seed)
    all_cells.to_parquet(interim / "multicity_all_cells.parquet")
    preds.to_parquet(interim / "multicity_oof.parquet")
    (interim / "multicity_metrics.json").write_text(json.dumps(results, indent=2, default=float))
    return results

"""Single-city baselines with spatial cross-validation (Milestone 1).

Every model is scored out-of-fold: cells are grouped into square spatial blocks and whole blocks
are held out together, so neighbouring cells never sit on both sides of a split. Hyperparameters
are fixed in advance (no tuning on test folds). Multi-city LightGBM and leave-one-city-out
validation are Milestone 2.
"""

from __future__ import annotations

import json
import logging
from typing import Any

import numpy as np
import pandas as pd
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import FunctionTransformer, StandardScaler

from . import features as F
from .config import get_paths, load_config
from .metrics import AP, AUC, agreement, block_bootstrap_ci, brier, paired_block_bootstrap_diff

log = logging.getLogger(__name__)

# Feature sets for logistic baselines. Counts are log-transformed inside the pipeline.
MODELS: dict[str, list[str]] = {
    "shaking": F.SHAKING,
    "exposure": F.EXPOSURE,
    "change": F.CHANGE,
    "sar": F.SAR,
    "optical": F.OPTICAL,
    "shaking+exposure+change": F.SHAKING + F.EXPOSURE + F.CHANGE,
}
# Diagnostics that guard against fooling ourselves; reported next to the baselines.
CONTROLS: dict[str, list[str]] = {
    # If coordinates alone predict as well as satellite change, the CV is leaking spatial trend.
    "control_location_only": F.LOCATION,
    # Same SAR features computed on a fake, earlier event (all scenes pre-event).
    "control_sar_placebo": F.PLACEBO_SAR,
}
# Raw single-variable scores (no fitting) give a transparent reference.
RAW_SCORES = {
    "mmi_raw": "mmi",
    "n_buildings_raw": "n_buildings",
    "s1_vv_absz_raw": "s1_vv_absz_mean",
    "control_placebo_s1_vv_absz_raw": "placebo_s1_vv_absz_mean",
}


def spatial_blocks(x_m: np.ndarray, y_m: np.ndarray, size_m: float) -> np.ndarray:
    bx = np.floor(np.asarray(x_m) / size_m).astype(int)
    by = np.floor(np.asarray(y_m) / size_m).astype(int)
    return np.array([f"{a}_{b}" for a, b in zip(bx, by, strict=True)])


def _logistic() -> Any:
    return make_pipeline(
        SimpleImputer(strategy="median"),
        FunctionTransformer(np.asinh),  # tames heavy tails (counts, reflectance) and keeps sign
        StandardScaler(),
        LogisticRegression(C=1.0, max_iter=2000),
    )


def oof_predict(X: pd.DataFrame, y: np.ndarray, groups: np.ndarray, n_folds: int, seed: int) -> np.ndarray:
    n_groups = len(np.unique(groups))
    folds = min(n_folds, n_groups)
    cv = StratifiedGroupKFold(n_splits=folds, shuffle=True, random_state=seed)
    oof = np.full(len(y), np.nan)
    for train, test in cv.split(X, y, groups):
        if len(np.unique(y[train])) < 2:
            continue
        model = _logistic().fit(X.iloc[train], y[train])
        oof[test] = model.predict_proba(X.iloc[test])[:, 1]
    return oof


def _score(y: np.ndarray, s: np.ndarray, groups: np.ndarray, seed: int, with_brier: bool) -> dict[str, Any]:
    out: dict[str, Any] = {"n": int((~np.isnan(s)).sum())}
    for name, m in (("auc", AUC), ("ap", AP)):
        p, lo, hi = block_bootstrap_ci(y, s, groups, m, seed=seed)
        out[name] = {"value": p, "ci95": [lo, hi]}
    if with_brier:
        ok = ~np.isnan(s)
        out["brier"] = brier(y[ok], s[ok])
    return out


def evaluate_city(city: str) -> dict[str, Any]:
    cfg = load_config()
    ev = cfg["evaluation"]
    seed = int(ev["seed"])
    t = F.load_city_table(city)
    t_m = t.to_crs(cfg["grid"]["metric_crs"])
    cent = t_m.geometry.centroid
    t["block"] = spatial_blocks(cent.x.to_numpy(), cent.y.to_numpy(), ev["spatial_block_km"] * 1000)
    L = t[t["labelled"]].reset_index(drop=True)
    groups = L["block"].to_numpy()

    results: dict[str, Any] = {
        "city": city,
        "unit": f"H3 resolution {cfg['grid']['h3_resolution']}",
        "n_cells_total": int(len(t)),
        "n_labelled": int(len(L)),
        "n_blocks": int(len(np.unique(groups))),
        "spatial_block_km": ev["spatial_block_km"],
        "labels": {},
    }
    oof_table = pd.DataFrame({"h3": L["h3"]})
    for label in ("y_any", "y_confirmed"):
        y = L[label].to_numpy()
        res: dict[str, Any] = {"prevalence": float(y.mean()), "n_positive": int(y.sum()), "models": {}}
        for name, cols in {**MODELS, **CONTROLS}.items():
            usable = [c for c in cols if c in L.columns and L[c].notna().any()]
            if not usable:
                continue
            oof = oof_predict(L[usable], y, groups, ev["n_folds"], seed)
            res["models"][name] = {"features": usable, **_score(y, oof, groups, seed, with_brier=True)}
            oof_table[f"p_{name}__{label}"] = oof
        for name, col in RAW_SCORES.items():
            s = L[col].to_numpy(dtype=float)
            res["models"][name] = {"features": [col], **_score(y, s, groups, seed, with_brier=False)}

        # Paired comparisons on identical bootstrap resamples.
        comparisons = {
            "sar_vs_placebo": ("sar", "control_sar_placebo"),
            "change_vs_shaking": ("change", "shaking"),
            "combined_vs_shaking": ("shaking+exposure+change", "shaking"),
        }
        res["paired_auc_differences"] = {}
        for cname, (a, b) in comparisons.items():
            ca, cb = f"p_{a}__{label}", f"p_{b}__{label}"
            if ca in oof_table and cb in oof_table:
                res["paired_auc_differences"][cname] = paired_block_bootstrap_diff(
                    y, oof_table[ca].to_numpy(), oof_table[cb].to_numpy(), groups, AUC, seed=seed
                )
                log.info("  paired %s: %s", cname, res["paired_auc_differences"][cname])

        # Microsoft AI for Good baseline, only on cells fully inside its assessed area.
        if L["ms_frac_valid"].notna().any():
            full = (L["ms_frac_valid"] >= 0.99).to_numpy()
            ms_score = L["ms_n_damaged"].to_numpy(dtype=float)
            sub: dict[str, Any] = {
                "n_cells_full_coverage": int(full.sum()),
                "microsoft_n_damaged_raw": _score(y[full], ms_score[full], groups[full], seed, with_brier=False),
                "agreement_with_copernicus": agreement(y[full], L.loc[full, "ms_y"].to_numpy()),
            }
            # Same subset for our models, so the comparison is like-for-like.
            for name in MODELS:
                s = oof_table[f"p_{name}__{label}"].to_numpy()
                sub[name] = _score(y[full], s[full], groups[full], seed, with_brier=False)
            res["microsoft_subset"] = sub
        results["labels"][label] = res

    interim = get_paths().interim
    oof_table.to_parquet(interim / f"{city}_oof.parquet")
    (interim / f"{city}_metrics.json").write_text(json.dumps(results, indent=2, default=float))
    _log_summary(results)
    return results


def _log_summary(r: dict[str, Any]) -> None:
    for label, res in r["labels"].items():
        log.info("%s  prevalence=%.2f (n=%d)", label, res["prevalence"], r["n_labelled"])
        for name, m in res["models"].items():
            a = m["auc"]
            log.info("  %-26s AUC %.3f [%.3f, %.3f]  AP %.3f", name, a["value"], *a["ci95"], m["ap"]["value"])

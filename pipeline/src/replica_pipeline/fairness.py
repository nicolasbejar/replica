"""Milestone 4: fairness audit, calibration diagnostics and prioritization evaluation.

Groups:
- city: the five labelled cities;
- sdi_within: Service Deprivation Index tercile *within each city*, so poverty is compared with
  city held fixed (otherwise SDI and city are almost the same variable);
- sdi_global: SDI tercile across all labelled cells.
Rural vs urban cannot be audited: every Copernicus label is urban.

Every metric gets a 95% block-bootstrap interval (resampling 1 km blocks within the group).
"""

from __future__ import annotations

import json
import logging
from collections.abc import Callable
from typing import Any

import numpy as np
import pandas as pd

from .config import get_paths, load_config
from .metrics import AUC
from .multicity import load_all
from .uncertainty import CONFIDENCE, COUNT, LABEL, LEVELS, run_nested

log = logging.getLogger(__name__)
THRESHOLD = 0.5  # decision threshold on the calibrated probability for recall/precision
CAPTURE_SHARE = 0.2  # share of cells a team could visit first
N_BOOT = 1000


# --------------------------------------------------------------------------- metrics


def ece(y: np.ndarray, p: np.ndarray, bins: int = 5) -> float:
    """Expected calibration error with equal-width bins."""
    edges = np.linspace(0, 1, bins + 1)
    idx = np.clip(np.digitize(p, edges[1:-1]), 0, bins - 1)
    total = 0.0
    for b in range(bins):
        m = idx == b
        if m.any():
            total += m.mean() * abs(p[m].mean() - y[m].mean())
    return float(total)


def capture_at(count_true: np.ndarray, score: np.ndarray, share: float = CAPTURE_SHARE) -> float:
    """Fraction of all damaged buildings that fall in the top `share` of cells ranked by `score`."""
    total = count_true.sum()
    if total == 0:
        return float("nan")
    k = max(1, int(round(share * len(score))))
    order = np.lexsort((np.arange(len(score)), -score))  # deterministic ties
    return float(count_true[order[:k]].sum() / total)


def group_metrics(g: pd.DataFrame) -> dict[str, float]:
    y = g[LABEL].to_numpy()
    p = g["p_cal"].to_numpy()
    pred = p >= THRESHOLD
    tp = int((pred & (y == 1)).sum())
    covered = ((y == 1) & g["set_damage"].to_numpy()) | ((y == 0) & g["set_no_damage"].to_numpy())
    cnt = g[COUNT].to_numpy()
    return {
        "n": float(len(g)),
        "prevalence": float(y.mean()),
        "mean_predicted": float(p.mean()),
        "calibration_in_the_large": float(p.mean() - y.mean()),
        "auc": AUC(y, g["p_raw"].to_numpy()),
        "brier": float(np.mean((p - y) ** 2)),
        "ece": ece(y, p),
        "recall": tp / int((y == 1).sum()) if (y == 1).any() else float("nan"),
        "precision": tp / int(pred.sum()) if pred.any() else float("nan"),
        "flagged_share": float(pred.mean()),
        "conformal_coverage": float(covered.mean()),
        "uncertain_share": float(g["uncertain"].mean()),
        "count_interval_coverage": float(((cnt >= g["count_lo"]) & (cnt <= g["count_hi"])).mean()),
    }


def bootstrap(
    g: pd.DataFrame, fn: Callable[[pd.DataFrame], dict[str, float]], seed: int, n_boot: int = N_BOOT
) -> dict[str, dict[str, Any]]:
    point = fn(g)
    blocks = g["block"].to_numpy()
    uniq = np.unique(blocks)
    idx = {b: np.flatnonzero(blocks == b) for b in uniq}
    rng = np.random.default_rng(seed)
    samples: dict[str, list[float]] = {k: [] for k in point}
    for _ in range(n_boot):
        pick = np.concatenate([idx[b] for b in rng.choice(uniq, size=len(uniq), replace=True)])
        for k, v in fn(g.iloc[pick]).items():
            if not np.isnan(v):
                samples[k].append(v)
    out = {}
    for k, v in point.items():
        s = samples[k]
        lo, hi = np.quantile(s, [0.025, 0.975]) if len(s) > 10 else (np.nan, np.nan)
        out[k] = {"value": v, "ci95": [float(lo), float(hi)]}
    return out


def terciles(x: pd.Series) -> pd.Series:
    """'low' / 'mid' / 'high' tercile labels; 'unknown' where x is missing or constant."""
    out = pd.Series("unknown", index=x.index, dtype=object)
    ok = x.notna()
    if ok.sum() >= 3 and x[ok].nunique() >= 3:
        out[ok] = pd.qcut(x[ok].rank(method="first"), 3, labels=["low", "mid", "high"]).astype(str)
    return out


def reliability(y: np.ndarray, p: np.ndarray, bins: int = 10) -> list[dict[str, Any]]:
    """Reliability-diagram points with Wilson 95% intervals for the observed rate."""
    edges = np.linspace(0, 1, bins + 1)
    idx = np.clip(np.digitize(p, edges[1:-1]), 0, bins - 1)
    out = []
    for b in range(bins):
        m = idx == b
        n = int(m.sum())
        if n == 0:
            continue
        k = float(y[m].sum())
        z = 1.96
        phat = k / n
        den = 1 + z**2 / n
        centre = (phat + z**2 / (2 * n)) / den
        half = z * np.sqrt(phat * (1 - phat) / n + z**2 / (4 * n**2)) / den
        out.append(
            {
                "bin_lo": float(edges[b]),
                "bin_hi": float(edges[b + 1]),
                "n": n,
                "mean_predicted": float(p[m].mean()),
                "observed": phat,
                "observed_ci95": [float(max(0, centre - half)), float(min(1, centre + half))],
            }
        )
    return out


# --------------------------------------------------------------------------- prioritization


def prioritization(L: pd.DataFrame, seed: int) -> dict[str, Any]:
    sdi = L["sdi"].fillna(L["sdi"].median()).to_numpy()
    scores = {
        "model_expected_count": L["count_pred"].to_numpy(),
        "model_count_x_(1+sdi)": L["count_pred"].to_numpy() * (1 + sdi),
        "model_calibrated_probability": L["p_cal"].to_numpy(),
        "baseline_shaking_mmi": L["mmi"].fillna(0).to_numpy(),
        "baseline_exposure_buildings": L["n_buildings_analysed"].to_numpy(dtype=float),
        "oracle_true_count": L[COUNT].to_numpy(dtype=float),
    }
    out: dict[str, Any] = {"share_of_cells": CAPTURE_SHARE, "random_expectation": CAPTURE_SHARE, "per_city": {}}
    for city, g in L.groupby("city"):
        m = (L["city"] == city).to_numpy()
        res = {}
        for name, s in scores.items():
            sub = g.assign(_s=s[m])
            res[name] = bootstrap(
                sub, lambda d: {"capture": capture_at(d[COUNT].to_numpy(dtype=float), d["_s"].to_numpy())}, seed
            )["capture"]
        out["per_city"][city] = res
    out["macro"] = {
        name: float(np.nanmean([out["per_city"][c][name]["value"] for c in out["per_city"]])) for name in scores
    }
    return out


# --------------------------------------------------------------------------- orchestration


def run_m4() -> dict[str, Any]:
    cfg = load_config()
    seed = int(cfg["evaluation"]["seed"])
    full = load_all(list(cfg["cities"]))
    cells = run_nested(full, seed)
    tab = full.merge(cells, on=["h3", "city"], how="left")
    L = tab[tab["labelled"]].reset_index(drop=True)
    L["sdi_within"] = L.groupby("city")["sdi"].transform(terciles)
    L["sdi_global"] = terciles(L["sdi"])

    audit: dict[str, Any] = {}
    for grouping in ("city", "sdi_within", "sdi_global"):
        audit[grouping] = {str(k): bootstrap(g, group_metrics, seed) for k, g in L.groupby(grouping) if len(g) >= 10}
        log.info("audit %s: %s", grouping, list(audit[grouping]))
    overall = bootstrap(L, group_metrics, seed)

    y, p = L[LABEL].to_numpy(), L["p_cal"].to_numpy()
    sweep = []
    for lv in LEVELS:
        code = L[f"set_{int(lv * 100)}"].to_numpy()
        has0, has1 = (code & 1) > 0, (code & 2) > 0
        sweep.append(
            {
                "confidence": lv,
                "coverage": float((((y == 1) & has1) | ((y == 0) & has0)).mean()),
                "decisive_share": float((has0 ^ has1).mean()),
                "both_share": float((has0 & has1).mean()),
                "empty_share": float((~has0 & ~has1).mean()),
                "per_city_coverage": {
                    c: float(
                        (
                            ((g[LABEL] == 1) & ((g[f"set_{int(lv * 100)}"] & 2) > 0))
                            | ((g[LABEL] == 0) & ((g[f"set_{int(lv * 100)}"] & 1) > 0))
                        ).mean()
                    )
                    for c, g in L.groupby("city")
                },
            }
        )

    results = {
        "label": LABEL,
        "confidence": CONFIDENCE,
        "threshold": THRESHOLD,
        "overall": overall,
        "audit": audit,
        "reliability": {
            "calibrated": reliability(y, p),
            "uncalibrated": reliability(y, L["p_raw"].to_numpy()),
            "by_city": {
                c: reliability(g[LABEL].to_numpy(), g["p_cal"].to_numpy(), bins=5) for c, g in L.groupby("city")
            },
        },
        "conformal_sweep": sweep,
        "prioritization": prioritization(L, seed),
        "counts": {
            c: {
                "graded": int(g[COUNT].sum()),
                "predicted": float(g["count_pred"].sum()),
                "predicted_lo": float(g["count_lo"].sum()),
                "predicted_hi": float(g["count_hi"].sum()),
            }
            for c, g in L.groupby("city")
        },
        "notes": {
            "rural": "Not auditable: all Copernicus labels are urban.",
            "exchangeability": "Cities are not exchangeable; conformal coverage is measured, not guaranteed.",
            "count_interval_sums": "Sums of per-cell interval bounds are not a valid interval for the total.",
        },
    }
    interim = get_paths().interim
    cells.to_parquet(interim / "m4_cells.parquet")
    (interim / "m4_metrics.json").write_text(json.dumps(results, indent=2, default=float))
    return results

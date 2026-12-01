"""Metrics with uncertainty. Small samples make point estimates misleading, so every headline
number comes with a block-bootstrap 95% interval (resampling spatial blocks, not cells)."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import numpy as np
from sklearn.metrics import average_precision_score, brier_score_loss, cohen_kappa_score, roc_auc_score

Metric = Callable[[np.ndarray, np.ndarray], float]


def _safe(metric: Metric) -> Metric:
    def f(y: np.ndarray, s: np.ndarray) -> float:
        if len(np.unique(y)) < 2:
            return float("nan")
        return float(metric(y, s))

    return f


AUC: Metric = _safe(roc_auc_score)
AP: Metric = _safe(average_precision_score)


def brier(y: np.ndarray, p: np.ndarray) -> float:
    return float(brier_score_loss(y, np.clip(p, 0, 1)))


def block_bootstrap_ci(
    y: np.ndarray,
    s: np.ndarray,
    groups: np.ndarray,
    metric: Metric,
    n_boot: int = 2000,
    seed: int = 0,
    alpha: float = 0.05,
) -> tuple[float, float, float]:
    """Point estimate and percentile CI, resampling whole spatial blocks with replacement."""
    y, s, groups = np.asarray(y), np.asarray(s, dtype=float), np.asarray(groups)
    ok = ~np.isnan(s)
    y, s, groups = y[ok], s[ok], groups[ok]
    point = metric(y, s)
    uniq = np.unique(groups)
    idx_by_group = {g: np.flatnonzero(groups == g) for g in uniq}
    rng = np.random.default_rng(seed)
    stats = []
    for _ in range(n_boot):
        pick = rng.choice(uniq, size=len(uniq), replace=True)
        idx = np.concatenate([idx_by_group[g] for g in pick])
        v = metric(y[idx], s[idx])
        if not np.isnan(v):
            stats.append(v)
    if not stats:
        return point, float("nan"), float("nan")
    lo, hi = np.quantile(stats, [alpha / 2, 1 - alpha / 2])
    return point, float(lo), float(hi)


def agreement(a: np.ndarray, b: np.ndarray) -> dict[str, float]:
    """Agreement between two binary labelings (e.g. Copernicus vs Microsoft)."""
    a, b = np.asarray(a).astype(int), np.asarray(b).astype(int)
    tp = int(((a == 1) & (b == 1)).sum())
    fp = int(((a == 0) & (b == 1)).sum())
    fn = int(((a == 1) & (b == 0)).sum())
    tn = int(((a == 0) & (b == 0)).sum())
    n = len(a)
    return {
        "n": n,
        "both_damaged": tp,
        "only_b": fp,
        "only_a": fn,
        "both_undamaged": tn,
        "observed_agreement": (tp + tn) / n if n else float("nan"),
        "cohen_kappa": float(cohen_kappa_score(a, b)) if n and len(np.unique(np.r_[a, b])) > 1 else float("nan"),
        "b_precision_vs_a": tp / (tp + fp) if tp + fp else float("nan"),
        "b_recall_vs_a": tp / (tp + fn) if tp + fn else float("nan"),
    }


def paired_block_bootstrap_diff(
    y: np.ndarray,
    s_a: np.ndarray,
    s_b: np.ndarray,
    groups: np.ndarray,
    metric: Metric,
    n_boot: int = 2000,
    seed: int = 0,
    alpha: float = 0.05,
) -> dict[str, Any]:
    """metric(a) - metric(b) on the same resampled blocks; P(diff <= 0) as a one-sided check."""
    y, groups = np.asarray(y), np.asarray(groups)
    s_a, s_b = np.asarray(s_a, dtype=float), np.asarray(s_b, dtype=float)
    ok = ~(np.isnan(s_a) | np.isnan(s_b))
    y, s_a, s_b, groups = y[ok], s_a[ok], s_b[ok], groups[ok]
    point = metric(y, s_a) - metric(y, s_b)
    uniq = np.unique(groups)
    idx_by_group = {g: np.flatnonzero(groups == g) for g in uniq}
    rng = np.random.default_rng(seed)
    diffs = []
    for _ in range(n_boot):
        idx = np.concatenate([idx_by_group[g] for g in rng.choice(uniq, size=len(uniq), replace=True)])
        d = metric(y[idx], s_a[idx]) - metric(y[idx], s_b[idx])
        if not np.isnan(d):
            diffs.append(d)
    lo, hi = np.quantile(diffs, [alpha / 2, 1 - alpha / 2])
    return {"diff": float(point), "ci95": [float(lo), float(hi)], "p_diff_le_0": float(np.mean(np.array(diffs) <= 0))}

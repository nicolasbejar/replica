"""Transfer experiment helpers: metrics must match sklearn, subsets must respect the design."""

import numpy as np
from sklearn.metrics import average_precision_score

from replica_pipeline.transfer import ap, draw_subset, ece, f1_at


def test_ap_matches_sklearn_including_ties():
    rng = np.random.default_rng(0)
    for _ in range(200):
        n = int(rng.integers(5, 60))
        y = rng.integers(0, 2, n)
        if y.sum() == 0:
            y[0] = 1
        s = np.round(rng.random(n), 1)  # many ties
        assert abs(ap(y, s) - average_precision_score(y, s)) < 1e-12


def test_ap_without_positives_is_nan():
    assert np.isnan(ap(np.zeros(5), np.arange(5.0)))


def test_subset_is_stratified_with_both_classes():
    y = np.array([1] * 30 + [0] * 270)
    rng = np.random.default_rng(1)
    for frac in (0.05, 0.10, 0.25, 0.5):
        idx = draw_subset(y, frac, rng)
        assert len(idx) == max(4, round(frac * len(y)))
        assert len(set(idx)) == len(idx)
        assert y[idx].sum() >= 2 and (1 - y[idx]).sum() >= 2
    assert len(draw_subset(y, 1.0, rng)) == len(y)


def test_f1_and_ece_simple_cases():
    y = np.array([1, 1, 0, 0])
    assert f1_at(y, np.array([0.9, 0.6, 0.1, 0.2])) == 1.0
    assert f1_at(y, np.array([0.1, 0.2, 0.3, 0.4])) == 0.0
    assert ece(y, y.astype(float)) == 0.0
    assert ece(np.array([1, 0]), np.array([0.5, 0.5])) == 0.0  # calibrated within the bin
    assert abs(ece(np.array([1, 1]), np.array([0.5, 0.5])) - 0.5) < 1e-12

"""Low-label transfer experiment (Xie et al. 2016 style). Design: results/transfer_experiment_design.md.

Stages (each resumable, everything cached under data/interim/transfer, logs in results/transfer):
  pretrain  : ResNet-18 fine-tuned on a proxy (ShakeMap MMI, Microsoft damage share) per fold and
              seed, with every chip of the held-out city/blocks excluded; plus the ImageNet-only
              control. Saves 32-d PCA features for the labelled cells and proxy hold-out scores.
  curves    : learning curves for every condition x classifier x label fraction x seed, on the
              frozen folds and frozen label subsets. Saves out-of-fold predictions.
  report    : metrics, paired block-bootstrap intervals, breakdowns, leakage checks, plot.

Research prototype, not for operational use.
"""

from __future__ import annotations

import hashlib
import json
import logging
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from . import features as F
from .config import get_paths
from .export import DISCLAIMER

log = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parents[3]
RESULTS = ROOT / "results" / "transfer"
FRACTIONS = [0.05, 0.10, 0.25, 0.50, 1.00]
SEEDS = {"loco": [0, 1, 2, 3, 4], "block": [0, 1, 2]}
LABELS = ["y_confirmed", "y_any"]
N_PCA = 32
EPOCHS = 6
BATCH = 64
LR = 3e-4
WD = 1e-4
INPUT_PX = 64
N_BOOT = 1000
THRESHOLD = 0.5
POOR = ["quibdo", "istmina", "buenaventura"]
RICH = ["pereira", "cali"]
B0 = F.SHAKING + F.EXPOSURE + F.CHANGE + F.VULNERABILITY
B0_NOSHAKE = F.EXPOSURE + F.CHANGE + F.VULNERABILITY
EMB = [f"e{i}" for i in range(N_PCA)]
CONDITIONS: dict[str, tuple[list[str], str | None]] = {
    # name: (tabular columns, embedding source)
    "B0": (B0, None),
    "B0-noshake": (B0_NOSHAKE, None),
    "B1": ([], "imagenet"),
    "PA": ([], "mmi"),
    "PB": ([], "ms"),
    "B0+B1": (B0, "imagenet"),
    "B0+PA": (B0, "mmi"),
    "B0+PB": (B0, "ms"),
    "Cxy": (["lon", "lat"], None),
}
CLASSIFIERS = ["logistic", "lgbm"]


def tdir() -> Path:
    d = get_paths().interim / "transfer"
    d.mkdir(parents=True, exist_ok=True)
    return d


def git_commit() -> str:
    try:
        return subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, text=True).strip()
    except Exception:  # noqa: BLE001
        return "unknown"


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()[:16]


def log_run(record: dict[str, Any]) -> None:
    RESULTS.mkdir(parents=True, exist_ok=True)
    record = {"time_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "git": git_commit(), **record}
    with (RESULTS / "runs.jsonl").open("a") as f:
        f.write(json.dumps(record, default=float) + "\n")


# ----------------------------------------------------------------------------------------------
# Data
# ----------------------------------------------------------------------------------------------


def load_labelled() -> pd.DataFrame:
    from .multicity import load_all

    d = load_all(["pereira", "cali", "quibdo", "istmina", "buenaventura"])
    folds = pd.read_csv(RESULTS / "folds.csv")
    L = d[d["labelled"]].merge(folds[["h3", "fold_loco", "fold_block"]], on="h3", how="inner")
    assert len(L) == len(folds), "labelled table no longer matches the frozen folds"
    return L.reset_index(drop=True)


def load_region() -> tuple[pd.DataFrame, np.ndarray, dict[str, str]]:
    cells = pd.read_parquet(tdir() / "region_cells.parquet")
    chips = np.load(tdir() / "chips.npy")
    manifest = json.loads((tdir() / "chips_manifest.json").read_text())
    return cells, chips, {"chips": manifest["chips_sha256"][:16], "cells": manifest["cells_sha256"][:16]}


def data_versions(L: pd.DataFrame, versions: dict[str, str]) -> dict[str, str]:
    cols = ["h3", "y_confirmed", "y_any", *B0]
    return {**versions, "labelled": sha(pd.util.hash_pandas_object(L[cols], index=False).to_numpy().tobytes())}


def preprocess(chips: np.ndarray) -> np.ndarray:
    """Fixed physical scaling (no statistics from data), NaN -> 0, resize to INPUT_PX."""
    import torch
    import torch.nn.functional as tf

    x = chips.astype("float32")
    x[:, 0:3] = (x[:, 0:3] / 10000.0 - 0.1) / 0.1
    x[:, 3:5] = x[:, 3:5] / 3.0
    x[:, 5] = x[:, 5] / 500.0
    x = np.nan_to_num(x, nan=0.0, posinf=0.0, neginf=0.0)
    x = np.clip(x, -10, 10)
    t = tf.interpolate(torch.from_numpy(x), size=(INPUT_PX, INPUT_PX), mode="bilinear", align_corners=False)
    return t.numpy()


def eligible(cells: pd.DataFrame, L: pd.DataFrame, scheme: str, fold: Any) -> np.ndarray:
    """Chips allowed in pretraining/PCA for this fold: nothing from the held-out city or blocks."""
    if scheme == "loco":
        return (cells["city"] != fold).to_numpy()
    test_blocks = set(L.loc[L["fold_block"] == fold, "block"])
    return (~cells["block"].isin(test_blocks)).to_numpy()


def folds_of(L: pd.DataFrame, scheme: str) -> list[Any]:
    col = "fold_loco" if scheme == "loco" else "fold_block"
    return sorted(L[col].unique().tolist())


def test_mask(L: pd.DataFrame, scheme: str, fold: Any) -> np.ndarray:
    col = "fold_loco" if scheme == "loco" else "fold_block"
    return (L[col] == fold).to_numpy()


# ----------------------------------------------------------------------------------------------
# Network
# ----------------------------------------------------------------------------------------------


def make_net(seed: int):  # noqa: ANN201
    import torch
    import torchvision

    torch.manual_seed(seed)
    net = torchvision.models.resnet18(weights=torchvision.models.ResNet18_Weights.IMAGENET1K_V1)
    w = net.conv1.weight.data  # (64, 3, 7, 7)
    conv = torch.nn.Conv2d(6, 64, kernel_size=7, stride=2, padding=3, bias=False)
    conv.weight.data[:, :3] = w
    conv.weight.data[:, 3:] = w.mean(dim=1, keepdim=True).repeat(1, 3, 1, 1)
    net.conv1 = conv
    net.fc = torch.nn.Linear(512, 1)
    return net


def embed(net, X: np.ndarray) -> np.ndarray:  # noqa: ANN001
    import torch

    body = torch.nn.Sequential(*list(net.children())[:-1])
    body.eval()
    out = []
    with torch.no_grad():
        for i in range(0, len(X), 256):
            out.append(body(torch.from_numpy(X[i : i + 256])).flatten(1).numpy())
    return np.concatenate(out)


def finetune(X: np.ndarray, target: np.ndarray, kind: str, seed: int):  # noqa: ANN201
    import torch

    torch.set_num_threads(4)
    net = make_net(seed)
    rng = np.random.default_rng(seed)
    opt = torch.optim.AdamW(net.parameters(), lr=LR, weight_decay=WD)
    if kind == "mmi":
        mu, sd = float(target.mean()), float(target.std())
        y = (target - mu) / sd
        loss_fn: torch.nn.Module = torch.nn.MSELoss()
    else:
        mu, sd = 0.0, 1.0
        y = target
        loss_fn = torch.nn.BCEWithLogitsLoss()
    Xt, yt = torch.from_numpy(X), torch.from_numpy(y.astype("float32"))
    net.train()
    losses = []
    for _ in range(EPOCHS):
        order = rng.permutation(len(X))
        tot = 0.0
        for i in range(0, len(order), BATCH):
            idx = torch.from_numpy(order[i : i + BATCH])
            xb = Xt[idx]
            k = int(rng.integers(4))
            xb = torch.rot90(xb, k, dims=(2, 3))
            if rng.random() < 0.5:
                xb = torch.flip(xb, dims=(3,))
            opt.zero_grad()
            loss = loss_fn(net(xb).squeeze(1), yt[idx])
            loss.backward()
            opt.step()
            tot += float(loss) * len(idx)
        losses.append(tot / len(order))
    net.eval()
    return net, mu, sd, losses


def predict_head(net, X: np.ndarray) -> np.ndarray:  # noqa: ANN001
    import torch

    out = []
    with torch.no_grad():
        for i in range(0, len(X), 256):
            out.append(net(torch.from_numpy(X[i : i + 256])).squeeze(1).numpy())
    return np.concatenate(out)


def pca_features(E_all: np.ndarray, elig: np.ndarray, lab_idx: np.ndarray) -> np.ndarray:
    from sklearn.decomposition import PCA

    p = PCA(n_components=N_PCA, random_state=0).fit(E_all[elig])
    out = np.full((len(lab_idx), N_PCA), np.nan, dtype="float32")
    ok = lab_idx >= 0
    out[ok] = p.transform(E_all[lab_idx[ok]])
    return out


def stage_pretrain() -> None:
    L = load_labelled()
    cells, chips, versions = load_region()
    dv = data_versions(L, versions)
    pos = {h: i for i, h in enumerate(cells["h3"])}
    lab_idx = np.array([pos.get(h, -1) for h in L["h3"]])
    log.info("labelled cells with a chip: %d / %d", int((lab_idx >= 0).sum()), len(L))
    X = preprocess(chips)
    out = tdir() / "emb"
    out.mkdir(exist_ok=True)

    # ImageNet control: one embedding of every chip, PCA per fold.
    f_in = out / "imagenet_all.npy"
    if not f_in.exists():
        np.save(f_in, embed(make_net(0), X))
    E_in = np.load(f_in)
    for scheme in ("loco", "block"):
        for fold in folds_of(L, scheme):
            f = out / f"imagenet_{scheme}_{fold}.npy"
            if not f.exists():
                np.save(f, pca_features(E_in, eligible(cells, L, scheme, fold), lab_idx))

    cache: dict[tuple, Path] = {}
    for scheme in ("loco", "block"):
        for seed in SEEDS[scheme]:
            for fold in folds_of(L, scheme):
                elig = eligible(cells, L, scheme, fold)
                held = ~elig
                for kind, col in (("mmi", "mmi"), ("ms", "ms_target")):
                    f = out / f"{kind}_{scheme}_{fold}_s{seed}.npy"
                    if f.exists():
                        continue
                    tr = elig & cells[col].notna().to_numpy()
                    key = (kind, seed, sha(np.flatnonzero(tr).tobytes()))
                    if key in cache:  # identical training set (Microsoft, cities without coverage)
                        np.save(f, np.load(cache[key]))
                        log.info("%s reused %s", f.name, cache[key].name)
                        continue
                    t0 = time.time()
                    net, mu, sd, losses = finetune(X[tr], cells.loc[tr, col].to_numpy(), kind, seed)
                    E = embed(net, X)
                    np.save(f, pca_features(E, elig, lab_idx))
                    cache[key] = f
                    # Proxy hold-out check: how well does the network predict its proxy on unseen chips?
                    te = held & cells[col].notna().to_numpy()
                    hold = {}
                    if te.sum() > 5:
                        pred = predict_head(net, X[te])
                        pred = pred * sd + mu if kind == "mmi" else 1 / (1 + np.exp(-pred))
                        np.save(
                            out / f"{kind}_{scheme}_{fold}_s{seed}_holdout.npy",
                            np.stack([np.flatnonzero(te).astype("float64"), pred]),
                        )
                        from scipy.stats import spearmanr

                        truth = cells.loc[te, col].to_numpy()
                        hold = {
                            "n_holdout": int(te.sum()),
                            "spearman": float(spearmanr(truth, pred).statistic),
                            "mse": float(np.mean((truth - pred) ** 2)),
                        }
                    log_run(
                        {
                            "stage": "pretrain",
                            "proxy": kind,
                            "scheme": scheme,
                            "fold": fold,
                            "seed": seed,
                            "n_train_chips": int(tr.sum()),
                            "epochs": EPOCHS,
                            "lr": LR,
                            "batch": BATCH,
                            "train_loss_by_epoch": losses,
                            "target_mean": mu,
                            "target_sd": sd,
                            "seconds": round(time.time() - t0, 1),
                            "data": dv,
                            **hold,
                        }
                    )
                    log.info(
                        "%s done in %.0fs, losses %s, holdout %s",
                        f.name,
                        time.time() - t0,
                        [round(x, 3) for x in losses],
                        hold,
                    )


# ----------------------------------------------------------------------------------------------
# Learning curves
# ----------------------------------------------------------------------------------------------


def draw_subset(y: np.ndarray, frac: float, rng: np.random.Generator) -> np.ndarray:
    """Stratified subset of indices of size round(frac * n), with >= 2 positives and >= 2 negatives."""
    n = len(y)
    if frac >= 1.0:
        return np.arange(n)
    k = max(4, int(round(frac * n)))
    pos, neg = np.flatnonzero(y == 1), np.flatnonzero(y == 0)
    k_pos = int(round(k * len(pos) / n))
    k_pos = min(max(2, k_pos), len(pos), k - 2)
    k_neg = min(k - k_pos, len(neg))
    return np.sort(np.concatenate([rng.choice(pos, k_pos, replace=False), rng.choice(neg, k_neg, replace=False)]))


def subsets(L: pd.DataFrame) -> pd.DataFrame:
    f = RESULTS / "subsets.parquet"
    if f.exists():
        return pd.read_parquet(f)
    rows = []
    for label in LABELS:
        for scheme in ("loco", "block"):
            for fold in folds_of(L, scheme):
                train = np.flatnonzero(~test_mask(L, scheme, fold))
                y = L[label].to_numpy()[train]
                for frac in FRACTIONS:
                    for seed in SEEDS[scheme]:
                        rng = np.random.default_rng([seed, int(frac * 1000), LABELS.index(label)])
                        idx = train[draw_subset(y, frac, rng)]
                        rows.append(
                            {
                                "label": label,
                                "scheme": scheme,
                                "fold": str(fold),
                                "frac": frac,
                                "seed": seed,
                                "rows": idx.tolist(),
                                "n": len(idx),
                                "n_pos": int(L[label].to_numpy()[idx].sum()),
                            }
                        )
    df = pd.DataFrame(rows)
    df.to_parquet(f)
    return df


def make_clf(clf: str, tab: list[str], emb: list[str], seed: int) -> Any:
    from sklearn.compose import ColumnTransformer
    from sklearn.impute import SimpleImputer
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import FunctionTransformer, StandardScaler

    from .multicity import lgbm

    if clf == "lgbm":
        return lgbm(seed)
    parts = []
    if tab:
        parts.append(
            (
                "tab",
                make_pipeline(SimpleImputer(strategy="median"), FunctionTransformer(np.asinh), StandardScaler()),
                tab,
            )
        )
    if emb:
        parts.append(("emb", make_pipeline(SimpleImputer(strategy="median"), StandardScaler()), emb))
    return make_pipeline(ColumnTransformer(parts), LogisticRegression(C=1.0, max_iter=5000))


def emb_frame(source: str, scheme: str, fold: Any, seed: int) -> np.ndarray:
    d = tdir() / "emb"
    if source == "imagenet":
        return np.load(d / f"imagenet_{scheme}_{fold}.npy")
    return np.load(d / f"{source}_{scheme}_{fold}_s{seed}.npy")


def stage_curves() -> None:
    import warnings

    warnings.filterwarnings("ignore")
    L = load_labelled()
    _, _, versions = load_region()
    dv = data_versions(L, versions)
    S = subsets(L)
    out = tdir() / "oof.parquet"
    rows = []
    for label in LABELS:
        y_all = L[label].to_numpy()
        for scheme in ("loco", "block"):
            for seed in SEEDS[scheme]:
                for frac in FRACTIONS:
                    preds = {(c, k): np.full(len(L), np.nan) for c in CONDITIONS for k in CLASSIFIERS}
                    for fold in folds_of(L, scheme):
                        te = test_mask(L, scheme, fold)
                        sub = S[
                            (S.label == label)
                            & (S.scheme == scheme)
                            & (S.fold == str(fold))
                            & (S.frac == frac)
                            & (S.seed == seed)
                        ].iloc[0]
                        tr = np.asarray(sub["rows"])
                        for cond, (tab, src) in CONDITIONS.items():
                            X = L[tab].copy() if tab else pd.DataFrame(index=L.index)
                            emb = []
                            if src:
                                E = emb_frame(src, scheme, fold, seed)
                                X[EMB] = E
                                emb = EMB
                            for clf in CLASSIFIERS:
                                m = make_clf(clf, tab, emb, seed).fit(X.iloc[tr], y_all[tr])
                                preds[(cond, clf)][te] = m.predict_proba(X[te])[:, 1]
                    for (cond, clf), p in preds.items():
                        rows.append(
                            {
                                "label": label,
                                "scheme": scheme,
                                "seed": seed,
                                "frac": frac,
                                "condition": cond,
                                "classifier": clf,
                                "p": p.astype("float32"),
                            }
                        )
                        pm = point_metrics(L, y_all, p)
                        log_run(
                            {
                                "stage": "downstream",
                                "label": label,
                                "scheme": scheme,
                                "seed": seed,
                                "frac": frac,
                                "condition": cond,
                                "classifier": clf,
                                "n_train_per_fold": S[
                                    (S.label == label) & (S.scheme == scheme) & (S.frac == frac) & (S.seed == seed)
                                ]["n"].tolist(),
                                "data": dv,
                                **pm,
                            }
                        )
                    log.info("%s %s seed %d frac %.2f done", label, scheme, seed, frac)
    pd.DataFrame(rows).to_parquet(out)


# ----------------------------------------------------------------------------------------------
# Metrics
# ----------------------------------------------------------------------------------------------


def ap(y: np.ndarray, s: np.ndarray) -> float:
    """Average precision, identical to sklearn.metrics.average_precision_score (ties included)."""
    y = np.asarray(y)
    if y.sum() == 0:
        return float("nan")
    order = np.argsort(-np.asarray(s), kind="mergesort")
    y, s = y[order], np.asarray(s)[order]
    idx = np.r_[np.flatnonzero(np.diff(s)), len(y) - 1]
    tps = np.cumsum(y)[idx]
    fps = idx + 1 - tps
    prec = tps / (tps + fps)
    rec = tps / tps[-1]
    return float(np.sum(np.diff(np.r_[0.0, rec]) * prec))


def f1_at(y: np.ndarray, p: np.ndarray, t: float = THRESHOLD) -> float:
    yhat = p >= t
    tp = float(np.sum(yhat & (y == 1)))
    fp = float(np.sum(yhat & (y == 0)))
    fn = float(np.sum(~yhat & (y == 1)))
    return 0.0 if tp == 0 else 2 * tp / (2 * tp + fp + fn)


def ece(y: np.ndarray, p: np.ndarray, bins: int = 10) -> float:
    b = np.minimum((p * bins).astype(int), bins - 1)
    tot = 0.0
    for k in range(bins):
        m = b == k
        if m.any():
            tot += m.sum() * abs(y[m].mean() - p[m].mean())
    return tot / len(y)


def point_metrics(L: pd.DataFrame, y: np.ndarray, p: np.ndarray) -> dict[str, float]:
    city = L["city"].to_numpy()
    per = {c: ap(y[city == c], p[city == c]) for c in np.unique(city)}
    return {
        "macro_pr_auc": float(np.nanmean(list(per.values()))),
        **{f"pr_auc_{c}": v for c, v in per.items()},
        "f1_at_0.5": f1_at(y, p),
        "brier": float(np.mean((p - y) ** 2)),
        "ece": ece(y, p),
    }


def boot_indices(L: pd.DataFrame, n_boot: int, seed: int = 2026) -> list[np.ndarray]:
    """Block bootstrap: 1 km blocks resampled with replacement within each city."""
    rng = np.random.default_rng(seed)
    by_city = []
    for c in sorted(L["city"].unique()):
        sub = L[L["city"] == c]
        blocks = {
            b: np.flatnonzero((L["city"] == c).to_numpy() & (L["block"] == b).to_numpy()) for b in sub["block"].unique()
        }
        by_city.append(list(blocks.values()))
    reps = []
    for _ in range(n_boot):
        parts: list[np.ndarray] = []
        for city_blocks in by_city:
            pick = rng.integers(len(city_blocks), size=len(city_blocks))
            parts.extend(city_blocks[i] for i in pick)
        reps.append(np.concatenate(parts))
    return reps


METRICS = ["macro_pr_auc", "pr_auc_poor", "pr_auc_rich", "f1_at_0.5", "brier", "ece"]


def rep_metrics(y: np.ndarray, city: np.ndarray, P: np.ndarray, idx: np.ndarray) -> np.ndarray:
    """Metrics for one bootstrap replicate, averaged over seeds (rows of P)."""
    yy, cc = y[idx], city[idx]
    out = []
    for p in P:
        pp = p[idx]
        per = {c: ap(yy[cc == c], pp[cc == c]) for c in np.unique(cc)}
        out.append(
            [
                np.nanmean(list(per.values())),
                np.nanmean([per[c] for c in POOR if c in per]),
                np.nanmean([per[c] for c in RICH if c in per]),
                f1_at(yy, pp),
                float(np.mean((pp - yy) ** 2)),
                ece(yy, pp),
            ]
        )
    return np.nanmean(np.array(out), axis=0)


def stage_report() -> None:
    import warnings

    warnings.filterwarnings("ignore")
    L = load_labelled()
    oof = pd.read_parquet(tdir() / "oof.parquet")
    city = L["city"].to_numpy()
    reps = boot_indices(L, N_BOOT)
    full = np.arange(len(L))
    summary: dict[str, Any] = {}
    boots: dict[tuple, np.ndarray] = {}
    for (label, scheme, frac, cond, clf), g in oof.groupby(["label", "scheme", "frac", "condition", "classifier"]):
        y = L[label].to_numpy()
        P = np.stack(g.sort_values("seed")["p"].to_list()).astype("float64")
        point = rep_metrics(y, city, P, full)
        seed_vals = np.array([rep_metrics(y, city, P[i : i + 1], full) for i in range(len(P))])
        B = np.array([rep_metrics(y, city, P, r) for r in reps])
        boots[(label, scheme, frac, cond, clf)] = B
        per_city = {c: float(np.mean([ap(y[city == c], p[city == c]) for p in P])) for c in np.unique(city)}
        summary[f"{label}|{scheme}|{frac}|{cond}|{clf}"] = {
            **{
                m: {
                    "mean": float(point[i]),
                    "ci95": [float(np.nanpercentile(B[:, i], 2.5)), float(np.nanpercentile(B[:, i], 97.5))],
                    "seed_sd": float(np.nanstd(seed_vals[:, i], ddof=1)) if len(P) > 1 else 0.0,
                }
                for i, m in enumerate(METRICS)
            },
            "per_city_pr_auc": per_city,
            "n_seeds": len(P),
        }
        log.info("%s %s %.2f %s %s macroAP %.3f", label, scheme, frac, cond, clf, point[0])
    # Paired differences.
    diffs: dict[str, Any] = {}
    pairs = [
        ("PA", "B1"),
        ("PB", "B1"),
        ("B0+PA", "B0"),
        ("B0+PB", "B0"),
        ("B0+B1", "B0"),
        ("B1", "B0"),
        ("PA", "B0"),
        ("PB", "B0"),
        ("Cxy", "B0"),
        ("B0-noshake", "B0"),
        ("PA", "Cxy"),
        ("PB", "Cxy"),
    ]
    for label in LABELS:
        for scheme in ("loco", "block"):
            for frac in FRACTIONS:
                for clf in CLASSIFIERS:
                    for a, b in pairs:
                        A, Bb = boots[(label, scheme, frac, a, clf)], boots[(label, scheme, frac, b, clf)]
                        pa = summary[f"{label}|{scheme}|{frac}|{a}|{clf}"]
                        pb = summary[f"{label}|{scheme}|{frac}|{b}|{clf}"]
                        D = A - Bb
                        diffs[f"{label}|{scheme}|{frac}|{clf}|{a}-{b}"] = {
                            m: {
                                "mean": pa[m]["mean"] - pb[m]["mean"],
                                "ci95": [float(np.nanpercentile(D[:, i], 2.5)), float(np.nanpercentile(D[:, i], 97.5))],
                            }
                            for i, m in enumerate(METRICS)
                        }
    out = {
        "design": "results/transfer_experiment_design.md",
        "n_boot": N_BOOT,
        "fractions": FRACTIONS,
        "seeds": SEEDS,
        "summary": summary,
        "differences": diffs,
        "leakage": leakage(L),
    }
    (RESULTS / "summary.json").write_text(json.dumps(out, indent=1))
    plot(summary)


def leakage(L: pd.DataFrame) -> dict[str, Any]:
    """Is proxy A just location? City share of MMI variance, and network vs lon/lat on held-out chips."""
    from lightgbm import LGBMRegressor

    cells, _, _ = load_region()
    mmi = cells["mmi"].to_numpy()
    ok = ~np.isnan(mmi)
    grand = mmi[ok].mean()
    between = sum(
        ((cells.loc[ok & (cells.city == c).to_numpy(), "mmi"].mean() - grand) ** 2)
        * int((ok & (cells.city == c).to_numpy()).sum())
        for c in cells.city.unique()
    )
    eta2 = between / float(((mmi[ok] - grand) ** 2).sum())
    res: dict[str, Any] = {
        "mmi_eta2_city": float(eta2),
        "mmi_sd_within_city": {c: float(cells.loc[cells.city == c, "mmi"].std()) for c in cells.city.unique()},
    }
    d = tdir() / "emb"
    for kind, col in (("mmi", "mmi"), ("ms", "ms_target")):
        for scheme in ("loco", "block"):
            net_err, xy_err, truth_all = [], [], []
            for seed in SEEDS[scheme]:
                se_net, se_xy, tr_all = [], [], []
                for fold in folds_of(L, scheme):
                    f = d / f"{kind}_{scheme}_{fold}_s{seed}_holdout.npy"
                    if not f.exists():
                        continue
                    idx, pred = np.load(f)
                    idx = idx.astype(int)
                    elig = eligible(cells, L, scheme, fold) & cells[col].notna().to_numpy()
                    xy = LGBMRegressor(
                        n_estimators=300,
                        learning_rate=0.03,
                        num_leaves=7,
                        min_child_samples=10,
                        random_state=seed,
                        verbose=-1,
                    )
                    xy.fit(cells.loc[elig, ["lon", "lat"]], cells.loc[elig, col])
                    truth = cells[col].to_numpy()[idx]
                    se_net.append((truth - pred) ** 2)
                    se_xy.append((truth - xy.predict(cells.iloc[idx][["lon", "lat"]])) ** 2)
                    tr_all.append(truth)
                if se_net:
                    net_err.append(np.concatenate(se_net))
                    xy_err.append(np.concatenate(se_xy))
                    truth_all.append(np.concatenate(tr_all))
            if net_err:
                t = truth_all[0]
                sst = float(((t - t.mean()) ** 2).sum())
                res[f"{kind}_{scheme}"] = {
                    "n_holdout_chips": len(t),
                    "r2_network": [1 - float(e.sum()) / sst for e in net_err],
                    "r2_lonlat_lgbm": [1 - float(e.sum()) / sst for e in xy_err],
                }
    return res


def plot(summary: dict[str, Any]) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    colors = {
        "B0": "#111214",
        "B1": "#8a8f98",
        "PA": "#e8801f",
        "PB": "#1b5fa6",
        "Cxy": "#c0352a",
        "B0+PA": "#e8801f",
        "B0+PB": "#1b5fa6",
        "B0+B1": "#8a8f98",
    }
    L = load_labelled()
    chance = float(L.groupby("city")["y_confirmed"].mean().mean())
    for scheme in ("loco", "block"):
        fig, axes = plt.subplots(1, 2, figsize=(11, 4.2), sharey=True)
        for ax, (title, conds) in zip(
            axes,
            [
                ("Image features alone vs baseline", ["B0", "B1", "PA", "PB", "Cxy"]),
                ("Added to the baseline features", ["B0", "B0+B1", "B0+PA", "B0+PB"]),
            ],
            strict=True,
        ):
            for cond in conds:
                m = [summary[f"y_confirmed|{scheme}|{f}|{cond}|logistic"]["macro_pr_auc"] for f in FRACTIONS]
                mean = [x["mean"] for x in m]
                lo = [x["ci95"][0] for x in m]
                hi = [x["ci95"][1] for x in m]
                xs = [f * 100 for f in FRACTIONS]
                ls = "--" if cond.startswith("B0+") or cond == "Cxy" else "-"
                ax.plot(xs, mean, ls, marker="o", color=colors[cond], label=cond, lw=1.8)
                ax.fill_between(xs, lo, hi, color=colors[cond], alpha=0.10)
            ax.axhline(chance, color="#8a8f98", lw=1, ls=":")
            ax.text(5, chance - 0.012, "chance (mean city prevalence)", fontsize=7, color="#5f646c")
            ax.set_xscale("log")
            ax.set_xticks([5, 10, 25, 50, 100], ["5%", "10%", "25%", "50%", "100%"])
            ax.set_xlabel("Share of training labels used")
            ax.set_title(title, fontsize=11)
            ax.grid(alpha=0.25)
            ax.legend(fontsize=8, frameon=False)
        axes[0].set_ylabel("Macro PR-AUC (mean of 5 cities)")
        name = "leave-one-city-out" if scheme == "loco" else "1 km spatial blocks"
        fig.suptitle(
            f"Learning curves, {name}, logistic regression, label = Damaged/Destroyed (95% block bootstrap)",
            fontsize=10,
        )
        fig.tight_layout()
        fig.savefig(RESULTS / f"learning_curve_{scheme}.png", dpi=150)
        plt.close(fig)


def stage_export() -> None:
    """Small JSON for the website's Low-label section, read straight from summary.json."""
    d = json.loads((RESULTS / "summary.json").read_text())
    S, D = d["summary"], d["differences"]
    L = load_labelled()
    conds = ["B0", "B1", "PA", "PB", "Cxy", "B0+PA", "B0+PB"]
    series = {
        c: [
            {"frac": f, **{m: S[f"y_confirmed|loco|{f}|{c}|logistic"][m] for m in ("macro_pr_auc",)}} for f in FRACTIONS
        ]
        for c in conds
    }
    tests = {
        f"{p}@{f}": D[f"y_confirmed|loco|{f}|logistic|{p}"]["macro_pr_auc"]
        for f in (0.05, 0.10)
        for p in ("PA-B1", "PB-B1", "B0+PA-B0", "B0+PB-B0")
    }
    out = {
        "disclaimer": DISCLAIMER,
        "source": "replica_pipeline.transfer export, from results/transfer/summary.json",
        "label": "y_confirmed",
        "scheme": "loco",
        "classifier": "logistic",
        "metric": "macro_pr_auc",
        "n_seeds": len(SEEDS["loco"]),
        "n_boot": d["n_boot"],
        "fractions": FRACTIONS,
        "chance": float(L.groupby("city")["y_confirmed"].mean().mean()),
        "series": series,
        "tests": tests,
        "h1_supported": any(v["ci95"][0] > 0 for k, v in tests.items() if k.split("@")[0] in ("PA-B1", "PB-B1")),
        "h2_supported": any(v["ci95"][0] > 0 for k, v in tests.items() if k.split("@")[0].startswith("B0+")),
    }
    dest = get_paths().web / "transfer"
    dest.mkdir(parents=True, exist_ok=True)
    (dest / "learning_curve.json").write_text(json.dumps(out, indent=1))


def stage_plot() -> None:
    plot(json.loads((RESULTS / "summary.json").read_text())["summary"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    {
        "pretrain": stage_pretrain,
        "curves": stage_curves,
        "report": stage_report,
        "plot": stage_plot,
        "export": stage_export,
    }[sys.argv[1]]()

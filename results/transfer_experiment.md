# Low-label transfer experiment: results

Research prototype, not for operational use.

**Plain-English summary (quotable).** We tested whether a neural network that first learns from abundant
"proxy" signals (the USGS shaking map, or Microsoft's AI-predicted building damage) can identify
earthquake damage better when only a handful of validated damage labels exist, following Xie et al.
(2016). It did not: with 5% or 10% of the labels, the proxy-trained image features were no better than
generic ImageNet features or than the coordinates of each cell, and adding them to Réplica's existing
features did not improve those features either. The main obstacle is the shift between cities, not the
number of labels: the existing model scores about the same with 5% of the labels as with all of them.

Preregistration: [`results/transfer_experiment_design.md`](transfer_experiment_design.md), committed (40d653b)
before any model in this experiment saw a Copernicus label. Inspired by Xie, Jean, Burke, Lobell &
Ermon (2016), *Transfer Learning from Deep Features for Remote Sensing and Poverty Mapping*, AAAI.

## 1. Setup

- **Event and labels.** M7.4 Chocó earthquake, 10 Aug 2026. Copernicus EMS EMSR916 building grading,
  aggregated to H3 resolution-9 cells. There are 403 labelled cells in five cities.
- **Primary label `y_confirmed`.** At least one building in the cell graded Damaged or Destroyed. 124
  of 403 cells are positive.

  | City | Labelled cells | Positive | Prevalence |
  |---|---|---|---|
  | Buenaventura | 107 | 56 | 0.52 |
  | Cali | 132 | 9 | 0.07 |
  | Istmina | 28 | 6 | 0.21 |
  | Pereira | 87 | 40 | 0.46 |
  | Quibdó | 49 | 13 | 0.27 |

  Chance level for macro PR-AUC is the mean city prevalence, **0.306**.
- **Images.** 4,902 chips, of which 403 are labelled. Each chip is 40 × 40 px at 10 m with 6 channels:
  Sentinel-2 post-event RGB, Sentinel-1 VV and VH log-ratio, and Sentinel-2 brightness change. The
  scenes are the same as in the main pipeline.
  - Chips hash `86a7cf92…`, cells table `5825acef…`, labelled table `defafabb…`.
  - Per city: Pereira 960, Cali 1,450, Quibdó 628, Istmina 621, Buenaventura 1,243.
- **Proxies.**
  - **PA:** ShakeMap MMI at the cell centroid, available for all 4,902 chips.
  - **PB:** Microsoft AI for Good predicted-damaged share, available for 1,408 chips (Pereira 391,
    Cali 1,017).
- **Network.**
  - ResNet-18 from ImageNet, with a 6-channel first layer.
  - Fine-tuned for 6 epochs: AdamW, learning rate 3e-4, batch size 64, flips and rotations.
  - Average-pooled 512-d embedding, reduced to 32 PCA components fitted per fold on unlabelled
    training-area chips.
- **Conditions.** All are fed to logistic regression (primary) and LightGBM (secondary):
  - **B0:** the pipeline's tabular features.
  - **B0-noshake:** B0 without the ShakeMap columns.
  - **B1:** ImageNet embedding without proxy training.
  - **PA, PB:** proxy-trained embeddings.
  - **B0+B1, B0+PA, B0+PB:** B0 plus each embedding.
  - **Cxy:** longitude and latitude only.
- **Folds and seeds.**
  - Leave-one-city-out (LOCO, primary): 5 seeds.
  - Pooled 1 km spatial blocks (secondary): 3 seeds.
  - Pretraining, PCA and label subsets never see the test fold.
- **Label fractions.** 5, 10, 25, 50 and 100% of each fold's training labels, as stratified subsets
  shared by all conditions.

  | Fraction | LOCO training cells per fold | LOCO positives | Block-CV training cells |
  |---|---|---|---|
  | 5% | 14–19 | 3–6 | 16 |
  | 10% | 27–38 | 7–12 | 32 |
  | 100% | 271–375 | 68–118 | 321–323 |

- **Metrics.**
  - Macro PR-AUC over the five cities (primary).
  - F1 at a fixed 0.5 threshold, Brier score and ECE (10 bins), all pooled.
  - 95% intervals from 1,000 bootstrap replicates of 1 km blocks resampled within each city.
  - Differences are paired: same replicate, seeds and subsets.
- **Run log.** All 1,510 runs (70 pretraining, 1,440 downstream) are in
  [`results/transfer/runs.jsonl`](transfer/runs.jsonl). Each record holds the config, seed, data
  hashes, git commit and metrics. The full summary, with every condition × label × scheme × fraction
  × classifier, is in [`results/transfer/summary.json`](transfer/summary.json).

Reproduce:

```bash
cd pipeline && uv sync --group experiment
uv run python -m replica_pipeline.transfer_chips
uv run python -m replica_pipeline.transfer pretrain
uv run python -m replica_pipeline.transfer curves
uv run python -m replica_pipeline.transfer report
uv run python -m replica_pipeline.transfer export
```

## 2. Results

### Primary analysis: LOCO, logistic regression, `y_confirmed`

The table shows macro PR-AUC: mean over 5 seeds [95% block-bootstrap interval]. Chance is 0.306.

| Condition | 5% | 10% | 25% | 50% | 100% |
|---|---|---|---|---|---|
| B0 (current features) | 0.472 [0.41, 0.58] | 0.438 [0.38, 0.54] | 0.490 [0.42, 0.61] | 0.508 [0.42, 0.64] | 0.473 [0.40, 0.63] |
| B0-noshake | 0.464 [0.40, 0.58] | 0.433 [0.38, 0.54] | 0.493 [0.43, 0.62] | 0.497 [0.41, 0.63] | 0.469 [0.39, 0.62] |
| B1 (ImageNet) | 0.382 [0.33, 0.48] | 0.353 [0.32, 0.43] | 0.369 [0.33, 0.45] | 0.363 [0.32, 0.45] | 0.383 [0.34, 0.50] |
| PA (MMI-pretrained) | 0.358 [0.32, 0.44] | 0.348 [0.31, 0.43] | 0.350 [0.32, 0.44] | 0.346 [0.31, 0.42] | 0.336 [0.30, 0.41] |
| PB (Microsoft-pretrained) | 0.358 [0.33, 0.44] | 0.337 [0.31, 0.42] | 0.357 [0.33, 0.45] | 0.372 [0.33, 0.46] | 0.357 [0.33, 0.44] |
| B0+B1 | 0.449 [0.40, 0.56] | 0.417 [0.37, 0.52] | 0.468 [0.42, 0.57] | 0.460 [0.40, 0.57] | 0.455 [0.40, 0.58] |
| B0+PA | 0.443 [0.39, 0.54] | 0.437 [0.39, 0.53] | 0.436 [0.39, 0.55] | 0.449 [0.39, 0.56] | 0.440 [0.38, 0.56] |
| B0+PB | 0.454 [0.40, 0.55] | 0.435 [0.39, 0.53] | 0.467 [0.41, 0.57] | 0.474 [0.42, 0.57] | 0.471 [0.41, 0.59] |
| Cxy (coordinates only) | 0.353 [0.31, 0.47] | 0.341 [0.30, 0.44] | 0.353 [0.31, 0.48] | 0.343 [0.29, 0.47] | 0.356 [0.30, 0.49] |

![Learning curves, leave-one-city-out](transfer/learning_curve_loco.png)

The curves for 1 km spatial blocks are in
[`results/transfer/learning_curve_block.png`](transfer/learning_curve_block.png).

### Hypothesis tests (preregistered decision rule)

A gain counts only if the paired 95% interval is entirely above 0. The table shows the paired
difference in macro PR-AUC, mean [95% CI].

| Test | 5% labels | 10% labels | Supported? |
|---|---|---|---|
| H1: PA − B1 | −0.024 [−0.065, +0.021] | −0.004 [−0.048, +0.038] | No |
| H1: PB − B1 | −0.024 [−0.070, +0.035] | −0.015 [−0.058, +0.032] | No |
| H2: (B0+PA) − B0 | −0.029 [−0.064, +0.005] | −0.001 [−0.047, +0.032] | No |
| H2: (B0+PB) − B0 | −0.018 [−0.061, +0.025] | −0.003 [−0.037, +0.034] | No |

**H1 is not supported, and neither is H2.** Every point estimate is negative, and every interval
includes 0. Proxy pretraining did not beat generic ImageNet features, and it did not add to the
existing features.

### Other metrics at 5% labels (LOCO, logistic; mean [95% CI])

| Condition | F1 at 0.5 | Brier | ECE |
|---|---|---|---|
| B0 | 0.483 [0.40, 0.55] | 0.301 [0.26, 0.34] | 0.280 [0.24, 0.32] |
| B0-noshake | 0.472 [0.40, 0.54] | 0.248 [0.22, 0.28] | 0.201 [0.18, 0.24] |
| B1 | 0.242 [0.19, 0.29] | 0.385 [0.36, 0.41] | 0.362 [0.34, 0.40] |
| PA | 0.175 [0.14, 0.22] | 0.394 [0.36, 0.43] | 0.383 [0.35, 0.42] |
| PB | 0.224 [0.19, 0.26] | 0.347 [0.32, 0.38] | 0.307 [0.28, 0.34] |
| B0+PA | 0.424 [0.33, 0.51] | 0.285 [0.25, 0.32] | 0.259 [0.23, 0.30] |
| B0+PB | 0.470 [0.38, 0.54] | 0.266 [0.24, 0.30] | 0.235 [0.21, 0.27] |
| Cxy | 0.125 [0.09, 0.17] | 0.422 [0.38, 0.46] | 0.448 [0.40, 0.49] |

All models are poorly calibrated when they are moved to a new city: ECE is 0.20–0.45. This is expected,
since prevalence ranges from 7% to 52% across cities. At 100% labels, B0-noshake has the best
calibration of any condition: Brier 0.188, ECE 0.102, against B0's 0.259 and 0.220. The ShakeMap
columns appear to carry a city-level offset that transfers badly. This is exploratory.

### Breakdowns

Per-city PR-AUC at 5% labels (LOCO, logistic, mean over 5 seeds):

| Condition | Buenaventura | Cali | Istmina | Pereira | Quibdó |
|---|---|---|---|---|---|
| Prevalence (chance) | 0.52 | 0.07 | 0.21 | 0.46 | 0.27 |
| B0 | 0.512 | 0.359 | 0.332 | 0.789 | 0.367 |
| B1 | 0.580 | 0.070 | 0.417 | 0.542 | 0.300 |
| PA | 0.551 | 0.119 | 0.319 | 0.463 | 0.339 |
| PB | 0.579 | 0.113 | 0.295 | 0.479 | 0.324 |
| B0+PA | 0.520 | 0.278 | 0.312 | 0.705 | 0.400 |
| B0+PB | 0.518 | 0.260 | 0.318 | 0.783 | 0.392 |
| Cxy | 0.506 | 0.186 | 0.357 | 0.463 | 0.254 |

**Deprivation groups.** There is no rural class: all five Copernicus areas are urban. The closest
honest substitute is a deprivation split, comparing the poorer cities (Quibdó, Istmina, Buenaventura)
with the richer ones (Pereira, Cali). Values are mean [95% CI].

| | 5%: poor | 5%: rich | 10%: poor | 10%: rich |
|---|---|---|---|---|
| B0 | 0.404 [0.34, 0.55] | 0.574 [0.44, 0.71] | 0.371 [0.32, 0.53] | 0.537 [0.43, 0.65] |
| B1 | 0.432 [0.35, 0.58] | 0.306 [0.24, 0.39] | 0.408 [0.36, 0.52] | 0.269 [0.21, 0.35] |
| PA | 0.403 [0.36, 0.52] | 0.291 [0.22, 0.38] | 0.377 [0.33, 0.49] | 0.305 [0.23, 0.41] |
| PB | 0.399 [0.36, 0.50] | 0.296 [0.22, 0.40] | 0.375 [0.34, 0.49] | 0.281 [0.22, 0.37] |
| (B0+PA) − B0 | +0.007 [−0.041, +0.050] | **−0.083 [−0.133, −0.029]** | +0.018 [−0.038, +0.058] | −0.030 [−0.099, +0.035] |
| (B0+PB) − B0 | +0.006 [−0.049, +0.058] | −0.053 [−0.133, +0.010] | +0.001 [−0.053, +0.058] | −0.008 [−0.050, +0.026] |

The image-only features do relatively better in the poorer cities than in the richer ones. That
difference comes from ImageNet features as much as from proxy features, and it does not reach
significance against B0. In the richer cities at 5%, adding MMI-pretrained features *hurt* B0, and
that interval lies entirely below 0. This is exploratory, but it is the opposite of the hoped-for
effect.

### Secondary settings, briefly

- **No supported gain anywhere.** Across both labels, both fold schemes, both classifiers and all
  five fractions, no PA − B1, PB − B1, (B0+PA) − B0 or (B0+PB) − B0 interval lies entirely
  above 0.
- **LightGBM.**
  - At 5%, LightGBM gives a constant prediction for every condition (macro PR-AUC 0.306, exactly
    chance). The 14–19 training cells are too few for its fixed `min_child_samples`, so no tree
    can split. This is a property of the fixed settings, not a result about the features.
  - At 100% LOCO, B0 is 0.563 [0.47, 0.70] and B0+B1 is 0.583 [0.48, 0.70]. Neither proxy improves
    on B0.
- **Secondary label `y_any`.** Same pattern; no supported gain.
- **Proxy features below ImageNet.** Across all 160 proxy-vs-B1 comparisons (2 proxies × 2 labels ×
  2 schemes × 2 classifiers × 5 fractions), three intervals lie entirely *below* 0, all for PA:
  - `y_confirmed`, LOCO, LightGBM, 25%;
  - `y_any`, LOCO, logistic, 50%;
  - `y_any`, block, LightGBM, 25%.

  None lies entirely above 0.

## 3. Leakage and location checks

1. **Coordinates alone (Cxy).**
   - In LOCO, PA and PB are indistinguishable from coordinates. PA − Cxy at 5% is +0.005
     [−0.078, +0.057]; PB − Cxy is +0.005 [−0.083, +0.063]. The proxy-trained features have not
     shown anything beyond location when moved to a new city.
   - In block CV they do beat coordinates at some fractions; for example, PB − Cxy at 10%
     (logistic) is +0.100 [+0.041, +0.148]. So the images carry some within-city signal, but no more
     than ImageNet features already did.
   - LightGBM-Cxy in LOCO is degenerate: trees cannot extrapolate to an unseen city's coordinates,
     so the prediction is constant within each city. The LightGBM "PA/PB > Cxy" intervals in LOCO
     therefore only say that the images beat chance.
2. **MMI is mostly location.**
   - City alone explains η² = **0.873** of the MMI variance across the 4,902 chips.
   - The within-city standard deviation of MMI is 0.06–0.21 intensity units.
   - In block CV, the fine-tuned network predicts held-out MMI with R² 0.73–0.76 (3 seeds), but
     LightGBM on lon/lat alone gets R² **0.975**.
   - In LOCO, both fail on a new city: network R² −1.48 to −1.96, lon/lat −2.46.
   - So pretraining on MMI mainly teaches the network a smooth spatial field. That field is not
     visible damage, and the rest of the model already has it as a column.
3. **ShakeMap is also a B0 input.**
   - B0-noshake − B0 is between −0.011 and +0.002 at every fraction (LOCO, logistic), and no
     interval excludes 0. The ShakeMap columns add almost nothing to ranking within cities.
   - B0+PA never beats B0. At 50% it is *worse*: −0.059 [−0.110, −0.003].
   - There is therefore no sign that PA's apparent signal is ShakeMap leaking back in. There is
     simply no gain to explain.
4. **Microsoft proxy (PB).** This proxy is weak where it exists:
   - The mean damaged share is 0.004, and only 4.5% of covered cells are above 0.
   - The network predicts it poorly. Held-out Spearman has a median of 0.17 in block CV and 0.09 in
     LOCO. R² is about 0.0 in block CV, against 0.26 for lon/lat.
   - Microsoft's predictions use no Copernicus labels, and pretraining never sees held-out chips.
5. **Nothing tuned on test folds.** Every setting was fixed in the preregistration. Folds, subsets
   and PCA bases are derived only from training folds. There was no early stopping and no model
   selection.

## 4. Deviations from the preregistration

- **Chip count.** The design said "about 5,600" chips; the regions produced **4,902** cells with
  valid imagery. The count was estimated before download. No chip was dropped for any reason other
  than missing imagery.
- **Chance line.** The design did not mention a chance reference line on the learning-curve plot.
  It was added after the results, from the label prevalences alone.
- **Code versions.** The run log shows three git commits (2039c73, 94d8bf6, 68bf4d7). The later two
  only commit the in-progress run log; the experiment code is identical across them.
- **Export stage.** An `export` stage was added after the results to write the website's JSON. It
  reads `summary.json` and changes no numbers.

## 5. Limitations

- **Small labelled set.** There are 403 cells and 124 positives. The bootstrap intervals are wide
  (often ±0.08 PR-AUC), so a small true gain, under about 0.04, cannot be ruled out. The point
  estimates, however, point the other way.
- **Coarse images for the task.** At 10 m, a 40-pixel chip resolves no individual building. Xie et
  al. used much finer imagery and a proxy (night-lights) that is visible in it. Neither of our
  proxies is directly visible in Sentinel imagery at this scale: MMI is a smooth modelled field,
  and Microsoft's labels come from very-high-resolution imagery.
- **Short pretraining.** It ran for 6 epochs on a few thousand chips (fewer for the Microsoft proxy), on CPU, and was not tuned.
  Different settings might do better; we did not try them, because choosing them from these
  results would be tuning on the test folds.
- **Sparse Microsoft proxy.** It covers only 2 of 5 cities and is almost all zeros.
- **One event.** This is one earthquake and five urban areas. There is no rural class; the
  deprivation split is a substitute, not an urban/rural comparison.
- **Weak baseline too.** The tabular baseline itself is only modestly above chance in a new city
  (0.47 against 0.31). Its learning curve is flat from 5% to 100%, which points to between-city shift
  as the bottleneck, not label quantity.

## 6. What this means for Réplica

The existing feature set stays. The optional phase 2, building-level evidence per cell, was
conditioned on phase 1 working. It did not, so phase 2 was not started.

The most useful direction suggested by these results is not more pretraining. It is handling
between-city shift, through per-city recalibration or explicit domain adaptation, and finer imagery
if a public, licence-compatible source becomes available for this event.

# Low-label transfer experiment: preregistered design

Written and committed **before** any model in this experiment was trained on Copernicus labels.
Anything below that changes after the first result is logged as a deviation in
`results/transfer_experiment.md`, with the reason.

Inspired by Xie, Jean, Burke, Lobell & Ermon (2016), *Transfer Learning from Deep Features for
Remote Sensing and Poverty Mapping*, AAAI. Their idea: when the target labels are scarce, train
first on an abundant proxy signal, then reuse the learned features with the few real labels.

Research prototype, not for operational use.

## Question

With few validated damage labels (Copernicus EMS EMSR916 grading), do image features learned from
an abundant proxy beat (a) generic ImageNet features from the same images and (b) the current
hand-built features, especially when only 5–10% of the labels are available?

## Data

- **Unit:** H3 resolution-9 cells (~0.1 km²), as in the rest of Réplica.
- **Labelled cells:** the 403 cells the pipeline marks `labelled` (at least half the cell analysed
  by Copernicus), in Pereira, Cali, Quibdó, Istmina and Buenaventura.
- **Primary label:** `y_confirmed` (the cell holds at least one building graded Damaged or
  Destroyed). Secondary label: `y_any` (adds Possibly damaged).
- **Image chips:** every res-9 cell whose centroid lies in the Copernicus analysed area's bounding
  box plus ~3 km (0.027°). That is about 5,600 cells, most unlabelled. Each chip is 40 × 40 pixels at 10 m,
  centred on the cell centroid, with 6 channels:
  1. Sentinel-2 post-event red,
  2. green,
  3. blue (clear-pixel medians),
  4. Sentinel-1 VV log-ratio (post/pre, dB, mean of orbits 48 and 142),
  5. VH log-ratio,
  6. Sentinel-2 brightness change (post − pre, clear in both).

  The scene windows, orbits, cloud filter and clear-pixel classes are exactly those of the main
  pipeline (`pipeline/config/project.yaml`).
- **Proxy A, ShakeMap:** USGS ShakeMap v11 MMI at the cell centroid. Available for every chip.
- **Proxy B, Microsoft AI for Good:** the share of building footprints Microsoft predicts as
  damaged in the cell. Only for cells at least 80% inside Microsoft's valid-area mask and with at
  least 3 footprints. Available in Pereira and Cali only.

## Folds (frozen in `results/transfer/folds.csv` before any training)

- **Primary: leave one city out (LOCO).** Five folds; each held-out city is never seen by any
  stage. This includes its unlabelled chips, which are dropped from proxy pretraining and from
  PCA fitting.
- **Secondary: pooled 1 km spatial blocks.** Five folds from
  `StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=2026)` on `y_confirmed`, grouped
  by block, as in the main pipeline. Chips whose 1 km block holds a test cell are dropped from
  pretraining for that fold.
- The same folds are used for every condition, every label fraction and every seed.

## Label fractions and seeds

- **Fractions:** 5%, 10%, 25%, 50% and 100% of each fold's labelled training cells.
- **Subsets:** stratified random subsets, with at least 2 positive and 2 negative cells. A subset
  is drawn once per (fold, fraction, seed) and shared by all conditions, so comparisons are
  paired. All subsets are saved to `results/transfer/subsets.parquet`.
- **Seeds:** 5 seeds (0–4) for LOCO and 3 seeds (0–2) for block CV. Seed *s* sets the label
  subset, the downstream model and the proxy pretraining run used with it, so each seed is one
  full replicate.

## Conditions

Each condition's features are fed to two classifiers with fixed settings:

- **Logistic regression (primary):** median imputation, standardisation, L2 with C = 1.0.
  Tabular columns also get the `asinh` transform the pipeline already uses.
- **LightGBM (secondary):** the pipeline's fixed `lgbm(seed)` settings.

| Name | Features |
|---|---|
| B0 | Current tabular features (shaking, exposure, Sentinel-1/2 change, deprivation): the pipeline's `lgbm_all` set |
| B0-noshake | B0 without the 4 ShakeMap columns (to read proxy A fairly) |
| B1 | ResNet-18, ImageNet weights, **no** proxy training: 512-d average-pooled embedding → 32 PCA components |
| PA | ResNet-18 fine-tuned on proxy A (MMI) → same embedding and PCA |
| PB | ResNet-18 fine-tuned on proxy B (Microsoft share) → same embedding and PCA |
| B0+B1, B0+PA, B0+PB | B0 columns plus the 32 components |
| Cxy | Cell centroid lon/lat only (location control) |

**Network.**
- ResNet-18 with ImageNet weights. The first convolution takes 6 channels: the RGB weights are
  copied for channels 1–3, and channels 4–6 get the mean of the RGB weights.
- Chips are resized from 40 to 64 px.
- Channels are scaled by fixed physical constants, not from the data: reflectance
  (x/10000 − 0.1)/0.1, log-ratios ÷ 3 dB, brightness change ÷ 500. Missing values become 0.

**Fine-tuning.**
- AdamW, learning rate 3e-4, weight decay 1e-4, batch size 64, 6 epochs, random flips and 90°
  rotations.
- No early stopping and no validation-based choices.
- Loss: mean squared error on MMI standardised with the training-fold mean and sd (proxy A), and
  binary cross-entropy with the soft Microsoft share as target (proxy B).
- Proxy B pretraining is identical for the three LOCO folds that hold out a city without
  Microsoft coverage, so it runs once and is reused for those folds.

**PCA.** Fitted per fold on the embeddings of all pretraining-eligible chips (unlabelled images
from the training area; no labels used).

These settings were chosen once, from compute (≈ 2 minutes per pretraining run on 4 CPU cores),
not from results. Nothing is tuned.

## Metrics

All metrics are computed out-of-fold on labelled cells:

- **PR-AUC** (average precision). **Primary: macro PR-AUC**, the mean over the 5 cities of
  per-city PR-AUC. Cities differ in prevalence (9% in Cali, 61% in Buenaventura), so pooling
  would mostly measure between-city prevalence.
- **F1 at a fixed threshold of 0.5** on the classifier's own probability, with no recalibration
  (calibration is part of what is measured). Pooled over all cells.
- **Brier score**, pooled.
- **Expected calibration error (ECE)**: 10 equal-width bins, weighted by bin count, pooled.

**Uncertainty.**
- 95% intervals from 1,000 block-bootstrap replicates: 1 km blocks resampled within each city.
  Within each replicate, the metric is averaged over seeds.
- Differences between conditions are paired: same replicate, same seeds, same subsets.
- The spread across seeds (sd) is reported separately.

**Breakdowns.**
- Per-city PR-AUC.
- Deprivation group: macro PR-AUC over Quibdó, Istmina and Buenaventura (median service
  deprivation index, SDI, 0.27–0.66) against Pereira and Cali (median SDI 0.07–0.09).
- There is no rural class: all five Copernicus areas of interest are urban. The deprivation split
  is reported as the closest honest substitute, and called that.

## Hypotheses and decision rule (fixed now)

- **H1 (primary, the Xie et al. claim):** at 5% and 10% labels, LOCO, logistic regression,
  macro PR-AUC: PA > B1 and/or PB > B1.
- **H2:** at 5% and 10%, B0+PA or B0+PB > B0.
- **Decision rule:** a gain is called supported only if the paired 95% bootstrap interval of the
  difference is entirely above 0. Many cells are compared (conditions × fractions × classifiers
  × fold schemes) without multiplicity correction, so an isolated interval above 0 outside
  H1/H2 is reported as exploratory, not as a finding.

## Leakage and location checks

1. **Cxy:** a coordinates-only model. If it matches the image models, the images add nothing
   beyond location.
2. **Proxy A is mostly location.** We report:
   - the share of MMI variance explained by city alone (η²);
   - held-out-fold R² of the fine-tuned network predicting MMI, against LightGBM on lon/lat
     predicting MMI with the same folds.
3. **ShakeMap is a B0 input.** B0+PA versus B0 tests whether PA adds anything the MMI column did
   not already give; B0-noshake shows how much the ShakeMap columns themselves contribute.
4. **Proxy B:** Microsoft's predictions come from imagery but use no Copernicus labels.
   Pretraining never sees chips from the held-out city or block, so no held-out information
   enters training.
5. Every pretraining set, PCA basis and label subset is derived from the frozen folds; the test
   fold is only scored.

## Logging

Every pretraining run and every downstream fit is appended to `results/transfer/runs.jsonl`,
with:

- condition, classifier, fold scheme, fold, fraction and seed;
- data hashes (chips, cells, labelled table);
- git commit and the metrics.

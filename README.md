# Réplica

[![CI](https://github.com/nicolasbejar/replica/actions/workflows/ci.yml/badge.svg)](https://github.com/nicolasbejar/replica/actions/workflows/ci.yml)
[![Deploy site](https://github.com/nicolasbejar/replica/actions/workflows/pages.yml/badge.svg)](https://github.com/nicolasbejar/replica/actions/workflows/pages.yml)

**Live site: https://nicolasbejar.github.io/replica/** (English / Español)

**Uncertainty-aware earthquake damage prioritization for the 10 August 2026 Colombia earthquake.**

> ⚠️ **Research prototype. Not for operational use.** Nothing here has been validated for
> emergency decisions. Numbers below come from public data and pipeline outputs only.

On 10 August 2026 a M7.4 intermediate-depth earthquake (USGS `us6000tjl2`, ~116 km deep) struck
near San José del Palmar, Chocó. Because it was deep, shaking was strong over a wide area, and damage
was reported in cities more than 100 km apart: Pereira, Cali, Buenaventura, Quibdó, Istmina.

Right after the event I built a quick prototype that estimated damage from satellite imagery.
Nobody used it: it had no validated labels, no uncertainty, and nothing a responder could trust.
Réplica ("aftershock") is the rebuild, organized around three questions:

1. **Fairness**: does damage detection work as well in poorer towns (Quibdó, Istmina, Buenaventura)
   as in richer cities (Cali, Pereira)?
2. **Noisy labels**: how do we learn reliable damage signals when labels are scarce and noisy?
3. **Trust**: how do we show what the model knows and what it does not?

![A 30-second tour: the epicentre, damage scores and Copernicus labels in Pereira, the Sentinel-2 before/after swipe, the 90% conformal sets in Buenaventura with a cell's SHAP drivers, the priority list and the validation page](docs/img/demo.gif)

**In one paragraph.** A model trained on four cities ranks damage in a fifth better than shaking or
building counts and better than a placebo, so the satellite signal is real. But it is poorly
calibrated across cities, it can commit to a confident answer in very few cells, and in
Buenaventura, the hardest-hit city and poorer than Cali and Pereira, its priority list does worse
than random. Réplica shows all of this in the interface instead of hiding it.

### Results at a glance

All numbers are measured on cities the model never saw (leave one city out), with 95% block-bootstrap
intervals. They are copied from the generated tables further down.

| Question | Result |
|---|---|
| Is there an earthquake signal in free satellite data? | Yes. Sentinel-1/2 change vs. the same features at a pre-earthquake placebo date: macro AUC +0.23 [+0.10, +0.31] |
| How well does it rank damage in a new city? | Macro AUC 0.69 [0.60, 0.76] (Damaged/Destroyed); 0.81 in Pereira, 0.52 in Buenaventura |
| Is it fair across poorer and richer places? | Not across cities: it works in Cali and Pereira and is near chance in Buenaventura and Istmina. Within cities, no measurable gap between more and less deprived blocks |
| Does filtering noisy labels by agreement help? | No: −0.04 [−0.07, +0.01] macro AUC, no better than removing random cells |
| Are its probabilities trustworthy? | Not across cities: calibration gaps from −0.20 (Pereira) to +0.38 (Cali). At 90% confidence it commits to an answer in 6% of cells |
| Would its priority list help? | Top 20% of cells hold 45% of graded damage on average (random 20%), but only 14% [7%, 26%] in Buenaventura |

## Status

| Milestone | State |
|---|---|
| M0 Verify every data source and license | ✅ [`docs/DATA_SOURCES.md`](docs/DATA_SOURCES.md) |
| M1 One municipality (Pereira) end to end with real data | ✅ |
| M2 All labelled cities, LightGBM, leave-one-city-out validation, label-agreement filtering | ✅ |
| M3 Web explorer on real outputs (EN/ES, mobile, before/after swipe) | ✅ |
| M4 Calibration, conformal sets and intervals, fairness audit, prioritization, SHAP | ✅ |
| M5 Reproducibility check, accessibility audit, deployment to GitHub Pages | ✅ |
| Low-label transfer experiment after Xie et al. (2016): proxy pretraining did not help (negative result) | ✅ [`results/transfer_experiment.md`](results/transfer_experiment.md) |

## Findings

**Milestone 4 findings.** Each point is backed by the generated M4 tables below.

1. **The ranking helps on average and fails where it is needed most.** Ranking cells by expected
   damaged buildings puts 45% of graded damage in the top 20% of cells (macro over cities; random
   20%, building count 27%, shaking 19%, oracle 85%). In Buenaventura, the city with by far the most
   graded damage (310 graded buildings in labelled cells), the same ranking captures only 14% [7%, 26%], below random and
   below simply counting buildings. A macro average would hide this.
2. **Calibration does not transfer between cities.** Probabilities calibrated on four cities are
   too high in Cali (+0.38) and Istmina (+0.23) and too low in Pereira (−0.20) and Buenaventura
   (−0.16). Pooled, the calibrated curve is no closer to the diagonal than the raw model. With a
   fixed threshold of 0.5, recall in Pereira is 0.02 even though its ranking AUC is 0.77. A single
   decision threshold would treat cities very differently.
3. **Honest uncertainty means few decisions.** At the pre-registered 90% level, conformal sets
   cover 98% of labelled cells but commit to a single answer in only 6%; at 70% the model commits in
   84% with 74% coverage. Count intervals reach 86–100% coverage in four cities but 79% [70%, 88%]
   in Buenaventura: the guarantee does not carry to a city unlike the training ones, and here it
   fails in the hardest-hit city.
4. **Within cities, no measurable gap by poverty.** Comparing the most and least deprived thirds
   of blocks inside the same city, ranking quality is 0.76 [0.65, 0.86] versus 0.64 [0.55, 0.74],
   with overlapping intervals. The least-deprived third is over-predicted slightly (+0.12, interval
   touching zero). Between cities, the poorer coastal and Chocó towns are where the model fails;
   that gap is real, but city and poverty cannot be separated with five cities.
5. **Weighting by vulnerability did not cost accuracy.** Multiplying expected damage by
   (1 + SDI) left macro capture unchanged (46% vs 45%) and raised Buenaventura's from 14% to 24%.
   The weight is a value judgment and is adjustable on the Priorities page.

**Milestone 2 findings.**

1. **Transfer to an unseen city is much weaker than within-city performance.** Trained on four
   cities and tested on the fifth, the best models reach a macro AUC of roughly 0.63–0.70, compared
   with above 0.80 inside Pereira alone. Within-city numbers overstate what a responder would get in
   a new place.
2. **The model is worse where people are poorer, but this does not show why.** Satellite change
   ranks cells well in Pereira and Cali (low deprivation, fully cloud-free) and is close to chance in
   Buenaventura, which has the most labelled damage. Istmina has six positive cells, too few to say
   anything. City, deprivation, building typology, coastal setting and the imagery Copernicus used
   are all confounded at five cities. The fairness audit (M4) will look within cities.
3. **The satellite signal is real, not seasonal.** In every comparison, the real event dates beat
   the placebo dates (all imagery before the earthquake) by about +0.23 macro AUC. The placebo model
   scores somewhat *below* 0.5 out of city; we do not yet have an explanation and report it as is.
4. **Shaking alone does not transfer.** ShakeMap intensity varies more between cities than within
   them, and higher intensity did not mean a higher damage share across these five cities
   (Buenaventura was hit hard at lower intensity). Out of city, shaking alone is near chance.
5. **Label-agreement filtering did not help (question 2).** Dropping the training cells where
   Copernicus and Microsoft AI for Good disagree slightly lowered or did not change the
   out-of-city AUC, and was no better than removing the same number of random cells. At this scale
   (two cities with both sources, 180 cells, about 34 disagreements), removing labels costs more
   than the noise it removes. This is a negative result, and we keep it.
6. **The vulnerability index adds no predictive power** (Δ ≈ 0). It stays in the project for
   prioritization and the fairness audit, where it belongs, not as a predictor.

**Caveats that apply throughout.**

- **This is a conditional, high-prevalence setting.** Copernicus only graded areas where damage was
  already known, so many cells are positive. These AUCs measure *ranking inside affected areas*,
  not regional damage detection, which Copernicus itself declared infeasible from Sentinel-1 for this
  event (AOI 00, "remote sensing limitations").
- **Small samples.** 403 labelled cells in total; Cali has 10 positive cells and Istmina 6. Read
  intervals, not point estimates.
- **Correction to an earlier expectation.** Scene-level cloud cover suggested Sentinel-2 would be
  unusable in Chocó (no scene under 20% cloud in Quibdó or Istmina). Per-pixel compositing over
  several scenes recovers cloud-free views for over 90% of cells there, so optical blindness does
  *not* explain the weaker results in those towns.
- **Two negative controls** guard every satellite result: coordinates alone (spatial-trend leakage)
  and Sentinel-1 at placebo dates.
- The Microsoft AI for Good predictions are a **baseline and a second noisy label**, with credit.
  They cover only Cali and Pereira and were produced from post-event imagery only.

## Results: Milestone 1 (Pereira only, within-city spatial CV)

The table below is generated by `make pereira` from `web/public/data/pereira/metrics.json`;
do not edit it by hand.

<!-- results:start -->
**Pereira**, 87 labelled H3 cells in 15 spatial blocks of 1 km. Positive = cell contains ≥1 building graded by Copernicus EMS. Prevalence: 0.52 (any grade), 0.46 (Damaged/Destroyed). Out-of-fold ROC AUC with 95% block-bootstrap intervals.

| Model | AUC, any grade | AUC, Damaged/Destroyed |
|---|---|---|
| Shaking only (ShakeMap MMI, PGA, PGV, σ) | 0.70 [0.55, 0.84] | 0.80 [0.70, 0.88] |
| Exposure only (building count, built fraction) | 0.53 [0.41, 0.67] | 0.58 [0.46, 0.71] |
| Sentinel-1 change only | 0.83 [0.69, 0.93] | 0.84 [0.72, 0.92] |
| Sentinel-2 change only | 0.75 [0.60, 0.86] | 0.79 [0.65, 0.89] |
| Sentinel-1 + Sentinel-2 change | 0.81 [0.68, 0.91] | 0.84 [0.73, 0.93] |
| Shaking + exposure + change | 0.79 [0.66, 0.90] | 0.86 [0.74, 0.94] |
| Control: coordinates only | 0.55 [0.42, 0.71] | 0.35 [0.26, 0.48] |
| Control: Sentinel-1 with placebo date (all pre-event) | 0.57 [0.45, 0.67] | 0.60 [0.45, 0.73] |

Paired differences (same bootstrap resamples):

- `sar_vs_placebo`: Δ AUC +0.27 [+0.16, +0.39] (any grade); +0.23 [+0.12, +0.33] (Damaged/Destroyed)
- `change_vs_shaking`: Δ AUC +0.11 [-0.00, +0.19] (any grade); +0.04 [-0.03, +0.10] (Damaged/Destroyed)
- `combined_vs_shaking`: Δ AUC +0.09 [-0.01, +0.15] (any grade); +0.06 [+0.00, +0.11] (Damaged/Destroyed)

Microsoft AI for Good comparison (48 cells fully inside its assessed area): AUC of its damaged-building count 0.73 [0.64, 0.84]; our combined model on the same cells 0.78 [0.62, 0.92]. Cell-level agreement with Copernicus: 0.69 (Cohen's κ 0.29; both damaged 25, only Copernicus 5, only Microsoft 10, neither 8).
<!-- results:end -->

## Results: Milestone 2 (all labelled cities, leave-one-city-out)

Generated by `uv run replica multicity` from `web/public/data/multicity/metrics.json`.

<!-- results-m2:start -->
Labelled cells per city (positives: any grade / Damaged-Destroyed; median SDI; mean share of cell seen cloud-free by Sentinel-2 before and after):

| City | Cells | Positives | Median SDI | Sentinel-2 clear |
|---|---|---|---|---|
| pereira | 87 | 45 / 40 | 0.083 | 1.00 |
| cali | 132 | 10 / 9 | 0.067 | 1.00 |
| quibdo | 49 | 22 / 13 | 0.580 | 0.91 |
| istmina | 28 | 6 / 6 | 0.654 | 0.94 |
| buenaventura | 107 | 60 / 56 | 0.265 | 0.97 |

**Leave-one-city-out ROC AUC, label = any grade** (macro mean over cities; 95% block bootstrap):

| Model | Macro | pereira | cali | quibdo | istmina | buenaventura |
|---|---|---|---|---|---|---|
| Shaking only | 0.49 [0.39, 0.56] | 0.55 [0.39, 0.68] | 0.76 [0.51, 0.93] | 0.42 [0.27, 0.56] | 0.29 [0.00, 0.48] | 0.44 [0.31, 0.57] |
| Exposure only | 0.58 [0.50, 0.66] | 0.60 [0.44, 0.76] | 0.55 [0.33, 0.79] | 0.59 [0.40, 0.79] | 0.52 [0.35, 0.73] | 0.62 [0.47, 0.74] |
| Sentinel-1 + Sentinel-2 change | 0.65 [0.55, 0.74] | 0.82 [0.68, 0.92] | 0.75 [0.50, 0.93] | 0.65 [0.45, 0.79] | 0.51 [0.22, 0.87] | 0.49 [0.37, 0.63] |
| Logistic: shaking + exposure + change | 0.64 [0.52, 0.72] | 0.77 [0.63, 0.88] | 0.75 [0.51, 0.94] | 0.68 [0.48, 0.80] | 0.51 [0.06, 0.82] | 0.47 [0.35, 0.61] |
| LightGBM: shaking + exposure + change | 0.63 [0.54, 0.71] | 0.81 [0.70, 0.90] | 0.74 [0.55, 0.93] | 0.60 [0.46, 0.79] | 0.45 [0.12, 0.75] | 0.52 [0.40, 0.63] |
| LightGBM: + vulnerability (SDI) | 0.63 [0.54, 0.71] | 0.77 [0.66, 0.87] | 0.75 [0.58, 0.92] | 0.58 [0.41, 0.76] | 0.52 [0.15, 0.88] | 0.52 [0.38, 0.63] |
| Control: Sentinel-1 placebo date | 0.42 [0.36, 0.52] | 0.33 [0.24, 0.49] | 0.39 [0.23, 0.51] | 0.53 [0.33, 0.71] | 0.45 [0.25, 0.90] | 0.39 [0.27, 0.51] |

Pooled spatial-block CV (optimistic reference), LightGBM + SDI: macro AUC 0.62 [0.53, 0.70].

- `lgbm_all_minus_shaking`: Δ macro AUC +0.14 [+0.02, +0.27]
- `change_minus_placebo`: Δ macro AUC +0.23 [+0.10, +0.31]
- `lgbm_all_minus_no_vulnerability`: Δ macro AUC +0.00 [-0.03, +0.03]

Label-agreement filtering (34 of 180 Microsoft-covered cells disagree with Copernicus): macro AUC all labels 0.63 [0.54, 0.71]; agreement-filtered 0.59 [0.50, 0.68]; random removal of the same size 0.60 [0.52, 0.68] (ensemble of 20 runs; single runs 0.59–0.62, 95% of them at least as good as the filtered model). Δ filtered − all -0.04 [-0.07, +0.01]; Δ filtered − random -0.01 [-0.04, +0.02].

**Leave-one-city-out ROC AUC, label = Damaged/Destroyed** (macro mean over cities; 95% block bootstrap):

| Model | Macro | pereira | cali | quibdo | istmina | buenaventura |
|---|---|---|---|---|---|---|
| Shaking only | 0.54 [0.44, 0.61] | 0.67 [0.53, 0.78] | 0.78 [0.61, 0.91] | 0.49 [0.30, 0.61] | 0.30 [0.00, 0.50] | 0.47 [0.33, 0.61] |
| Exposure only | 0.57 [0.50, 0.66] | 0.57 [0.42, 0.70] | 0.58 [0.36, 0.81] | 0.54 [0.39, 0.70] | 0.55 [0.38, 0.75] | 0.64 [0.51, 0.75] |
| Sentinel-1 + Sentinel-2 change | 0.68 [0.59, 0.76] | 0.86 [0.74, 0.94] | 0.81 [0.57, 0.97] | 0.69 [0.59, 0.79] | 0.51 [0.20, 0.81] | 0.53 [0.40, 0.67] |
| Logistic: shaking + exposure + change | 0.65 [0.55, 0.72] | 0.80 [0.67, 0.90] | 0.80 [0.62, 0.98] | 0.68 [0.58, 0.78] | 0.46 [0.06, 0.72] | 0.49 [0.37, 0.63] |
| LightGBM: shaking + exposure + change | 0.70 [0.61, 0.78] | 0.82 [0.70, 0.92] | 0.82 [0.55, 0.97] | 0.73 [0.50, 0.92] | 0.58 [0.36, 0.77] | 0.54 [0.42, 0.65] |
| LightGBM: + vulnerability (SDI) | 0.69 [0.60, 0.76] | 0.81 [0.70, 0.91] | 0.86 [0.62, 0.98] | 0.71 [0.47, 0.92] | 0.53 [0.22, 0.68] | 0.52 [0.40, 0.64] |
| Control: Sentinel-1 placebo date | 0.45 [0.38, 0.54] | 0.32 [0.20, 0.50] | 0.47 [0.31, 0.60] | 0.51 [0.26, 0.69] | 0.55 [0.38, 0.88] | 0.42 [0.28, 0.56] |

Pooled spatial-block CV (optimistic reference), LightGBM + SDI: macro AUC 0.70 [0.59, 0.79].

- `lgbm_all_minus_shaking`: Δ macro AUC +0.15 [+0.07, +0.26]
- `change_minus_placebo`: Δ macro AUC +0.23 [+0.10, +0.33]
- `lgbm_all_minus_no_vulnerability`: Δ macro AUC -0.01 [-0.05, +0.01]

Label-agreement filtering (33 of 180 Microsoft-covered cells disagree with Copernicus): macro AUC all labels 0.69 [0.60, 0.76]; agreement-filtered 0.68 [0.59, 0.75]; random removal of the same size 0.68 [0.57, 0.75] (ensemble of 20 runs; single runs 0.65–0.70, 10% of them at least as good as the filtered model). Δ filtered − all -0.00 [-0.05, +0.04]; Δ filtered − random +0.01 [-0.03, +0.05].
<!-- results-m2:end -->

## Results: Milestone 4 (calibration, conformal uncertainty, fairness audit, prioritization)

Generated by `uv run replica m4` from `web/public/data/m4/metrics.json`.

<!-- results-m4:start -->
Label: any grade. Out-of-city LightGBM, isotonic calibration fitted on the other cities (nested, cross-fitted), MAPIE split-conformal sets at 90%. 95% block-bootstrap intervals.

**By city**

| Group | n | Prevalence | Mean calibrated p | Calibration gap (p − observed) | AUC | Recall @ p≥0.5 | Precision @ p≥0.5 | 90% set coverage | Uncertain share | 90% count-interval coverage |
|---|---|---|---|---|---|---|---|---|---|---|
| buenaventura | 107 | 0.56 | 0.40 | -0.16 [-0.28, -0.04] | 0.52 [0.38, 0.63] | 0.23 [0.12, 0.35] | 0.61 [0.34, 0.84] | 0.93 | 0.83 | 0.79 |
| cali | 132 | 0.08 | 0.46 | 0.38 [0.34, 0.43] | 0.75 [0.58, 0.92] | 0.30 [0.00, 0.62] | 0.50 [0.00, 1.00] | 1.00 | 0.99 | 1.00 |
| istmina | 28 | 0.21 | 0.44 | 0.23 [0.06, 0.37] | 0.52 [0.15, 0.88] | 0.67 [0.25, 1.00] | 0.25 [0.05, 0.50] | 1.00 | 0.96 | 0.89 |
| pereira | 87 | 0.52 | 0.31 | -0.20 [-0.32, -0.07] | 0.77 [0.66, 0.87] | 0.02 [0.00, 0.07] | 1.00 [1.00, 1.00] | 1.00 | 0.97 | 0.86 |
| quibdo | 49 | 0.45 | 0.32 | -0.13 [-0.33, 0.03] | 0.58 [0.41, 0.76] | 0.18 [0.06, 0.32] | 0.57 [0.17, 1.00] | 0.98 | 0.96 | 0.88 |

**By deprivation (SDI) tercile within each city**

| Group | n | Prevalence | Mean calibrated p | Calibration gap (p − observed) | AUC | Recall @ p≥0.5 | Precision @ p≥0.5 | 90% set coverage | Uncertain share | 90% count-interval coverage |
|---|---|---|---|---|---|---|---|---|---|---|
| high | 129 | 0.46 | 0.41 | -0.05 [-0.17, 0.06] | 0.76 [0.65, 0.86] | 0.22 [0.11, 0.35] | 0.65 [0.41, 0.91] | 0.99 | 0.94 | 0.87 |
| low | 131 | 0.27 | 0.39 | 0.12 [-0.00, 0.22] | 0.64 [0.55, 0.74] | 0.19 [0.07, 0.32] | 0.39 [0.17, 0.62] | 0.97 | 0.94 | 0.92 |
| mid | 128 | 0.33 | 0.40 | 0.08 [-0.04, 0.19] | 0.71 [0.61, 0.80] | 0.14 [0.05, 0.24] | 0.40 [0.18, 0.67] | 0.98 | 0.93 | 0.90 |
| unknown | 15 | 0.40 | 0.24 | -0.16 [-0.46, 0.22] | 0.37 [0.08, 0.75] | 0.00 [0.00, 0.00] | n/a | 1.00 | 1.00 | 0.80 |

**By deprivation (SDI) tercile across all cells**

| Group | n | Prevalence | Mean calibrated p | Calibration gap (p − observed) | AUC | Recall @ p≥0.5 | Precision @ p≥0.5 | 90% set coverage | Uncertain share | 90% count-interval coverage |
|---|---|---|---|---|---|---|---|---|---|---|
| high | 129 | 0.48 | 0.39 | -0.09 [-0.20, 0.01] | 0.63 [0.52, 0.72] | 0.27 [0.16, 0.39] | 0.49 [0.29, 0.69] | 0.98 | 0.91 | 0.83 |
| low | 130 | 0.18 | 0.39 | 0.21 [0.09, 0.32] | 0.72 [0.57, 0.82] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | 1.00 | 0.98 | 0.95 |
| mid | 129 | 0.40 | 0.42 | 0.02 [-0.10, 0.14] | 0.69 [0.56, 0.81] | 0.18 [0.08, 0.30] | 0.53 [0.29, 0.82] | 0.96 | 0.91 | 0.91 |
| unknown | 15 | 0.40 | 0.24 | -0.16 [-0.46, 0.22] | 0.37 [0.08, 0.75] | 0.00 [0.00, 0.00] | n/a | 1.00 | 1.00 | 0.80 |

**Conformal trade-off** (pooled): confidence → empirical coverage, share of cells with a single answer, share with both answers, share empty.

| Confidence | Coverage | Decisive | Both | Empty |
|---|---|---|---|---|
| 50% | 0.57 | 0.79 | 0.00 | 0.21 |
| 60% | 0.62 | 0.91 | 0.00 | 0.09 |
| 70% | 0.74 | 0.84 | 0.16 | 0.00 |
| 80% | 0.81 | 0.44 | 0.56 | 0.00 |
| 90% | 0.98 | 0.06 | 0.94 | 0.00 |

**Prioritization**: share of graded buildings inside the top 20% of cells (random ≈ 0.20).

| Ranking | Macro | buenaventura | cali | istmina | pereira | quibdo |
|---|---|---|---|---|---|---|
| Model: expected damaged buildings | 0.45 | 0.14 [0.07, 0.26] | 0.71 [0.27, 0.94] | 0.56 [0.00, 0.83] | 0.48 [0.19, 0.67] | 0.39 [0.15, 0.58] |
| Model × (1 + SDI) (equity-weighted) | 0.46 | 0.24 [0.09, 0.40] | 0.71 [0.30, 0.95] | 0.56 [0.00, 0.83] | 0.44 [0.18, 0.65] | 0.39 [0.14, 0.61] |
| Model: calibrated probability | 0.33 | 0.26 [0.11, 0.44] | 0.29 [0.11, 0.76] | 0.33 [0.00, 0.75] | 0.40 [0.15, 0.58] | 0.39 [0.15, 0.53] |
| Exposure: number of buildings | 0.27 | 0.28 [0.12, 0.47] | 0.47 [0.00, 0.77] | 0.00 [0.00, 0.25] | 0.35 [0.18, 0.49] | 0.24 [0.10, 0.53] |
| Shaking: MMI | 0.19 | 0.10 [0.03, 0.19] | 0.41 [0.00, 0.84] | 0.00 [0.00, 0.33] | 0.26 [0.18, 0.50] | 0.15 [0.02, 0.24] |
| Oracle: true count | 0.85 | 0.78 [0.70, 0.84] | 1.00 [1.00, 1.00] | 1.00 [0.65, 1.00] | 0.73 [0.62, 0.83] | 0.72 [0.54, 0.88] |
<!-- results-m4:end -->

## Low-label transfer experiment (proxy pretraining)

**Question.** Xie, Jean, Burke, Lobell & Ermon (2016) showed that when target labels are scarce, a
network can first be trained on an abundant proxy and its features reused with the few real labels.
Does that work for earthquake damage here?

**Setup.**
- A ResNet-18 was fine-tuned on 4,902 Sentinel-1/2 image chips, using one of two proxies:
  - ShakeMap MMI (PA);
  - Microsoft's predicted damage share (PB).
- Its features were then used with 5–100% of the Copernicus labels.
- Evaluation was leave-one-city-out, with 5 seeds and 95% block-bootstrap intervals.
- The design was preregistered before any training, in
  [`results/transfer_experiment_design.md`](results/transfer_experiment_design.md).

**Result: negative.** At 5% and 10% of the labels:
- Neither proxy beat generic ImageNet features. Macro PR-AUC differences were −0.024 to −0.004, and
  every 95% interval included 0.
- Neither proxy was distinguishable from cell coordinates alone.
- Adding proxy features to the current tabular features did not help (−0.029 to −0.001).

The current model's learning curve is flat from 5% to 100% of the labels (macro PR-AUC 0.47 at both
ends, chance 0.31). The bottleneck is the shift between cities, not the number of labels.

Pretraining on MMI mostly teaches location: city alone explains 87% of the MMI variance, and lon/lat
predicts held-out MMI better than the network (R² 0.975 against 0.73–0.76).

The full write-up has every setting, the leakage checks, the limitations and a 1,510-run log:
[`results/transfer_experiment.md`](results/transfer_experiment.md).

<p align="center"><img src="results/transfer/learning_curve_loco.png" alt="Learning curves: proxy-pretrained image features (PA, PB) track ImageNet features and coordinates near chance, below the current tabular features, at every label fraction" width="860"></p>

## The website (Milestone 3)

| What the model can say (90% sets) and why (SHAP) | Validation: calibration, conformal trade-off, fairness |
|---|---|
| ![Buenaventura coloured by 90% conformal set, with a cell's top SHAP drivers](docs/img/uncertainty.jpg) | ![Validation page with reliability diagram and fairness audit](docs/img/validation.jpg) |

| Home: title and 3D replay | Damage map in 3D |
|---|---|
| ![Overview: an illustrative 3D replay of the shaking reaching Pereira, built from real Overture footprints and Copernicus grading, above the key numbers](docs/img/landing.jpg) | ![Damage map in 3D: Overture footprints coloured by their cell's damage score, a callout on the top-ranked cell, key numbers and cell details](docs/img/explorer3d.jpg) |

| Damage map in 2D | Priorities (CSV export, adjustable weight) | Mobile, Spanish, 3D |
|---|---|---|
| ![Pereira, cells coloured by the out-of-city damage score, with Copernicus graded buildings](docs/img/explorer.jpg) | ![Priorities section](docs/img/priorities.jpg) | ![Damage map on a phone, in Spanish, in 3D](docs/img/mobile.jpg) |

The site has two layouts that share one style (Geist, blues with a peach accent, white cards,
black primary buttons):

- **Home** (one scrolling page under a sticky top bar; `#/priorities`, `#/validation` and
  `#/methods` jump to its sections, and the bar follows the scroll). It opens with the title and an
  **illustrative 3D replay**: Pereira's real Overture footprints in 3D, a red front sweeping in
  from the direction of the USGS epicentre, and buildings lighting up orange where Copernicus EMS
  graded damage in their cell. Timing is not to scale, and the card says so; it has a pause button
  and stops under `prefers-reduced-motion`. Below it: key numbers, how to use the site, the
  findings with out-of-city AUC per city, a map of where it happened, then priorities, validation
  and methods.
- **Damage map** (an analytics dashboard with a dark sidebar, breadcrumb, search `⌘K` and one
  black primary action): city tabs and a 2D/3D switch, then the map card first with layer tabs
  (score, probability, expected count, 90% sets, shaking, deprivation, radar) and a layers panel
  (Copernicus points, Microsoft predictions, analysed area, MMI contours, Sentinel-2 before/after
  and swipe, Sentinel-1 change), a callout pinned to the selected cell, the city's key numbers, a
  score histogram, the city's damage grades and its top cells. 3D extrudes ~87,000 Overture footprints coloured like
  the cell they sit in. `N` / `P` step through cells by score.

Every number and layer comes from `web/public/data`, written by the pipeline. The browser only
ranks, sorts, bins pipeline values for display (the histogram) and adds up pipeline counts. A
contract test suite reads those real files in CI, so a pipeline change that breaks the UI fails
the build. Cards and charts animate into place (dots slide from the chance line, bars and donut
segments grow, lines draw); numbers are never counted up, they appear already correct.

**Frontend decisions, briefly**

- **Vite + React + TypeScript.** Vite bundles to plain static files that GitHub Pages can host;
  no server and no API keys.
- **MapLibre GL** (open source, WebGL) with the keyless **OpenFreeMap** basemaps (light for the
  damage map, dark for the replay). If a basemap is unreachable the map falls back to a plain
  background and data layers still work. 3D uses MapLibre's own `fill-extrusion` layer.
- **3D buildings without tiles.** The pipeline writes each city's footprints in a compact form
  (integer coordinate deltas at ~0.1 m, plus cell index and height in decimetres): 4 MB in total,
  1.4 MB gzipped, fetched only when 3D is switched on and decoded in the browser into GeoJSON. A
  contract test decodes the real files. PMTiles or deck.gl would add weight without benefit at
  this size; they become worthwhile with many more cities.
- **Imagery is pre-rendered by the pipeline** as small WebP files with known bounds, instead of
  streaming tiles from a live service: reproducible, and no runtime dependency on a tile API.
- **Hash routing** (`#/explorer?city=…`), because GitHub Pages cannot route arbitrary paths to a
  single-page app; every explorer state is a shareable URL.
- **Style:** off-white page with white cards (the damage map adds a near-black frame and sidebar),
  blue scales with a peach accent, black primary buttons, segmented tabs, black tooltips. The dark
  surfaces reuse the same CSS variables under one class; text meets WCAG AA on both. The font
  (Geist) is bundled, so there are no third-party font requests.
- **Colour:** ColorBrewer Blues for model outputs (score, probability, expected count) and
  cividis for inputs (shaking, deprivation, radar change); Copernicus grades are warm tones on
  top. All are colour-blind safe, and a test checks each sequential palette is monotonic in
  lightness. Domains are fixed so colours
  compare across cities; the point colours were
  checked with a colour-vision validator, and grade is also encoded by size.
- Two MapLibre 6 pitfalls are documented in code: its worker module must be registered with
  `setWorkerUrl`, and `.maplibregl-map` forces `position: relative`, so its container needs an
  explicit size.

Run it locally (needs Node 22):

```bash
cd web && npm ci
```

```bash
npm run dev
```

Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

**Accessibility.** Every page, in English and Spanish, passes an automated axe-core audit
(WCAG 2.1 A/AA plus best practices) with zero violations; run it with `web/scripts/a11y.cjs`.
Keyboard: all controls are reachable, the map pans and zooms with the arrow and +/− keys, and
`N` / `P` step through cells by score. Colour is never the only cue (point size encodes grade,
text sits beside every chart mark), and the hero map respects reduced-motion settings.

## Architecture

```mermaid
flowchart LR
  subgraph Public sources
    USGS[USGS ShakeMap v11<br/>MMI, PGA, σ]
    CEMS[Copernicus EMS EMSR916<br/>graded buildings + analysed area]
    MS[Microsoft AI for Good<br/>predicted damage]
    S1[Sentinel-1 RTC<br/>Planetary Computer]
    S2[Sentinel-2 L2A<br/>Planetary Computer]
    OV[Overture buildings<br/>2026-10-21.0]
    ZEN[DANE CNPV 2018 blocks<br/>via Zenodo package]
  end
  subgraph pipeline [pipeline/ - Python 3.11, uv]
    F[fetch<br/>checksummed manifest] --> C[cells<br/>H3 res 9 table]
    C --> SAR[sar<br/>log-ratio + placebo]
    C --> OPT[optical<br/>clear-sky change]
    SAR --> E[evaluate<br/>spatial-block CV,<br/>bootstrap CIs, controls]
    OPT --> E
    E --> X[export]
  end
  USGS & CEMS & MS & OV & ZEN --> F
  S1 --> SAR
  S2 --> OPT
  X --> W[web/public/data<br/>GeoJSON + metrics.json]
  W --> SITE[web/ static site<br/>Vite + React + MapLibre]
```

## Method

- **Unit of analysis: H3 resolution 9 cells** (~0.1 km²). A cell holds roughly a thousand 10 m
  Sentinel pixels, enough for stable change statistics; individual buildings are far smaller than a
  Sentinel pixel. Labels are attached at building level, then aggregated.
- **Labels.** Copernicus lists *only* damaged buildings. A negative therefore means "inside the
  analysed area and not graded", i.e. not visibly damaged to a photo-interpreter. Areas marked
  "not analysed" are excluded, not treated as negative. A cell is labelled only if at least half
  of it was analysed.
- **Two label definitions**: any grade (including "possibly damaged") and confirmed (Damaged or
  Destroyed). "Possibly damaged" is the noisiest class and dominates Quibdó's labels.
- **Sentinel-1**: terrain-corrected (RTC) VV and VH; per orbit, median of the last 4 pre-event
  scenes vs. the first 3 post-event scenes; log-ratio in dB plus a z-score against each pixel's
  pre-event variability; ascending and descending orbits averaged.
- **Sentinel-2**: per-pixel cloud masking with the Scene Classification layer; change only where
  a cell is at least half clear in both periods.
- **Validation**: whole 1 km spatial blocks are held out together; hyperparameters are fixed in
  advance; every metric has a block-bootstrap 95% interval.

## Reproduce

Requirements: [uv](https://docs.astral.sh/uv/), ~1 GB disk, internet access to USGS, Copernicus
EMS, Zenodo, Microsoft Planetary Computer and the Overture S3 bucket. No API keys are needed.

```bash
make setup
```

```bash
make pereira
```

Milestone 2 (all five cities, ~20 minutes):

```bash
make multicity
```

Milestone 4 (calibration, conformal, fairness audit; ~1 minute after Milestone 2):

```bash
cd pipeline && uv run replica m4
```

Website layers and imagery (needs the Milestone 2 outputs, ~3 minutes):

```bash
make web-data
```

```bash
make check
```

Everything, from scratch (~30 minutes, reuses the checksummed raw cache):

```bash
make reproduce
```

**Reproducibility check (2 December 2026).** `make reproduce` was run from an empty
`data/interim`. Every exported cell table, image, explanation file and README table came back
byte-identical to the committed ones; only generation timestamps and commit hashes changed.

Raw downloads go to `data/raw/` (git-ignored) and are recorded with sha256 checksums in
`data/raw/MANIFEST.json`. Pinned checksums for the Copernicus and Zenodo archives are in
`pipeline/config/project.yaml`; a mismatch stops the run.

## Limitations

- **Labels are urban only.** No public labels exist for rural areas. The fairness comparison is
  between poorer towns and richer cities, not rural vs. urban.
- **No Manizales labels**: Copernicus did not deliver a product there.
- **Vulnerability currently comes from a secondary source.** DANE's census-block layer could not be
  downloaded automatically (DANE's server refuses automated access), so we use the block attributes
  published in the Zenodo reproducibility package of Mestre Carrillo et al., and recompute their
  Service Deprivation Index from the raw counts. It covers only the Copernicus areas.
- **Footprints are post-event.** Only Overture releases from October 2026 onward are still hosted;
  a few collapsed buildings may already be missing.
- **The replay on the overview is an illustration, not a simulation.** The buildings, the
  direction of the epicentre and the damage grading are real; the wavefront's speed and timing
  are not modelled.
- **3D building heights are mostly estimated.** Overture has a measured height for under 1% of
  these buildings and a floor count for about 30%; floors are drawn at 3 m each and the rest as a
  single 3 m storey. The map's legend gives the share for each city. Footprints show what stood
  there, not what was damaged.
- **ShakeMap resolution is ~1 km**, so shaking varies little within one city; its value is mostly
  across cities.
- The site loads its basemap from OpenFreeMap at runtime (the only external request).
- `p_loco_lgbm` and other `p_*` scores rank cells and are not probabilities. `p_cal` is calibrated
  on the other cities and transfers poorly (M4 finding 2). Isotonic calibration on few cells reaches
  exactly 0 or 1 for 13 of 634 cells; the site shows these as "< 0.01" and "> 0.99".
- Conformal coverage is measured per city, not guaranteed: cities are not exchangeable.
- Per-cell count intervals must not be summed into a city total.

## Cite

See [`CITATION.cff`](CITATION.cff) (GitHub shows a "Cite this repository" button). Please also
cite the data providers listed below, in particular Copernicus EMS EMSR916.

The low-label experiment follows: Xie, M., Jean, N., Burke, M., Lobell, D., & Ermon, S. (2016).
*Transfer Learning from Deep Features for Remote Sensing and Poverty Mapping.* Proceedings of the
AAAI Conference on Artificial Intelligence, 30(1).

## Credits and licenses

Code: MIT ([`LICENSE`](LICENSE)). Derived data in `web/public/data`: ODbL plus source terms
([`web/public/data/LICENSE.md`](web/public/data/LICENSE.md)).

- Copernicus Emergency Management Service (© 2026 European Union), EMSR916.
- U.S. Geological Survey, ShakeMap for event us6000tjl2, version 11.
- Microsoft AI for Good Lab, *Predicted Building Damage: Colombia Earthquake 2026*, Microsoft
  Planetary Computer (CC BY 4.0).
- Contains modified Copernicus Sentinel data 2026, via Microsoft Planetary Computer.
- Building footprints © Overture Maps Foundation, OpenStreetMap contributors, Microsoft and Google (ODbL).
- DANE, Censo Nacional de Población y Vivienda 2018, via Mestre Carrillo, G. et al., "Territorial
  deprivation and remotely mapped building damage after the 2026 Colombia earthquake: A multi-city
  analysis", EGUsphere preprint egusphere-2026-5015; data and code: doi:10.5281/zenodo.22015938.
  Their question (does *damage* track deprivation?) differs from ours (does *model performance*?).

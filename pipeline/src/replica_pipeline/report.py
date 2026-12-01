"""Render the README results table from pipeline outputs, so prose never drifts from numbers."""

from __future__ import annotations

import json
from typing import Any

from .config import REPO_DIR, get_paths

START, END = "<!-- results:start -->", "<!-- results:end -->"
ROWS = [
    ("shaking", "Shaking only (ShakeMap MMI, PGA, PGV, σ)"),
    ("exposure", "Exposure only (building count, built fraction)"),
    ("sar", "Sentinel-1 change only"),
    ("optical", "Sentinel-2 change only"),
    ("change", "Sentinel-1 + Sentinel-2 change"),
    ("shaking+exposure+change", "Shaking + exposure + change"),
    ("control_location_only", "Control: coordinates only"),
    ("control_sar_placebo", "Control: Sentinel-1 with placebo date (all pre-event)"),
]


def _fmt(m: dict[str, Any]) -> str:
    lo, hi = m["ci95"]
    return f"{m['value']:.2f} [{lo:.2f}, {hi:.2f}]"


def render(city: str) -> str:
    r = json.loads((get_paths().web / city / "metrics.json").read_text())
    m = r["metrics"]
    la, lc = m["labels"]["y_any"], m["labels"]["y_confirmed"]
    lines = [
        f"**{city.title()}**, {m['n_labelled']} labelled H3 cells in {m['n_blocks']} spatial blocks "
        f"of {m['spatial_block_km']:g} km. Positive = cell contains ≥1 building graded by Copernicus EMS. "
        f"Prevalence: {la['prevalence']:.2f} (any grade), {lc['prevalence']:.2f} (Damaged/Destroyed). "
        "Out-of-fold ROC AUC with 95% block-bootstrap intervals.",
        "",
        "| Model | AUC, any grade | AUC, Damaged/Destroyed |",
        "|---|---|---|",
    ]
    for key, label in ROWS:
        if key in la["models"]:
            lines.append(f"| {label} | {_fmt(la['models'][key]['auc'])} | {_fmt(lc['models'][key]['auc'])} |")
    lines += ["", "Paired differences (same bootstrap resamples):", ""]
    for key, d in la.get("paired_auc_differences", {}).items():
        dc = lc["paired_auc_differences"][key]
        lines.append(
            f"- `{key}`: Δ AUC {d['diff']:+.2f} [{d['ci95'][0]:+.2f}, {d['ci95'][1]:+.2f}] (any grade); "
            f"{dc['diff']:+.2f} [{dc['ci95'][0]:+.2f}, {dc['ci95'][1]:+.2f}] (Damaged/Destroyed)"
        )
    ms = la.get("microsoft_subset")
    if ms:
        a = ms["agreement_with_copernicus"]
        lines += [
            "",
            f"Microsoft AI for Good comparison ({ms['n_cells_full_coverage']} cells fully inside its assessed area): "
            f"AUC of its damaged-building count {_fmt(ms['microsoft_n_damaged_raw']['auc'])}; "
            f"our combined model on the same cells {_fmt(ms['shaking+exposure+change']['auc'])}. "
            f"Cell-level agreement with Copernicus: {a['observed_agreement']:.2f} "
            f"(Cohen's κ {a['cohen_kappa']:.2f}; both damaged {a['both_damaged']}, only Copernicus {a['only_a']}, "
            f"only Microsoft {a['only_b']}, neither {a['both_undamaged']}).",
        ]
    return "\n".join(lines)


def update_readme(city: str = "pereira") -> None:
    path = REPO_DIR / "README.md"
    text = path.read_text()
    i, j = text.index(START), text.index(END)
    path.write_text(text[: i + len(START)] + "\n" + render(city) + "\n" + text[j:])


M2_START, M2_END = "<!-- results-m2:start -->", "<!-- results-m2:end -->"
M2_ROWS = [
    ("shaking", "Shaking only"),
    ("exposure", "Exposure only"),
    ("change", "Sentinel-1 + Sentinel-2 change"),
    ("shaking+exposure+change", "Logistic: shaking + exposure + change"),
    ("lgbm_no_vulnerability", "LightGBM: shaking + exposure + change"),
    ("lgbm_all", "LightGBM: + vulnerability (SDI)"),
    ("control_sar_placebo", "Control: Sentinel-1 placebo date"),
]


def _ci(m: dict[str, Any]) -> str:
    v = m["value"]
    if v is None or v != v:
        return "n/a"
    lo, hi = m["ci95"]
    return f"{v:.2f} [{lo:.2f}, {hi:.2f}]"


def _diff(m: dict[str, Any]) -> str:
    lo, hi = m["ci95"]
    return f"{m['value']:+.2f} [{lo:+.2f}, {hi:+.2f}]"


def render_multicity() -> str:
    r = json.loads((get_paths().web / "multicity" / "metrics.json").read_text())
    m = r["metrics"]
    cities = list(m["cities"])
    lines = [
        "Labelled cells per city (positives: any grade / Damaged-Destroyed; median SDI; "
        "mean share of cell seen cloud-free by Sentinel-2 before and after):",
        "",
        "| City | Cells | Positives | Median SDI | Sentinel-2 clear |",
        "|---|---|---|---|---|",
    ]
    for c, v in m["cities"].items():
        lines.append(
            f"| {c} | {v['n_labelled']} | {v['n_positive_any']} / {v['n_positive_confirmed']} | "
            f"{v['sdi_median']:.3f} | {v['s2_valid_frac_mean']:.2f} |"
        )
    for label, title in (("y_any", "any grade"), ("y_confirmed", "Damaged/Destroyed")):
        res = m["labels"][label]
        lines += [
            "",
            f"**Leave-one-city-out ROC AUC, label = {title}** (macro mean over cities; 95% block bootstrap):",
            "",
            "| Model | Macro | " + " | ".join(cities) + " |",
            "|---|---|" + "---|" * len(cities),
        ]
        for key, name in M2_ROWS:
            e = res["loco"][key]
            cells = [_ci(e["per_city"][c]["auc"]) for c in cities]
            lines.append(f"| {name} | {_ci(e['macro_auc'])} | " + " | ".join(cells) + " |")
        pooled = res["pooled_block_cv"]["lgbm_all"]["macro_auc"]
        lines += ["", f"Pooled spatial-block CV (optimistic reference), LightGBM + SDI: macro AUC {_ci(pooled)}.", ""]
        for k, d in res["loco_differences"].items():
            lines.append(f"- `{k}`: Δ macro AUC {_diff(d)}")
        lf = res["label_filtering"]
        ma, df_ = lf["macro_auc"], lf["differences"]
        rr = ma["random_removal_runs"]
        lines += [
            "",
            f"Label-agreement filtering ({lf['n_disagreeing_cells']} of "
            f"{lf['n_training_cells_with_microsoft_coverage']} Microsoft-covered cells disagree with Copernicus): "
            f"macro AUC all labels {_ci(ma['all_labels'])}; agreement-filtered {_ci(ma['agreement_filtered'])}; "
            f"random removal of the same size {_ci(ma['random_removal_mean_prediction'])} "
            f"(ensemble of {rr['n']} runs; single runs {rr['min']:.2f}–{rr['max']:.2f}, "
            f"{rr['share_ge_filtered']:.0%} of them at least as good as the filtered model). "
            f"Δ filtered − all {_diff(df_['filtered_minus_all'])}; "
            f"Δ filtered − random {_diff(df_['filtered_minus_random'])}.",
        ]
    return "\n".join(lines)


def update_readme_multicity() -> None:
    path = REPO_DIR / "README.md"
    text = path.read_text()
    i, j = text.index(M2_START), text.index(M2_END)
    path.write_text(text[: i + len(M2_START)] + "\n" + render_multicity() + "\n" + text[j:])

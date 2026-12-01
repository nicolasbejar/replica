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

"""Write compact, self-describing outputs for the static website.

Everything the UI shows must come from these files. Each file carries the research-prototype
disclaimer, the pipeline version and the provenance of its inputs.
"""

from __future__ import annotations

import json
import subprocess
from datetime import UTC, datetime
from typing import Any

import numpy as np
import pandas as pd

from . import features as F
from .config import REPO_DIR, get_paths, load_config

DISCLAIMER = "Research prototype. Not for operational use."
ATTRIBUTION = [
    "Copernicus Emergency Management Service (© 2026 European Union), EMSR916.",
    "U.S. Geological Survey, ShakeMap us6000tjl2 (version 11).",
    "Microsoft AI for Good Lab, Predicted Building Damage: Colombia Earthquake 2026, "
    "via Microsoft Planetary Computer (CC BY 4.0).",
    "Contains modified Copernicus Sentinel data 2026; Sentinel-1 RTC and Sentinel-2 L2A "
    "via Microsoft Planetary Computer.",
    "Building footprints © Overture Maps Foundation, OpenStreetMap contributors, Microsoft, Google (ODbL).",
    "Census-block indicators: DANE CNPV 2018, via Mestre Carrillo et al., "
    "Zenodo doi:10.5281/zenodo.22015938 (CC BY 4.0 / ODbL).",
]

CELL_PROPS = [
    "h3",
    "city",
    "labelled",
    "frac_analysed",
    "y_any",
    "y_confirmed",
    "n_buildings",
    "n_buildings_analysed",
    "n_possibly_damaged",
    "n_damaged",
    "n_destroyed",
    "built_fraction",
    "mmi",
    "pga_pctg",
    "mmi_std",
    "sdi",
    "persons_2018",
    "ms_frac_valid",
    "ms_n_buildings",
    "ms_n_damaged",
    "ms_y",
    "s1_vv_lr_mean",
    "s1_vv_absz_mean",
    "s1_vh_absz_mean",
    "s2_d_bright_mean",
    "s2_valid_frac",
]


def _git_rev() -> str:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"], cwd=REPO_DIR, capture_output=True, text=True, check=True
        )
        return out.stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def _clean(v: Any, digits: int = 4) -> Any:
    if isinstance(v, (bool, np.bool_)):
        return bool(v)
    if isinstance(v, (int, np.integer)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        return None if np.isnan(v) else round(float(v), digits)
    return v


def sanitize(obj: Any) -> Any:
    """Recursively replace NaN/inf with None so the JSON is valid (json.dumps does not route
    plain floats through `default`)."""
    if isinstance(obj, dict):
        return {k: sanitize(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [sanitize(v) for v in obj]
    if isinstance(obj, (float, np.floating)):
        return None if not np.isfinite(obj) else float(obj)
    return _clean(obj)


def _meta(city: str) -> dict[str, Any]:
    paths = get_paths()
    manifest = json.loads(paths.manifest.read_text()) if paths.manifest.exists() else {}
    return {
        "disclaimer": DISCLAIMER,
        "city": city,
        "generated_utc": datetime.now(UTC).isoformat(timespec="seconds"),
        "pipeline_commit": _git_rev(),
        "config": {k: load_config()[k] for k in ("grid", "sentinel1", "sentinel2", "evaluation")},
        "inputs": {k: {"url": v["url"], "sha256": v["sha256"]} for k, v in manifest.items()},
        "attribution": ATTRIBUTION,
    }


def export_city(city: str) -> None:
    paths = get_paths()
    out = paths.web / city
    out.mkdir(parents=True, exist_ok=True)
    t = F.load_city_table(city)
    score_cols: list[str] = []
    oof_path = paths.interim / f"{city}_oof.parquet"
    if oof_path.exists():  # single-city baselines (Milestone 1; Pereira)
        oof = pd.read_parquet(oof_path)
        keep = {c: c.replace("__y_any", "") for c in oof.columns if c.endswith("__y_any")}
        t = t.merge(oof[["h3", *keep]].rename(columns=keep), on="h3", how="left")
        score_cols = list(keep.values())
    multi = paths.interim / "multicity_all_cells.parquet"
    if multi.exists():
        mc = pd.read_parquet(multi)
        mc = mc[mc["city"] == city][["h3", "loco_lgbm_all__y_any", "loco_lgbm_all__y_confirmed"]]
        mc = mc.rename(
            columns={"loco_lgbm_all__y_any": "p_loco_lgbm", "loco_lgbm_all__y_confirmed": "p_loco_lgbm_confirmed"}
        )
        t = t.merge(mc, on="h3", how="left")
        score_cols += ["p_loco_lgbm", "p_loco_lgbm_confirmed"]

    m4 = paths.interim / "m4_cells.parquet"
    if m4.exists():
        u = pd.read_parquet(m4)
        u = u[u["city"] == city]
        t = t.merge(u[["h3", "p_cal", "conformal_state", "count_pred", "count_lo", "count_hi"]], on="h3", how="left")
        score_cols += ["p_cal", "conformal_state", "count_pred", "count_lo", "count_hi"]
        drivers = {
            str(h): [{**d, "shap": round(float(d["shap"]), 4), "value": _clean(d["value"])} for d in ds]
            for h, ds in zip(u["h3"].tolist(), u["drivers"].tolist(), strict=True)
        }
        (out / "drivers.json").write_text(
            json.dumps(
                {
                    "disclaimer": DISCLAIMER,
                    "units": "SHAP values in log-odds of the out-of-city classifier",
                    "cells": drivers,
                },
                separators=(",", ":"),
                default=_clean,
            )
        )

    features = []
    for _, row in t.iterrows():
        props = {c: _clean(row[c]) for c in CELL_PROPS + score_cols if c in t.columns}
        geom = row.geometry.__geo_interface__
        geom = {
            "type": geom["type"],
            "coordinates": [[[round(x, 6), round(y, 6)] for x, y in ring] for ring in geom["coordinates"]],
        }
        features.append({"type": "Feature", "id": row["h3"], "geometry": geom, "properties": props})
    fc = {
        "type": "FeatureCollection",
        "metadata": {
            "disclaimer": DISCLAIMER,
            "note": "p_* columns are out-of-fold scores from Milestone 1 baselines; NOT calibrated probabilities.",
        },
        "features": features,
    }
    (out / "cells.geojson").write_text(json.dumps(fc, separators=(",", ":")))

    metrics_path = paths.interim / f"{city}_metrics.json"
    metrics = json.loads(metrics_path.read_text()) if metrics_path.exists() else None
    sar_prov = json.loads((paths.interim / f"{city}_sar_provenance.json").read_text())
    opt_path = paths.interim / f"{city}_optical_provenance.json"
    report = {
        "meta": _meta(city),
        "metrics": metrics,
        "imagery": {
            "sentinel1": sar_prov,
            "sentinel2": json.loads(opt_path.read_text()) if opt_path.exists() else None,
        },
        "summary": summarize(t),
    }
    (out / "metrics.json").write_text(json.dumps(report, indent=2, default=_clean, allow_nan=False))


def summarize(t: pd.DataFrame) -> dict[str, Any]:
    """Headline numbers for the landing page, computed from the cell table only."""
    L = t[t["labelled"]]
    return {
        "n_cells": int(len(t)),
        "n_labelled_cells": int(len(L)),
        "n_cells_with_graded_damage": int(L["y_any"].sum()),
        "n_graded_buildings": int(t["n_damaged_any"].sum()),
        "n_buildings_analysed": int(t["n_buildings_analysed"].sum()),
        "mmi_range": [_clean(t["mmi"].min(), 2), _clean(t["mmi"].max(), 2)],
    }


def export_m4() -> None:
    paths = get_paths()
    out = paths.web / "m4"
    out.mkdir(parents=True, exist_ok=True)
    metrics = json.loads((paths.interim / "m4_metrics.json").read_text())
    report = {"meta": _meta("all"), "metrics": metrics}
    report["meta"]["city"] = sorted(load_config()["cities"])
    (out / "metrics.json").write_text(json.dumps(sanitize(report), indent=2, allow_nan=False))


def export_multicity() -> None:
    paths = get_paths()
    out = paths.web / "multicity"
    out.mkdir(parents=True, exist_ok=True)
    metrics = json.loads((paths.interim / "multicity_metrics.json").read_text())
    meta = _meta("all")
    meta["city"] = sorted(load_config()["cities"])
    report = {"meta": meta, "metrics": metrics}
    (out / "metrics.json").write_text(json.dumps(report, indent=2, default=_clean, allow_nan=False))

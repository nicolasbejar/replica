"""Command-line entry point: `uv run replica <step> --city pereira`."""

from __future__ import annotations

import argparse
import logging

from . import fetch
from .config import get_paths, load_config


def _bbox(city: str) -> tuple[float, float, float, float]:
    from . import sources

    x0, y0, x1, y1 = sources.load_cems(city).analysed.bounds
    pad = 0.005  # ~500 m so cells on the AOI edge get all their buildings
    return (x0 - pad, y0 - pad, x1 + pad, y1 + pad)


def step_fetch(city: str) -> None:
    fetch.fetch_shakemap()
    fetch.fetch_cems()
    fetch.fetch_zenodo()
    fetch.fetch_microsoft(city)
    fetch.fetch_overture(city, _bbox(city))


def step_cells(city: str) -> None:
    from .cells import build_cells

    out = get_paths().interim / f"{city}_cells.parquet"
    out.parent.mkdir(parents=True, exist_ok=True)
    build_cells(city).to_parquet(out)


def step_sar(city: str) -> None:
    from .sar import sar_features

    out = get_paths().interim / f"{city}_sar.parquet"
    sar_features(city).to_parquet(out)
    shift = int(load_config()["evaluation"]["placebo_shift_days"])
    sar_features(city, placebo_shift_days=shift).to_parquet(get_paths().interim / f"{city}_sar_placebo.parquet")


def step_optical(city: str) -> None:
    from .optical import optical_features

    out = get_paths().interim / f"{city}_optical.parquet"
    optical_features(city).to_parquet(out)


def step_evaluate(city: str) -> None:
    from .evaluate import evaluate_city

    evaluate_city(city)


def step_export(city: str) -> None:
    from .export import export_city

    export_city(city)


def step_report(city: str) -> None:
    from .report import update_readme

    update_readme(city)


STEPS = {
    "fetch": step_fetch,
    "cells": step_cells,
    "sar": step_sar,
    "optical": step_optical,
    "evaluate": step_evaluate,
    "export": step_export,
    "report": step_report,
}


def run_multicity_step() -> None:
    from .export import export_city, export_multicity
    from .multicity import run_multicity
    from .report import update_readme_multicity

    run_multicity()
    export_multicity()
    for city in load_config()["cities"]:
        export_city(city)
    update_readme_multicity()


def run_web_step() -> None:
    from .web_layers import export_web

    export_web()


def run_m4_step() -> None:
    from .export import export_city, export_m4
    from .fairness import run_m4
    from .report import update_readme_m4
    from .web_layers import export_index

    run_m4()
    export_m4()
    for city in load_config()["cities"]:
        export_city(city)
    export_index()
    update_readme_m4()


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Réplica pipeline (research prototype).")
    parser.add_argument("step", choices=[*STEPS, "all", "multicity", "web", "m4"])
    parser.add_argument("--city", default="pereira", choices=sorted(load_config()["cities"]))
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    if args.step == "m4":
        run_m4_step()
        return
    if args.step == "web":
        run_web_step()
        return
    if args.step == "multicity":
        run_multicity_step()
        return
    steps = list(STEPS) if args.step == "all" else [args.step]
    for s in steps:
        logging.info("=== %s (%s)", s, args.city)
        STEPS[s](args.city)


if __name__ == "__main__":
    main()

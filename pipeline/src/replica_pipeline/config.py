"""Project configuration and filesystem layout."""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

PIPELINE_DIR = Path(__file__).resolve().parents[2]
REPO_DIR = PIPELINE_DIR.parent
CONFIG_PATH = PIPELINE_DIR / "config" / "project.yaml"


@dataclass(frozen=True)
class Paths:
    """Where raw downloads, intermediate tables and web outputs live."""

    data: Path

    @property
    def raw(self) -> Path:
        return self.data / "raw"

    @property
    def interim(self) -> Path:
        return self.data / "interim"

    @property
    def web(self) -> Path:
        return REPO_DIR / "web" / "public" / "data"

    @property
    def manifest(self) -> Path:
        return self.raw / "MANIFEST.json"


def get_paths() -> Paths:
    """Data directory defaults to `<repo>/data` (git-ignored); override with REPLICA_DATA."""
    return Paths(Path(os.environ.get("REPLICA_DATA", REPO_DIR / "data")))


@lru_cache(maxsize=1)
def load_config(path: Path = CONFIG_PATH) -> dict[str, Any]:
    with open(path, encoding="utf-8") as f:
        cfg: dict[str, Any] = yaml.safe_load(f)
    return cfg


def city_config(city: str) -> dict[str, Any]:
    cities: dict[str, Any] = load_config()["cities"]
    if city not in cities:
        raise KeyError(f"Unknown city '{city}'. Known: {sorted(cities)}")
    return dict(cities[city])

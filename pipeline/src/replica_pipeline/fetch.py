"""Download raw public data into a local, git-ignored cache.

Every file is recorded in `data/raw/MANIFEST.json` with its source URL, size and
sha256 so that a later run can prove it used the same inputs.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import requests

from .config import city_config, get_paths, load_config

log = logging.getLogger(__name__)
CHUNK = 1 << 20


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(CHUNK), b""):
            h.update(block)
    return h.hexdigest()


def _record(path: Path, url: str, extra: dict[str, Any] | None = None) -> None:
    paths = get_paths()
    manifest: dict[str, Any] = {}
    if paths.manifest.exists():
        manifest = json.loads(paths.manifest.read_text())
    key = str(path.relative_to(paths.raw))
    manifest[key] = {
        "url": url.split("?")[0],  # never store signed query strings
        "bytes": path.stat().st_size,
        "sha256": sha256_file(path),
        "retrieved_utc": datetime.now(UTC).isoformat(timespec="seconds"),
        **(extra or {}),
    }
    paths.manifest.write_text(json.dumps(manifest, indent=2, sort_keys=True))


def download(url: str, dest: Path, expected_sha256: str | None = None, force: bool = False) -> Path:
    """Stream `url` to `dest` (skipped if present) and verify the checksum when one is pinned."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and not force:
        log.info("cached: %s", dest)
        manifest = get_paths().manifest
        known = json.loads(manifest.read_text()) if manifest.exists() else {}
        if str(dest.relative_to(get_paths().raw)) not in known:
            _record(dest, url)
    else:
        tmp = dest.with_suffix(dest.suffix + ".part")
        with requests.get(url, stream=True, timeout=600) as r:
            r.raise_for_status()
            with open(tmp, "wb") as f:
                for block in r.iter_content(CHUNK):
                    f.write(block)
        tmp.replace(dest)
        _record(dest, url)
    if expected_sha256 is not None:
        got = sha256_file(dest)
        if got != expected_sha256:
            raise ValueError(f"Checksum mismatch for {dest}: {got} != {expected_sha256}")
    return dest


def _extract(zip_path: Path, out_dir: Path) -> None:
    with zipfile.ZipFile(zip_path) as z:
        z.extractall(out_dir)


def fetch_shakemap() -> None:
    cfg = load_config()["event"]["shakemap"]
    out = get_paths().raw / "usgs"
    for name in ("grid.xml", "uncertainty.xml", "cont_mmi.json"):
        download(f"{cfg['base_url']}/{name}", out / name)
    event_id = load_config()["event"]["usgs_id"]
    download(f"https://earthquake.usgs.gov/fdsnws/event/1/query?eventid={event_id}&format=geojson", out / "event.json")


def fetch_cems() -> None:
    cfg = load_config()["cems"]
    out = get_paths().raw / "cems"
    bundle = download(cfg["bundle_url"], out / "EMSR916_products.zip", cfg["bundle_sha256"])
    products = out / "products"
    if not products.exists():
        _extract(bundle, products)
    for inner in products.glob("*.zip"):
        target = products / inner.stem
        if not target.exists():
            _extract(inner, target)


def fetch_zenodo() -> None:
    cfg = load_config()["zenodo"]
    out = get_paths().raw / "zenodo"
    z = download(cfg["url"], out / "z.zip", cfg["sha256"])
    if not (out / "x").exists():
        _extract(z, out / "x")


def fetch_microsoft(city: str) -> None:
    item_id = city_config(city).get("ms_item")
    if not item_id:
        log.info("No Microsoft AI for Good predictions for %s", city)
        return
    import planetary_computer as pc
    import pystac_client

    cfg = load_config()["microsoft"]
    catalog = pystac_client.Client.open(cfg["stac_api"], modifier=pc.sign_inplace)
    collection = catalog.get_collection(cfg["collection"])
    item = collection.get_item(item_id) if collection is not None else None
    if item is None:
        raise RuntimeError(f"STAC item {item_id} not found")
    out = get_paths().raw / "ms"
    for key, ext in (("overture-buildings", ".gpkg"), ("valid-area-mask", ".geojson")):
        dest = out / f"{item_id}_{key}{ext}"
        download(item.assets[key].href, dest)


def fetch_overture(city: str, bbox: tuple[float, float, float, float]) -> Path:
    """Footprints intersecting `bbox` from the pinned Overture release, saved as GeoParquet."""
    import geopandas as gpd
    import pyarrow.compute as pac
    import pyarrow.dataset as ds
    import pyarrow.fs as pafs
    import shapely

    cfg = load_config()["overture"]
    dest = get_paths().raw / "overture" / f"{city}_{cfg['release']}.parquet"
    if dest.exists():
        return dest
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    kwargs: dict[str, Any] = {"anonymous": True, "region": cfg["region"]}
    if proxy:
        p = urlparse(proxy)
        kwargs["proxy_options"] = {"scheme": p.scheme or "http", "host": p.hostname, "port": p.port}
    s3 = pafs.S3FileSystem(**kwargs)
    prefix = f"{cfg['bucket']}/release/{cfg['release']}/theme=buildings/type=building/"
    dataset = ds.dataset(prefix, filesystem=s3, format="parquet")
    x0, y0, x1, y1 = bbox
    flt = (
        (pac.field("bbox", "xmin") < x1)
        & (pac.field("bbox", "xmax") > x0)
        & (pac.field("bbox", "ymin") < y1)
        & (pac.field("bbox", "ymax") > y0)
    )
    table = dataset.to_table(filter=flt, columns=["id", "geometry", "height", "num_floors", "class"])
    df = table.to_pandas()
    gdf = gpd.GeoDataFrame(
        df.drop(columns="geometry"), geometry=shapely.from_wkb(df["geometry"].to_numpy()), crs="EPSG:4326"
    )
    dest.parent.mkdir(parents=True, exist_ok=True)
    gdf.to_parquet(dest)
    _record(dest, f"s3://{prefix}", {"bbox": list(bbox), "release": cfg["release"], "rows": len(gdf)})
    return dest

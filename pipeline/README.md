# Réplica pipeline

Research prototype, not for operational use. See the [repository README](../README.md) for the
story, results and limitations, and [`docs/DATA_SOURCES.md`](../docs/DATA_SOURCES.md) for every
source, license and checksum.

```bash
uv sync --locked
```

```bash
uv run replica all --city pereira
```

Steps (`uv run replica <step> --city <city>`):

| Step | Output |
|---|---|
| `fetch` | `data/raw/**` + `data/raw/MANIFEST.json` (url, size, sha256) |
| `cells` | `data/interim/<city>_cells.parquet`: H3 res-9 cells with labels, shaking, exposure, Microsoft baseline, SDI |
| `sar` | `data/interim/<city>_sar.parquet` and the placebo-date control `<city>_sar_placebo.parquet` |
| `optical` | `data/interim/<city>_optical.parquet` |
| `evaluate` | out-of-fold scores and `data/interim/<city>_metrics.json` |
| `export` | `web/public/data/<city>/cells.geojson`, `metrics.json` |
| `report` | regenerates the results table in the root README |

Configuration lives in [`config/project.yaml`](config/project.yaml). To add a city, add an entry
under `cities` with its Copernicus products, Zenodo AOI codes and (if any) Microsoft STAC item.

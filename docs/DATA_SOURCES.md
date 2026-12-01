# Data sources: verification record (Milestone 0)

> Réplica is a **research prototype, not for operational use**.

Verified on **2026-12-01** against primary records (APIs, downloaded files, official
terms pages). Anything not verified this way is marked **UNVERIFIED**. Raw data is cached
outside git (see `pipeline/README.md` once it exists); checksums below pin the exact files used.

## 1. USGS event and ShakeMap — VERIFIED

- Event `us6000tjl2`: M7.4 (Mww), "4 km SSW of San José del Palmar, Colombia",
  epicentre −76.2558, 4.8601, depth 116.13 km (USGS catalog, FDSN query by event id).
  Note: secondary sources quote 107–110 km (earlier solutions) and SGC quotes 96 km; we use
  the current USGS value and record its version.
- PAGER alert: **red**. Max MMI in catalog: 8.203.
- ShakeMap **version 11** (status UPDATE). Downloads used:
  - `https://earthquake.usgs.gov/product/shakemap/us6000tjl2/us/1791703961532/download/grid.xml`
  - `.../download/uncertainty.xml` (per-grid-point ground-motion uncertainty)
  - `.../download/raster.zip`
- License: USGS-authored data, US public domain; acknowledgement requested.
  Credit: "U.S. Geological Survey, ShakeMap for event us6000tjl2 (version 11)."

## 2. Copernicus EMS Rapid Mapping EMSR916 — VERIFIED

Source: `https://mapping.emergency.copernicus.eu/backend/dashboard-api/public-activations/?code=EMSR916`
and the product bundle `https://rapidmapping.emergency.copernicus.eu/backend/EMSR916/EMSR916_products.zip`
(sha256 `74443689a50e62d6f744b534ceb7fb1f1421a7dbef3219eb78055f548346052e`).
Activated 2026-08-10 17:13 UTC by DG ECHO; activation closed. Charter activation 1048.

| AOI | Name | Product used | Post-event imagery | Damaged-building points (Destroyed / Damaged / Possibly) | AOI area km² |
|---|---|---|---|---|---|
| 01 | Northern Cali | GRA PRODUCT v2 | Pléiades | 7 (2 / 3 / 2) | 18.82 |
| 02 | Pereira | GRA PRODUCT v1 | Pléiades | 182 (76 / 85 / 21) | 9.76 |
| 03 | Cali Center | GRA PRODUCT v1 | Pléiades | 14 (8 / 3 / 3) | 3.74 |
| 04 | Quibdó Centre | GRA PRODUCT v1 | SkySat, Pléiades Neo | 74 (18 / 8 / 48) | 5.54 |
| 05 | Istmina | GRA PRODUCT v1 | Pléiades Neo | 10 (1 / 9 / 0) | 3.12 |
| 06 | Buenaventura | GRA MONIT01 v2 (supersedes PRODUCT v1, 256 pts) | Pléiades Neo | 335 (134 / 167 / 34) | 13.92 |

Important properties, from the files themselves:
- `builtUpP` lists **only buildings graded as affected**. Undamaged buildings are not listed.
  A "negative" therefore means *footprint inside the analysed AOI and not graded*, i.e.
  "no damage visible to a photo-interpreter". This is a noisy negative.
- AOIs 05 and 06 include a `notAnalysedA` layer; those areas must be excluded, not treated as negative.
- **No Manizales product exists**, although the activation text names Manizales.
- AOI 00 "Western Colombia" (Sentinel-1 based grading) was declared **not feasible
  "Because of remote sensing limitations"**. This is direct evidence that wide-area
  Sentinel-1 damage mapping was judged unreliable by Copernicus for this event.

Per-AOI product checksums (sha256):
```
866cda38438209e9d870d758891329343073dcde6dec8aa5a3657b548254f378  EMSR916_AOI01_GRA_PRODUCT_v2.zip
6d100987397893ecd1d5cad2f7dae7e32984223d5f31aff3bba5aff9def9cfaf  EMSR916_AOI02_GRA_PRODUCT_v1.zip
82df367df748ff2833f918967917d3f97d52d6c244469061cec60a47d458b11e  EMSR916_AOI03_GRA_PRODUCT_v1.zip
f43f00705ecbe3c17119f08db6154d33a3a31f899f46d738dcd47d40d9d67ec5  EMSR916_AOI04_GRA_PRODUCT_v1.zip
332e93d1b46d40b11e0b1f350f9b4cd3f52092c71b127e4575b1a2322f7df82b  EMSR916_AOI05_GRA_PRODUCT_v1.zip
7ebe37c3054eea765ec115989eefd39a12c1564d863256eb74a087fb4d12339d  EMSR916_AOI06_GRA_MONIT01_v2.zip
f4f97afbb649cd7b80fa6aee75621f9a4297808792a8ec9b8c7d316474d0b02e  EMSR916_AOI06_GRA_PRODUCT_v1.zip
```

Terms (https://mapping.emergency.copernicus.eu/terms-and-conditions/, last modified 07/06/2023):
users are granted free access to CEMS On-Demand Mapping data for "(a) reproduction;
(b) distribution; (c) communication to the public; (d) adaptation, modification and
combination with other data and information", without warranty.
Credit line (CEMS citation guidelines): **"Copernicus Emergency Management Service
(© 2026 European Union), EMSR916."**

## 3. Microsoft AI for Good Lab predicted damage — VERIFIED

- Planetary Computer STAC collection `predicted-damage-colombia-2026`
  ("Predicted Building Damage: Colombia Earthquake 2026"). License field: **CC-BY-4.0**.
  Providers: Microsoft AI for Good Lab (producer, licensor); Microsoft (host, processor).
- Items: `cali-2026-08-10` (bbox −76.615, 3.413, −76.459, 3.548) and
  `pereira-2026-08-12` (bbox −75.786, 4.776, −75.692, 4.843). **Only Cali and Pereira.**
- Assets: `overture-buildings` and `google-buildings` (GeoPackage), `visual` (COG prediction
  raster), `valid-area-mask` (GeoJSON).
- Model is run on **post-event imagery only** (collection description).
- Example notebook: `microsoft/PlanetaryComputerExamples`, `datasets/ai4good/colombia-earthquake.ipynb`
  (the path `datasets/ai4good/colombia-earthquake/` does not exist).
- Credit: "Predicted building damage, Colombia earthquake 2026, Microsoft AI for Good Lab,
  via Microsoft Planetary Computer (CC BY 4.0)."

## 4. Sentinel-1 GRD / Sentinel-2 L2A (Planetary Computer) — VERIFIED (availability)

STAC search 2026-06-10 to 2026-09-10 at each city centre:
- Sentinel-1: 16 scenes before and 8 after the event at every city; first post-event
  acquisition **2026-08-13**; ascending relative orbit 48 and descending relative orbit 142
  (Sentinel-1C and 1D).
- Sentinel-2 (scene-level `eo:cloud_cover`, to be re-checked per pixel with SCL):
  - Pereira and Cali: a post-event scene on 2026-08-10 (overpass after 12:34 UTC) with 3–4% cloud.
  - **Quibdó and Istmina: no scene below 20% cloud before or after the event.**
  - Buenaventura: no post-event scene below 20% through 2026-09-30.
- License: Copernicus Sentinel data, free and open. Credit: "Contains modified Copernicus
  Sentinel data 2026, processed via Microsoft Planetary Computer."
- **Used in the pipeline: `sentinel-1-rtc`** (radiometrically terrain-corrected, geocoded,
  EPSG:32618), collection license **CC-BY-4.0**, not `sentinel-1-grd` (not geocoded on the
  Planetary Computer). Verified on 2026-12-01: both relative orbits (48 ascending, 142 descending)
  cover all five cities, with post-event acquisitions from 2026-08-13 (orbit 48) and 2026-08-14
  (orbit 142). Some items tag the VH asset with roles `["data", "overview"]`; the pipeline
  normalises this so both polarisations load. The exact scene ids used are written to
  `data/interim/<city>_sar_provenance.json` and to the exported `metrics.json`.

## 5. Building footprints — VERIFIED (license)

Overture Maps Buildings theme, release **2026-10-21.0** (pinned). Only the two most recent
releases are still hosted (2026-10-21.0 and 2026-11-18.0); the pre-event release that Copernicus
used (22/07/2026) is no longer available, so a few buildings demolished after the earthquake may
be missing. Cross-check: 18,695 Overture buildings in the Pereira analysed area vs. 17,194 in the
Zenodo dataset (built from an earlier release). License for theme: **ODbL** (Overture attribution page;
includes OpenStreetMap, Microsoft Global ML Building Footprints (ODbL) and Google Open
Buildings (CC BY 4.0)). Chosen because both Copernicus (AOI 04, 05) and Microsoft AI for Good
use Overture footprints. Per-cell aggregates we publish that derive from it are treated as
an ODbL derivative database (attribution + share-alike).

## 6. DANE — PARTIALLY VERIFIED

- **Municipality boundaries:** HDX "Colombia - Subnational Administrative Boundaries"
  (`cod-ab-col`), source DANE (MGN 2024), license **CC BY-IGO**, last modified 2025-05-27. VERIFIED.
- **Census-block (manzana) indicators, CNPV 2018:** the product exists ("MGN 2018 integrado
  con CNPV 2018", level `MGN_ANM_MANZANA`; instructivo PDF downloaded from
  geoportal.dane.gov.co). **Automated download is not possible from this environment:**
  `portalgis.dane.gov.co` resets the TLS connection, and geoportal.dane.gov.co's web firewall
  returns "Web Page Blocked" to a headless browser. We do not try to circumvent this.
  **Decision (2026-12-01): use the census-block attributes published in the Zenodo package of
  Mestre Carrillo et al. (section 7)**, recomputing the Service Deprivation Index from the raw
  CNPV 2018 counts. Limitation: coverage is restricted to the Copernicus AOIs. A manual download
  of the DANE package can replace this later without changing the cell table schema.
- License for DANE block data: **UNVERIFIED**.

## 7. Prior work (cite; not used as labels)

- Mestre Carrillo, G. et al. "Territorial deprivation and remotely mapped building damage
  after the 2026 Colombia earthquake: A multi-city analysis." EGUsphere preprint
  egusphere-2026-5015. Reproducibility package: Zenodo doi:10.5281/zenodo.22015938
  (published 2026-08-19; code MIT, docs CC BY 4.0, Overture-derived data ODbL, DANE/CEMS terms apply).
  It joins EMSR916 points to Overture footprints, ShakeMap and DANE CNPV 2018 block data for all six AOIs.
  Its research question (does *damage* track deprivation?) differs from ours (does *model
  performance* track deprivation?).
- JorgeGalindo/terremotocolombia: ShakeMap × municipal housing-deficit exposure microsite.

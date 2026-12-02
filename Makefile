# Réplica — research prototype, not for operational use.
# `make pereira` reproduces Milestone 1 from public sources (downloads ~150 MB, a few minutes).

CITY ?= pereira
UV := cd pipeline && uv run

.PHONY: help setup fetch run pereira all-cities multicity web-data web-check m4 reproduce test lint format typecheck check clean-interim

help:
	@echo "setup      install the pipeline environment (uv)"
	@echo "fetch      download raw public data for CITY=$(CITY) into data/raw (git-ignored)"
	@echo "run        full pipeline for CITY=$(CITY): fetch, cells, sar, optical, evaluate, export, report"
	@echo "pereira    run for Pereira (Milestone 1)"
	@echo "all-cities per-city tables for every labelled city (M2 inputs)"
	@echo "multicity  leave-one-city-out evaluation, label filtering, exports (M2)"
	@echo "web-data   map layers, imagery and index.json for the website (M3)"
	@echo "web-check  website lint, typecheck, tests and build"
	@echo "m4         calibration, conformal sets, fairness audit, prioritization (M4)"
	@echo "reproduce  everything from scratch: M1, M2, M4 and website data (~30 min)"
	@echo "check      lint + typecheck + tests"

setup:
	cd pipeline && uv sync --locked

fetch:
	$(UV) replica fetch --city $(CITY)

run:
	$(UV) replica all --city $(CITY)

pereira:
	$(MAKE) run CITY=pereira

CITIES := pereira cali quibdo istmina buenaventura
all-cities:
	for c in $(CITIES); do for s in fetch cells sar optical; do (cd pipeline && uv run replica $$s --city $$c) || exit 1; done; done

multicity: all-cities
	$(UV) replica multicity

web-data:
	$(UV) replica web

m4:
	$(UV) replica m4

# Full rebuild in dependency order. Raw downloads are cached in data/raw and checksummed.
reproduce: clean-interim pereira multicity m4 web-data

web-check:
	cd web && npm ci && npm run lint && npm run typecheck && npm test && npm run build

test:
	$(UV) pytest -q

lint:
	$(UV) ruff check .
	$(UV) ruff format --check .

format:
	$(UV) ruff format .
	$(UV) ruff check --fix .

typecheck:
	$(UV) mypy src

check: lint typecheck test

clean-interim:
	rm -rf data/interim

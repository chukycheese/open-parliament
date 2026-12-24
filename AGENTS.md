# AGENTS.md

## Overview
OpenParliament (`open-parliament/`) collects and summarizes Korean National Assembly bills using a Python 3.13 pipeline (SQLite `bills.db`, DuckDB `bills_dlt.duckdb`) and renders a static Next.js 16 site (`web/`) deployed to Cloudflare Workers (`https://bills.chukycheese.dev`, custom domain; `https://open-parliament.inkstone.workers.dev` also serves during transition).

## Key Commands
- Full or staged pipeline: `./pipeline.sh [collect|run|export|build|deploy|all]`
  - Defaults `PYTHON` to `../.venv/bin/python` (in the parent `analytics-env/` directory).
- Pipeline CLI & JSON export:
  - `uv run python main.py`
  - `uv run python export_json.py`
- Web (`web/`):
  - `cd web && npm run dev`
  - `cd web && npm run build`
  - `cd web && npm run preview`
  - `cd web && npm run deploy`

## Caveats & Safety
- **Nested git repo**: `open-parliament/` lives inside `~/dev/analytics-env/` with its own `.git`. Do not move this folder without updating `PYTHON="${PYTHON:-../.venv/bin/python}"` in `pipeline.sh`.
- **Active DB writes**: Before running DB mutations, pipeline stages, or editing `backfill.py`, check whether `backfill.py` is currently running against `bills.db`.
- **Secrets & logs**: Never commit `.env`, `logs/`, or API keys.

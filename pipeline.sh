#!/usr/bin/env bash
# OpenParliament 수집·요약·배포 파이프라인 (CKCZ-77/58)
# 사용: ./pipeline.sh [collect|run|export|donations|build|deploy|all]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

# .env 로드
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

PYTHON="${PYTHON:-../.venv/bin/python}"
WORKERS="${WORKERS:-8}"
LOG_DIR="$ROOT/logs"
mkdir -p "$LOG_DIR"
STAMP="$(date +%Y%m%d-%H%M)"
LOG_FILE="$LOG_DIR/pipeline-${STAMP}.out"

exec > >(tee -a "$LOG_FILE") 2>&1

echo "===== pipeline start $(date) ====="

cmd_collect() {
  echo "[collect] dlt -> DuckDB 증분 수집"
  "$PYTHON" dlt_collect.py
  echo "[sync] DuckDB -> SQLite bill_backlog 동기화"
  "$PYTHON" sync_duckdb_to_sqlite.py
}

cmd_run() {
  echo "[run] pending 법안 요약 (workers=$WORKERS)"
  "$PYTHON" backfill.py run --workers "$WORKERS"
  echo "[retry] 실패 건 재시도"
  "$PYTHON" backfill.py retry-failed
  echo "[migrate] SQLite analyzed_bills -> DuckDB 동기화"
  "$PYTHON" migrate_to_duckdb.py
}

cmd_export() {
  echo "[export] bills.db -> web/data/bills.json"
  "$PYTHON" export_json.py
}

cmd_donations() {
  echo "[donations] 선관위 정치후원금센터 국회의원 후원회 -> web/data/member-donations.json"
  "$PYTHON" fetch_donations.py
}

cmd_build() {
  echo "[build] Next.js 정적 빌드"
  (cd web && npm run build)
}

cmd_deploy() {
  echo "[deploy] Cloudflare Workers"
  (cd web && npm run deploy)
}

case "${1:-all}" in
  collect) cmd_collect ;;
  run)     cmd_run ;;
  export)  cmd_export ;;
  donations) cmd_donations ;;
  build)   cmd_build ;;
  deploy)  cmd_deploy ;;
  all)
    cmd_collect
    cmd_run
    cmd_export
    cmd_build
    cmd_deploy
    ;;
  *)
    echo "usage: $0 {collect|run|export|donations|build|deploy|all}" >&2
    exit 2
    ;;
esac

echo "===== pipeline done $(date) ====="
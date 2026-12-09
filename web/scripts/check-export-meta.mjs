#!/usr/bin/env node
/**
 * 빌드 전 데이터 스냅샷 출처 확인 (이슈 #109)
 *
 * web/data/export-meta.json 이 저장소 스냅샷(is_repo_snapshot: true)이거나
 * 없을 때 경고를 출력해 `npm run export:data` 실행을 안내한다.
 * CI 환경(web/data/bills.json 스냅샷 빌드)이 깨지지 않도록 항상 0으로 종료한다.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const META_FILE = path.join(WEB_DIR, "data", "export-meta.json");

export function inspectExportMeta(meta) {
  if (!meta || typeof meta !== "object") {
    return {
      isSnapshot: true,
      level: "warn",
      message:
        "[data] ⚠️ web/data/export-meta.json 이 없거나 읽을 수 없습니다. 저장소 스냅샷으로 빌드합니다. DB에서 최신 데이터를 반영하려면 `npm run export:data` 를 실행하세요.",
    };
  }
  if (meta.is_repo_snapshot !== false) {
    const baseDate = meta.latest_created_at || meta.latest_propose_date || "알 수 없음";
    return {
      isSnapshot: true,
      level: "warn",
      message:
        `[data] ⚠️ 저장소 스냅샷(is_repo_snapshot=true, 기준일 ${baseDate})으로 빌드합니다. ` +
        "최신 DB 데이터를 반영하려면 `npm run export:data` 실행 후 다시 빌드하세요.",
    };
  }
  return {
    isSnapshot: false,
    level: "info",
    message:
      `[data] export-meta.json 확인: exported_at=${meta.exported_at || "-"}, ` +
      `latest_propose_date=${meta.latest_propose_date || "-"}, ` +
      `pending=${meta.pending_count ?? "-"}, blocked=${meta.blocked_count ?? "-"}`,
  };
}

export function checkExportMetaFile(metaPath = META_FILE) {
  let meta = null;
  try {
    meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  } catch {
    meta = null;
  }
  return inspectExportMeta(meta);
}

function main() {
  const result = checkExportMetaFile(META_FILE);
  if (result.level === "warn") {
    console.warn(result.message);
  } else {
    console.log(result.message);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

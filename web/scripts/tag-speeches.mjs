#!/usr/bin/env node
/**
 * 발언 JSONL → 의원별 주제 집계 JSON (내보내기 단계 전용).
 *
 * `export_speeches.py`가 DB에서 발언 본문을 임시 JSONL로 뽑아 이 스크립트에 넘긴다.
 * 분류기는 web/lib/topicTags.mjs 하나만 쓰므로 법안·세미나와 같은 기준이 된다.
 * 여기서 나온 집계에는 본문이 없다(원문 미배포 원칙).
 *
 * 사용: node scripts/tag-speeches.mjs <in.jsonl> <out.json>
 */
import fs from "node:fs";
import readline from "node:readline";
import { aggregateSpeechTopics } from "../lib/speechTopics.mjs";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: node scripts/tag-speeches.mjs <in.jsonl> <out.json>");
  process.exit(2);
}

const rows = [];
const reader = readline.createInterface({
  input: fs.createReadStream(input, "utf8"),
  crlfDelay: Infinity,
});
for await (const line of reader) {
  if (!line.trim()) continue;
  try {
    rows.push(JSON.parse(line));
  } catch {
    // 본문에 줄바꿈이 섞여 한 줄이 깨진 경우 — 건너뛰고 계속한다.
  }
}

const result = aggregateSpeechTopics(rows);
fs.writeFileSync(output, `${JSON.stringify(result)}\n`, "utf8");
console.log(
  `[tag-speeches] 발언 ${result.coverage.total}건 (진행·단문 ${result.coverage.short}건) · ` +
    `태깅 ${result.coverage.tagged}건 · 미분류 ${result.coverage.other}건 · 의원 ${result.coverage.speakers}명`,
);

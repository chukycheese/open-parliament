#!/usr/bin/env node
/**
 * 발언 본문 JSONL → 발언별 주제 JSONL (수집 단계 전용).
 *
 * `speech_topics.py`가 DB의 발언 본문을 임시 JSONL로 뽑아 이 스크립트에 넘기고,
 * 결과(발언 id별 주제 목록)를 `speech_topics` 테이블에 저장한다. 본문을 DB에서
 * 지운 뒤에도 의원 주제 축(/members/[id])을 그대로 만들기 위한 단계다.
 *
 * 분류기는 웹과 같은 `web/lib/topicTags.mjs` 하나만 쓴다(법안·세미나와 같은 기준).
 *
 * 사용: node scripts/classify-speeches.mjs <in.jsonl> <out.jsonl>
 *   입력 줄: {"id": "52701-3", "chars": 120, "body": "..."}
 *   출력 줄: {"id": "52701-3", "topics": ["labor", "health"]}
 */
import fs from "node:fs";
import readline from "node:readline";
import { classifyTopics } from "../lib/topicTags.mjs";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: node scripts/classify-speeches.mjs <in.jsonl> <out.jsonl>");
  process.exit(2);
}

const out = fs.createWriteStream(output, "utf8");
const reader = readline.createInterface({
  input: fs.createReadStream(input, "utf8"),
  crlfDelay: Infinity,
});

let n = 0;
for await (const line of reader) {
  if (!line.trim()) continue;
  let row;
  try {
    row = JSON.parse(line);
  } catch {
    continue; // 본문에 줄바꿈이 섞여 한 줄이 깨진 경우 — 건너뛰고 계속한다
  }
  if (!row?.id) continue;
  const topics = classifyTopics(String(row.body ?? ""));
  out.write(`${JSON.stringify({ id: row.id, topics })}\n`);
  n += 1;
}
out.end();
await new Promise((resolve) => out.on("close", resolve));
console.log(`[classify-speeches] 발언 ${n.toLocaleString()}건 주제 분류`);

#!/usr/bin/env node
/**
 * 세미나·대표발의 주제 집계 (빌드 직전 실행).
 *
 * 입력
 *  - data/seminars.json          export_json.py가 내보낸 의원 주최 세미나(주최 원문 + 매칭 의원 id)
 *  - data/bills.json             법안 목록
 *  - data/members.json           의원 목록 (이름·정당)
 *  - data/member-proposals.json  의원별 대표발의 bill_id (없으면 법안 제목의 발의자 문자열로 대체)
 *  - data/speech-stats.json      의원별 발언 주제 분포 (export_speeches.py 산출, 없으면 발언 축 생략)
 *
 * 출력
 *  - data/seminar-topics.json    주제 지형 + 의원별 주제 분포(법안·세미나·발언 3축) + 분류 커버리지
 *
 * 주제 분류는 web/lib/topicTags.mjs의 classifyTopics 하나만 쓴다. 세미나 제목과
 * 법안 제목에 같은 사전을 적용하되, 두 집계를 섞지 않는다(건수를 나란히 둘 뿐).
 */
import fs from "node:fs";
import path from "node:path";
import {
  OTHER_TOPIC,
  TOPIC_COLORS,
  TOPIC_ORDER,
  TOPICS,
  classifyTopics,
  taggingCoverage,
  topicLabel,
} from "../lib/topicTags.mjs";
import { selectTopicBills } from "../lib/memberBills.mjs";

const DATA_DIR = path.join(process.cwd(), "data");
const OUT_FILE = path.join(DATA_DIR, "seminar-topics.json");
const TOP_HOSTS_PER_TOPIC = 10;
const RECENT_PER_MEMBER = 8;
const TOP_BILLS_PER_TOPIC = 3;

function readJson(file, fallback = null) {
  const filePath = path.join(DATA_DIR, file);
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    console.warn(`[build-topics] ${file} 읽기 실패: ${error.message}`);
    return fallback;
  }
}

function emptyTopicCounts() {
  return Object.fromEntries(TOPIC_ORDER.map((id) => [id, 0]));
}

function addTopics(counts, topics) {
  for (const id of topics) {
    if (id in counts) counts[id] += 1;
  }
}

function main() {
  const raw = readJson("seminars.json");
  const bills = readJson("bills.json", []);
  const members = readJson("members.json", []);
  const proposals = readJson("member-proposals.json");
  const speechStats = readJson("speech-stats.json");

  const memberById = new Map();
  const idsByName = new Map();
  for (const member of members) {
    const id = member.mona_cd;
    if (!id) continue;
    memberById.set(id, { name: member.hg_nm, party: member.poly_nm ?? null });
    const name = (member.hg_nm || "").trim();
    if (!name) continue;
    if (!idsByName.has(name)) idsByName.set(name, []);
    idsByName.get(name).push(id);
  }

  const events = raw?.events ?? [];
  const decorated = events.map((event) => ({
    ...event,
    topics: classifyTopics(event.title),
  }));

  // 법안 제목 → 주제 및 메타 Lookup (한 번만 구축해 재사용)
  const billTopics = new Map();
  const billById = new Map();
  for (const bill of bills) {
    billTopics.set(bill.bill_id, classifyTopics(bill.bill_name));
    billById.set(bill.bill_id, bill);
  }

  const seminarByMember = new Map();
  const memberRecent = new Map();
  const excludedByMember = new Map();
  const seminarTopicCount = emptyTopicCounts();

  for (const event of decorated) {
    for (const id of event.topics) {
      if (id in seminarTopicCount) seminarTopicCount[id] += 1;
    }
    for (const id of event.member_ids ?? []) {
      if (!memberById.has(id)) continue;
      if (!seminarByMember.has(id)) {
        seminarByMember.set(id, { total: 0, by_topic: emptyTopicCounts() });
      }
      const bucket = seminarByMember.get(id);
      bucket.total += 1;
      addTopics(bucket.by_topic, event.topics);
      if (!memberRecent.has(id)) memberRecent.set(id, []);
      const recent = memberRecent.get(id);
      if (recent.length < RECENT_PER_MEMBER) {
        recent.push({
          id: event.id,
          date: event.date,
          time: event.time,
          title: event.title,
          place: event.place,
          link: event.link,
          topics: event.topics,
        });
      }
    }
    // 동명이인이라 특정할 수 없어 제외한 세미나 — 후보 의원 모두에게 건수만 알린다.
    for (const name of event.ambiguous_names ?? []) {
      for (const id of idsByName.get(name) ?? []) {
        excludedByMember.set(id, (excludedByMember.get(id) ?? 0) + 1);
      }
    }
  }

  // 의원별 대표발의: bill_proposers 내보내기가 있으면 그것을, 없으면 발의자 문자열 첫 이름으로.
  const proposalByMember = new Map();
  const recordProposalBill = (bucket, billId, topics) => {
    bucket.total += 1;
    addTopics(bucket.by_topic, topics);
    const bill = billById.get(billId);
    if (!bill) return;
    for (const topicId of topics) {
      if (!bucket.billsByTopic.has(topicId)) bucket.billsByTopic.set(topicId, []);
      bucket.billsByTopic.get(topicId).push(bill);
    }
  };

  if (proposals) {
    for (const [id, billIds] of Object.entries(proposals)) {
      if (!memberById.has(id)) continue;
      const bucket = { total: 0, by_topic: emptyTopicCounts(), billsByTopic: new Map() };
      for (const billId of billIds) {
        const topics = billTopics.get(billId);
        if (!topics) continue;
        recordProposalBill(bucket, billId, topics);
      }
      proposalByMember.set(id, bucket);
    }
  } else {
    // 저장소 폴백(파이프라인 산출물 없이 빌드) — 법안 제목의 발의자 첫 이름을 쓴다.
    const idsByUniqueName = new Map(
      [...idsByName.entries()].filter(([, ids]) => ids.length === 1),
    );
    for (const bill of bills) {
      const proposer = String(bill.proposer ?? "");
      // "최보윤의원 등 10인" / "최보윤 의원 등 12인" → "최보윤"
      const match = proposer.match(/^([가-힣]{2,4})\s*의원/) || proposer.match(/^([가-힣]{2,4})$/);
      const id = match ? idsByUniqueName.get(match[1])?.[0] : null;
      if (!id) continue;
      if (!proposalByMember.has(id)) {
        proposalByMember.set(id, { total: 0, by_topic: emptyTopicCounts(), billsByTopic: new Map() });
      }
      const bucket = proposalByMember.get(id);
      recordProposalBill(bucket, bill.bill_id, billTopics.get(bill.bill_id) ?? [OTHER_TOPIC.id]);
    }
  }

  for (const bucket of proposalByMember.values()) {
    const topBillsByTopic = {};
    for (const [topicId, list] of bucket.billsByTopic.entries()) {
      topBillsByTopic[topicId] = selectTopicBills(list, TOP_BILLS_PER_TOPIC).map((b) => b.bill_id);
    }
    bucket.top_bills_by_topic = topBillsByTopic;
    delete bucket.billsByTopic;
  }

  const memberStats = {};
  // 발언 축은 export_speeches.py가 의원별 주제 건수·글자 수로 이미 집계해 둔다(50자 미만 제외).
  const speechByMember = speechStats?.members ?? {};
  for (const id of memberById.keys()) {
    const seminars = seminarByMember.get(id) ?? { total: 0, by_topic: emptyTopicCounts() };
    const memberProposals = proposalByMember.get(id) ?? {
      total: 0,
      by_topic: emptyTopicCounts(),
      top_bills_by_topic: {},
    };
    memberStats[id] = {
      name: memberById.get(id).name,
      party: memberById.get(id).party,
      seminars: { ...seminars, recent: memberRecent.get(id) ?? [] },
      proposals: memberProposals,
      speeches: speechByMember[id]?.topics ?? null,
      excluded_seminars: excludedByMember.get(id) ?? 0,
    };
  }

  const billTopicCount = emptyTopicCounts();
  for (const topics of billTopics.values()) addTopics(billTopicCount, topics);

  const topics = [...TOPICS, OTHER_TOPIC].map((topic) => {
    const hosts = [];
    for (const [id, stat] of seminarByMember.entries()) {
      const seminars = stat.by_topic[topic.id] ?? 0;
      if (seminars <= 0) continue;
      hosts.push({
        id,
        name: memberById.get(id).name,
        party: memberById.get(id).party,
        seminars,
        proposals: proposalByMember.get(id)?.by_topic?.[topic.id] ?? 0,
      });
    }
    hosts.sort((a, b) => b.seminars - a.seminars || b.proposals - a.proposals);
    return {
      id: topic.id,
      label: topicLabel(topic.id),
      color: TOPIC_COLORS[topic.id],
      seminars: seminarTopicCount[topic.id] ?? 0,
      bills: billTopicCount[topic.id] ?? 0,
      hosts: hosts.slice(0, TOP_HOSTS_PER_TOPIC),
      host_count: hosts.length,
    };
  });

  const payload = {
    generated_at: new Date().toISOString(),
    available: decorated.length > 0,
    source: raw?.source ?? null,
    window: raw?.window ?? null,
    counts: {
      events: decorated.length,
      members_with_seminars: seminarByMember.size,
      members_with_proposals: proposalByMember.size,
      proposals: [...proposalByMember.values()].reduce((sum, item) => sum + item.total, 0),
      speeches_tagged: speechStats?.topic_coverage?.tagged ?? 0,
      members_with_speeches: Object.keys(speechByMember).length,
    },
    coverage: {
      seminars: taggingCoverage(decorated),
      bills: taggingCoverage(bills.map((bill) => ({ topics: billTopics.get(bill.bill_id) }))),
      speeches: speechStats?.topic_coverage ?? null,
    },
    speech_window: speechStats?.period ?? null,
    topics,
    members: memberStats,
  };

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, `${JSON.stringify(payload)}\n`, "utf8");
  console.log(
    `[build-topics] 세미나 ${payload.counts.events}건 · 의원 ${payload.counts.members_with_seminars}명 · ` +
      `세미나 태깅 ${payload.coverage.seminars.tagged}/${payload.coverage.seminars.total} · ` +
      `법안 태깅 ${payload.coverage.bills.tagged}/${payload.coverage.bills.total}`,
  );
}

main();

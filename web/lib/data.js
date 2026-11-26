import fs from "node:fs";
import path from "node:path";

const DATA_FILE = path.join(process.cwd(), "data", "bills.json");

export function getAllBills() {
  if (!fs.existsSync(DATA_FILE)) return [];
  const raw = fs.readFileSync(DATA_FILE, "utf8");
  const bills = JSON.parse(raw);
  return bills.sort((a, b) => (b.propose_date || "").localeCompare(a.propose_date || ""));
}

export function getBill(id) {
  return getAllBills().find((bill) => bill.bill_id === id) ?? null;
}

export function getMeta(bills) {
  const updated = bills.reduce(
    (latest, bill) => (bill.created_at > latest ? bill.created_at : latest),
    "",
  );
  return {
    count: bills.length,
    updated: updated ? updated.slice(0, 10) : null,
  };
}

function readJson(file) {
  const p = path.join(process.cwd(), "data", file);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

export function getAllMembers() {
  return readJson("members.json") ?? [];
}

export function getMember(id) {
  return readJson(path.join("members", `${id}.json`));
}

export function getAllVotes() {
  return readJson("votes.json") ?? [];
}

export function getVote(id) {
  // lazy-load roster: public/data/votes/ (빌드 입력 겸 정적 서빙)
  return readJson(path.join("..", "public", "data", "votes", `${id}.json`));
}

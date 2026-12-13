import { formatProposer } from "./format.js";
import { todayKst } from "./kstTime.mjs";

export const CSV_BOM = "\uFEFF";

export const BILL_CSV_COLUMNS = [
  "bill_id",
  "bill_name",
  "proposer",
  "propose_date",
  "proc_result",
  "one_line_summary",
  "tags",
];

export const VOTE_ROSTER_CSV_COLUMNS = [
  "bill_id",
  "bill_name",
  "mona_cd",
  "hg_nm",
  "poly_nm",
  "result_vote",
  "differs_from_majority",
];

/**
 * Escape a single CSV cell per RFC 4180 while neutralizing spreadsheet formula injection.
 */
export function escapeCsvCell(value) {
  let str = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serialize a list of bill records into a UTF-8 BOM-prefixed RFC 4180 CSV string.
 */
export function billsToCsv(bills) {
  const rows = [
    BILL_CSV_COLUMNS.join(","),
    ...bills.map((bill) =>
      [
        bill.bill_id ?? "",
        bill.bill_name ?? "",
        formatProposer(bill.proposer) ?? "",
        bill.propose_date ?? "",
        bill.proc_result || "계류",
        bill.one_line_summary ?? "",
        Array.isArray(bill.tags) ? bill.tags.join("; ") : (bill.tags ?? ""),
      ]
        .map(escapeCsvCell)
        .join(","),
    ),
  ];
  return `${CSV_BOM}${rows.join("\r\n")}`;
}

/**
 * 파일명에 쓰는 날짜는 화면과 같은 KST 기준이다 (기기 시간대가 달라도 같은 날짜).
 */
export function buildCsvFilename(date = new Date()) {
  return `open-parliament-bills-${todayKst(date) ?? ""}.csv`;
}

/**
 * Serialize a plenary vote member roster into a UTF-8 BOM-prefixed RFC 4180 CSV string.
 */
export function voteRosterToCsv(
  roster = [],
  { billId = "", billName = "", majorityByParty = null } = {},
) {
  const rows = [
    VOTE_ROSTER_CSV_COLUMNS.join(","),
    ...(roster ?? []).map((member) => {
      const party = member?.poly_nm ?? "";
      const vote = member?.result_vote ?? "";
      const majority = majorityByParty?.[party] ?? null;
      const differs =
        majority != null && vote && vote !== "불참"
          ? vote !== majority
            ? "다수와 다름"
            : "일치"
          : "";
      return [
        billId,
        billName,
        member?.mona_cd ?? "",
        member?.hg_nm ?? "",
        party,
        vote,
        differs,
      ]
        .map(escapeCsvCell)
        .join(",");
    }),
  ];
  return `${CSV_BOM}${rows.join("\r\n")}`;
}

/**
 * 표결 명단 CSV 파일명도 화면과 같은 KST 날짜를 쓴다.
 */
export function buildVoteCsvFilename(billId = "", date = new Date()) {
  const yyyy = todayKst(date) ?? "";
  const safeId = String(billId || "")
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, "_");
  return safeId
    ? `open-parliament-vote-${safeId}-${yyyy}.csv`
    : `open-parliament-vote-${yyyy}.csv`;
}

/**
 * Trigger a client-side file download for the generated CSV content.
 */
export function downloadCsv(csvContent, filename) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

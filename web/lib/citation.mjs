import { billHref } from "./billPartition.mjs";
import { describeProcStatus } from "./billStatus.mjs";
import { formatDate, formatProposer } from "./format.js";
import { cleanDistrictText } from "./memberDisplay.mjs";
import { SITE_URL } from "./seo.mjs";

function cleanText(value) {
  if (value == null) return "";
  return String(value).replace(/\s+/g, " ").trim();
}

export function canonicalUrl(path = "/") {
  const clean = String(path || "/").startsWith("/")
    ? String(path || "/")
    : `/${path}`;
  return `${SITE_URL}${clean}`;
}

/**
 * 법안 사실 기반 인용 문구 생성 (의견·평가 없이 날짜·제목·상태·출처 URL만 포함).
 */
export function formatBillCitation(bill, { staticDetail = false } = {}) {
  const title = cleanText(bill?.bill_name) || "법안";
  const billNo = cleanText(bill?.bill_no);
  const status = describeProcStatus(bill?.proc_result);
  const statusLabel = status.isPending ? "계류" : status.label;
  const statusWithDate =
    bill?.proc_result && bill?.proc_dt
      ? `${statusLabel} (${formatDate(bill.proc_dt)})`
      : statusLabel;

  const metaParts = [
    bill?.propose_date ? `${formatDate(bill.propose_date)} 발의` : null,
    formatProposer(cleanText(bill?.proposer)) || null,
    cleanText(bill?.committee) ? `소관 ${cleanText(bill.committee)}` : null,
    `상태 ${statusWithDate}`,
  ].filter(Boolean);

  const path = bill?.bill_id
    ? billHref({
        bill_id: bill.bill_id,
        s: staticDetail || bill.s === 1 || bill.s === true ? 1 : 0,
      })
    : "/bills/";

  return [
    `[법안] ${title}${billNo ? ` (의안번호 ${billNo})` : ""}`,
    metaParts.join(" · "),
    `출처: ${canonicalUrl(path)}`,
  ].join("\n");
}

/**
 * 본회의 표결 사실 기반 인용 문구 생성.
 */
export function formatVoteCitation(vote) {
  const title = cleanText(vote?.bill_name) || "본회의 표결";
  const billNo = cleanText(vote?.bill_no);
  const tally = `찬성 ${vote?.yes_cnt ?? 0} · 반대 ${vote?.no_cnt ?? 0} · 기권 ${vote?.abstain_cnt ?? 0} · 불참 ${vote?.absent_cnt ?? 0}`;
  const metaParts = [
    vote?.proc_dt ? `${formatDate(vote.proc_dt)} 의결` : null,
    cleanText(vote?.proc_result) || null,
    typeof vote?.total_cnt === "number" ? `재적 ${vote.total_cnt}명` : null,
    tally,
  ].filter(Boolean);

  const path = vote?.bill_id
    ? `/votes/${encodeURIComponent(vote.bill_id)}/`
    : "/votes/";

  return [
    `[본회의 표결] ${title}${billNo ? ` (의안번호 ${billNo})` : ""}`,
    metaParts.join(" · "),
    `출처: ${canonicalUrl(path)}`,
  ].join("\n");
}

/**
 * 국회의원 사실 기반 인용 문구 생성.
 */
export function formatMemberCitation(
  member,
  { participation = null, passedCount = null } = {},
) {
  const name = cleanText(member?.hg_nm) || "국회의원";
  const party = cleanText(member?.poly_nm);
  const district = cleanDistrictText(member?.orig_nm) || "선거구 정보 없음";
  const units = cleanText(member?.units);

  const proposeCounts = member?.propose_counts;
  const proposeText = proposeCounts
    ? `대표발의 ${proposeCounts["대표발의"] ?? 0}건${
        typeof passedCount === "number" && passedCount > 0
          ? ` (가결 ${passedCount}건)`
          : ""
      }`
    : null;

  let voteText = null;
  if (participation && participation.total > 0) {
    voteText = `본회의 표결 참여 ${participation.cast}/${participation.total}건${
      participation.rate != null ? ` (${participation.rate}%)` : ""
    }`;
  } else if (member?.vote_counts) {
    const vc = member.vote_counts;
    voteText = `표결 찬성 ${vc["찬성"] ?? 0} · 반대 ${vc["반대"] ?? 0} · 기권 ${vc["기권"] ?? 0} · 불참 ${vc["불참"] ?? 0}`;
  }

  const metaParts = [units, district, proposeText, voteText].filter(Boolean);
  const path = member?.mona_cd
    ? `/members/${encodeURIComponent(member.mona_cd)}/`
    : "/members/";

  return [
    `[국회의원] ${name}${party ? ` (${party})` : ""}`,
    metaParts.join(" · "),
    `출처: ${canonicalUrl(path)}`,
  ].join("\n");
}

/**
 * 국민동의청원 사실 기반 인용 문구 생성.
 */
export function formatPetitionCitation(petition) {
  const title = cleanText(petition?.title) || "국민동의청원";
  const billNo = cleanText(petition?.bill_no);
  const period =
    petition?.agree_begin_date || petition?.agree_end_date
      ? `동의 기간 ${formatDate(petition.agree_begin_date)} ~ ${formatDate(petition.agree_end_date)}`
      : null;
  const agreeCount =
    typeof petition?.agree_count === "number"
      ? `동의 ${petition.agree_count.toLocaleString("ko-KR")}명`
      : null;
  const resultLabel = cleanText(
    petition?.resultDisplay?.label || petition?.result_label,
  );
  const resultDate = petition?.resultDisplay?.date || petition?.result_date;
  const resultText = resultLabel
    ? `처리 ${resultLabel}${resultDate ? ` (${formatDate(resultDate)})` : ""}`
    : null;

  const metaParts = [
    period,
    cleanText(petition?.stage) || null,
    cleanText(petition?.committee) ? `소관 ${cleanText(petition.committee)}` : null,
    agreeCount,
    resultText,
  ].filter(Boolean);

  const path = petition?.petit_id
    ? `/petitions/${encodeURIComponent(petition.petit_id)}/`
    : "/petitions/";

  return [
    `[국민동의청원] ${title}${billNo ? ` (청원번호 ${billNo})` : ""}`,
    metaParts.join(" · "),
    `출처: ${canonicalUrl(path)}`,
  ].join("\n");
}

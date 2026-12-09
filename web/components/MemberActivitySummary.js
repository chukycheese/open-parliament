import { parseDistrict } from "@/lib/districts.mjs";
import { cleanCommitteeText } from "@/lib/memberDisplay.mjs";

const EMPTY = "—";

function Tile({ href, label, value, hint, external = false }) {
  const body = (
    <>
      <span className="activity-label">{label}</span>
      <strong className="activity-value">{value}</strong>
      {hint ? <span className="activity-hint">{hint}</span> : null}
    </>
  );
  if (!href) {
    return <div className="activity-tile">{body}</div>;
  }
  return (
    <a
      className="activity-tile activity-tile-link"
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : null)}
    >
      {body}
    </a>
  );
}

/**
 * 의원 상세 상단의 활동 요약 (이슈 #103).
 *
 * 이미 화면 아래에 있는 상세 섹션의 숫자만 한 곳에 모아 보여 주고, 각 타일이 그 섹션으로
 * 이동한다. 없는 자료는 타일을 만들지 않는다(추정·대체값으로 채우지 않는다).
 */
export default function MemberActivitySummary({
  member,
  participation = null,
  thinSample = false,
  trialCount = 0,
  passedCount = 0,
}) {
  const district = parseDistrict(member?.orig_nm);
  const committeeText = cleanCommitteeText(member?.cmits);
  const proposeCounts = member?.propose_counts ?? null;
  const plenary = member?.attendance?.plenary ?? null;
  const committee = member?.attendance?.committee ?? null;
  const hasVotes = Boolean(participation && participation.total);

  return (
    <section className="activity-summary" aria-label="활동 요약">
      <Tile
        label={district?.proportional ? "선출 방식" : "지역구"}
        value={district ? district.display : "정보 없음"}
      />

      <Tile
        label="소속 위원회"
        value={committeeText ?? "정보 없음"}
        href={committeeText ? "#committee" : undefined}
      />

      {proposeCounts ? (
        <Tile
          label="대표발의"
          value={`${proposeCounts["대표발의"] ?? 0}건`}
          hint={`공동발의 ${proposeCounts["공동발의"] ?? 0}건${
            passedCount > 0 ? ` · 가결 ${passedCount}건` : ""
          }`}
          href="#bills"
        />
      ) : null}

      {hasVotes ? (
        <Tile
          label="본회의 표결 참여"
          value={thinSample ? EMPTY : `${participation.rate}%`}
          hint={
            thinSample
              ? `대상 ${participation.total}건`
              : `${participation.cast}/${participation.total}건 · 불참 ${participation.absent}건`
          }
          href="#votes"
        />
      ) : null}

      {plenary?.rate != null ? (
        <Tile
          label="본회의 출석률"
          value={`${plenary.rate}%`}
          hint={`회의 ${plenary.meetings ?? 0}일 중 출석 ${plenary.attended ?? 0}일`}
          href="#attendance"
        />
      ) : null}

      {committee?.rate != null ? (
        <Tile
          label="상임위 출석률"
          value={`${committee.rate}%`}
          hint={`회의 ${committee.meetings ?? 0}일 중 출석 ${committee.attended ?? 0}일`}
          href="#attendance"
        />
      ) : null}

      {trialCount > 0 ? (
        <Tile
          label="수사·재판"
          value={`${trialCount}건`}
          hint="재판 탭에서 사건 경과 보기"
          href={`/trials/#m-${encodeURIComponent(member.hg_nm)}`}
        />
      ) : null}
    </section>
  );
}

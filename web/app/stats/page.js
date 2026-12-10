import LegislativeProcessDiagram from "@/components/LegislativeProcessDiagram";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import StatsCommitteeTable from "@/components/StatsCommitteeTable";
import StatsMonthlyChart from "@/components/StatsMonthlyChart";
import StatsPartyLine from "@/components/StatsPartyLine";
import StatsProposers from "@/components/StatsProposers";
import StatsAttendance from "@/components/StatsAttendance";
import StatsVoteParticipation from "@/components/StatsVoteParticipation";
import { PROC_STATUS_GROUPS } from "@/lib/billStatus.mjs";
import { getSeminarTopics, getStats } from "@/lib/data";
import { pageSeo } from "@/lib/pageSeo.mjs";


const number = (value) => Number(value ?? 0).toLocaleString("ko-KR");
const percent = (part, whole) =>
  whole ? `${Math.round((part / whole) * 1000) / 10}%` : "0%";

const seo = pageSeo({
  path: "/stats/",
  title: "의정 통계",
  description:
    "22대 국회 법안의 처리 상태(가결·대안반영·폐기·부결·철회·계류)와 상임위별 처리율, 발의 주체(의원·정부·위원장 대안)별 분포, 월별 발의·처리 추이, 본회의 표결 참여율과 당론 이탈표, 본회의·상임위 출석률, 입법 절차 흐름을 한 화면에 모았습니다.",
});

export const metadata = seo.metadata;

export default function StatsPage() {
  const stats = getStats();
  const seminarStats = getSeminarTopics();

  if (!stats) {
    return (
      <>
        <SiteHeader />
        <JsonLd data={seo.jsonLd} />
        <main className="shell page">
          <p className="eyebrow">국회 장부</p>
          <h1 className="page-title">의정 통계</h1>
          <div className="empty">
            <p>
              통계 데이터가 아직 만들어지지 않았습니다. 빌드 직전에{" "}
              <code>scripts/build-stats.mjs</code>가 집계를 만들며, 데이터가 없으면
              이 페이지가 비어 있습니다.
            </p>
            <a className="empty-reset" href="/bills/">
              법안 목록으로
            </a>
          </div>
        </main>
        <SiteFooter />
      </>
    );
  }

  const {
    committees,
    monthly,
    party_line: partyLine,
    vote_participation: voteParticipation,
    attendance,
    proposers,
    bills,
    low_coverage: lowCoverage,
  } = stats;
  const { totals } = committees;
  const committeeCount = committees.rows.filter((row) => !row.unassigned).length;

  const statusCards = PROC_STATUS_GROUPS.map((group) => ({
    key: group.key,
    label: group.label,
    tone: group.tone,
    value: totals[group.key] ?? 0,
    note: lowCoverage
      ? group.key === "pending"
        ? "처리결과 미수집 포함"
        : "처리결과 수집 중"
      : percent(totals[group.key] ?? 0, totals.total),
  }));

  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />

      <main className="shell page">
        <p className="eyebrow">국회 장부</p>
        <h1 className="page-title">의정 통계</h1>
        <p className="page-lead">
          22대 국회에 발의된 법안이 어느 상임위에 몰려 있고, 어떤 처리 상태로
          끝났는지, 본회의 표결에 얼마나 참여했는지, 그리고 본회의 표결에서 당론과
          다르게 투표한 의원이 얼마나 있었는지 한 화면에 모았습니다. 모든 집계는
          빌드 시점에 끝내고 결과만 전달합니다.
        </p>

        <div className="meta-line">
          <span>
            법안 <strong>{number(bills.total)}건</strong>
          </span>
          <span>
            처리결과 있음 <strong>{number(bills.with_result)}건</strong> (
            {bills.result_coverage}%)
          </span>
          <span>
            상임위 <strong>{committeeCount}개</strong>
          </span>
          <span>
            본회의 표결 <strong>{number(partyLine.voteTotal)}건</strong>
            {partyLine.rosterTotal ? ` · 명단 ${number(partyLine.rosterTotal)}건` : " · 명단 미수집"}
          </span>
          <span>
            표결 참여율{" "}
            <strong>
              {voteParticipation?.available && voteParticipation.overall.rate != null
                ? `${voteParticipation.overall.rate}%`
                : "미집계"}
            </strong>
          </span>
          <span>출처 국회 열린국회정보</span>
        </div>

        <div className="stat-grid">
          <div className="stat-card">
            <span className="stat-label">전체 법안</span>
            <span className="stat-value">
              {number(bills.total)}
              <span className="stat-unit">건</span>
            </span>
            <span className="stat-note">22대 국회 발의</span>
          </div>
          {statusCards.map((card) => (
            <div className={`stat-card ${card.tone}`} key={card.key}>
              <span className="stat-label">{card.label}</span>
              <span className="stat-value">
                {number(card.value)}
                <span className="stat-unit">건</span>
              </span>
              <span className="stat-note">{card.note}</span>
            </div>
          ))}
        </div>

        <section className="section stats-section" aria-labelledby="stats-seminars">
          <h2 id="stats-seminars">의원 주최 세미나·토론회</h2>
          <p className="section-lead">
            법안·표결만으로는 보이지 않는 의원실의 활동 — 국회도서관에 등록된
            세미나·토론회 일정을 주제 키워드로 분류해, 같은 주제의 대표발의
            법안 건수와 나란히 놓았습니다.
          </p>
          <div className="meta-line">
            <span>
              수집 행사{" "}
              <strong>
                {(seminarStats?.counts?.events ?? 0).toLocaleString("ko-KR")}건
              </strong>
            </span>
            <span>
              주최 의원{" "}
              <strong>{seminarStats?.counts?.members_with_seminars ?? 0}명</strong>
            </span>
            <span>
              주제 분류{" "}
              <strong>
                {seminarStats
                  ? `${seminarStats.coverage.seminars.tagged}/${seminarStats.coverage.seminars.total}`
                  : "—"}
              </strong>
            </span>
            <a className="empty-reset" href="/seminars/">
              세미나 주제 지형 보기
            </a>
          </div>
        </section>

        <section className="section stats-section" aria-labelledby="stats-distribution">
          <h2 id="stats-distribution">처리 상태 분포</h2>
          <p className="section-lead">
            발의된 법안 전체를 5가지 처리 상태로 나눈 비율입니다. 처리율은 계류를
            뺀 나머지(가결·대안반영·폐기·부결·철회)가 얼마나 되는지로 계산합니다.
          </p>

          <div className="dist-block">
            <div
              className="dist-bar"
              role="img"
              aria-label={PROC_STATUS_GROUPS.map(
                (group) =>
                  `${group.label} ${number(totals[group.key])}건(${percent(
                    totals[group.key] ?? 0,
                    totals.total,
                  )})`,
              ).join(", ")}
            >
              {PROC_STATUS_GROUPS.map((group) =>
                totals[group.key] ? (
                  <span
                    key={group.key}
                    className={`dist-seg stack-${group.key}`}
                    style={{ width: percent(totals[group.key], totals.total) }}
                  />
                ) : null,
              )}
            </div>
            <ul className="dist-legend">
              {PROC_STATUS_GROUPS.map((group) => (
                <li key={group.key}>
                  <i className={`legend-swatch stack-${group.key}`} aria-hidden="true" />
                  <span className="dist-label">{group.label}</span>
                  <strong>{number(totals[group.key])}건</strong>
                  <span className="dist-pct">{percent(totals[group.key] ?? 0, totals.total)}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="section stats-section" aria-labelledby="stats-proposers">
          <h2 id="stats-proposers">발의 주체별 분포</h2>
          <p className="section-lead">
            같은 본회의 문턱에서도 의원 발의, 정부 제안, 위원장 대안의 처리 흐름은
            다릅니다. 22대 국회 법안을 발의 주체로 나눠 건수와 처리 상태를 함께
            놓았습니다.
          </p>

          <StatsProposers proposers={proposers} lowCoverage={lowCoverage} />
        </section>

        <section className="section stats-section" aria-labelledby="stats-process">
          <h2 id="stats-process">법안은 어떻게 처리되나</h2>
          <p className="section-lead">
            발의에서 공포까지 국회 입법 절차와, 어느 단계에서 어떤 상태로 갈라지는지
            그린 흐름도입니다. 아래 표와 목록의 상태 이름이 이 흐름의 도착점입니다.
          </p>

          <LegislativeProcessDiagram counts={totals} />
        </section>

        <section className="section stats-section" aria-labelledby="stats-committees">
          <h2 id="stats-committees">상임위별 처리율</h2>
          <p className="section-lead">
            소관 상임위별 발의 건수와 5가지 처리 결과입니다. 처리율은 해당 상임위로
            회부된 법안 중 처리 결과가 난 비율(계류 제외)이며, 회부 전(소관 미정)은{" "}
            <strong>미회부</strong>로 따로 묶었습니다.
          </p>

          {lowCoverage ? (
            <div className="notice notice-warn" role="note">
              <strong>처리결과 미집계</strong>
              <p>
                전체 {number(bills.total)}건 중 처리결과(<code>proc_result</code>)가
                있는 법안은 {number(bills.with_result)}건({bills.result_coverage}%)
                뿐입니다. 아직 수집되지 않은 법안이 대부분이라 처리율은 실제보다
                낮게 보입니다. 처리율은 <strong>—</strong>로 표시하고, 다음
                파이프라인 실행으로 처리결과가 채워지면 숫자로 바뀝니다.
              </p>
            </div>
          ) : null}

          <StatsCommitteeTable
            rows={committees.rows}
            totals={totals}
            lowCoverage={lowCoverage}
          />
        </section>

        <section className="section stats-section" aria-labelledby="stats-monthly">
          <h2 id="stats-monthly">월별 발의 추이</h2>
          <p className="section-lead">
            2024년 6월부터 지금까지 월별 발의 건수(옅은 막대)와 처리 완료
            건수(진한 막대)입니다. 처리 완료는 처리일(<code>proc_dt</code>) 기준이라
            &ldquo;쌓이는 속도&rdquo;와 &ldquo;처리 속도&rdquo;를 나란히 볼 수
            있습니다.
          </p>

          <StatsMonthlyChart
            months={monthly.months}
            overall={monthly.overall}
            parties={monthly.parties}
            hasParty={monthly.hasParty}
          />
        </section>

        <section className="section stats-section" aria-labelledby="stats-participation">
          <h2 id="stats-participation">본회의 표결 참여율</h2>
          <p className="section-lead">
            의원이 본회의 표결에 얼마나 참여했는지 찬성·반대·기권을 &lsquo;참여&rsquo;로,
            불참을 &lsquo;불참&rsquo;으로 나눠 셉니다. 회의 출석부가 아니라 표결
            기록만 세므로, 회의에 나와도 표결에 이름을 올리지 않은 경우는 불참으로
            잡힙니다.
          </p>

          <StatsVoteParticipation participation={voteParticipation} />
        </section>

        <section className="section stats-section" aria-labelledby="stats-attendance">
          <h2 id="stats-attendance">출석률 — 본회의·상임위</h2>
          <p className="section-lead">
            회의 출결부에 적힌 출석·결석·청가·출장을 의원별로 합산했습니다. 위의 표결
            참여율과는 다른 자료이고 모집단도 다릅니다. 출결 자료는 회기·월이 끝난 뒤
            1~2개월 늦게 공개됩니다.
          </p>

          <StatsAttendance attendance={attendance} />
        </section>

        <section className="section stats-section" aria-labelledby="stats-defections">
          <h2 id="stats-defections">당론 이탈표 랭킹</h2>
          <p className="section-lead">
            표결마다 정당의 다수 의견(찬성·반대·기권 중 최다, 동률이면 제외)을
            구하고, 거기서 벗어난 의원 수를 많은 순으로 정렬했습니다. 여야 모두
            이탈이 큰 표결은 따로 표시합니다.
          </p>
          <p className="stats-note">
            정당은 표결 수집 시점의 <code>poly_nm</code>(현재 정당) 기준입니다.
            과거 표결 당시의 정당과 다를 수 있습니다.
          </p>

          <StatsPartyLine partyLine={partyLine} />
        </section>
      </main>

      <SiteFooter />
    </>
  );
}

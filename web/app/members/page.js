import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { getAllMembers } from "@/lib/data";
import { partyColor } from "@/lib/parties";
import { getTrials } from "@/lib/trials";
import { statusTone } from "@/lib/trialConstants";

const TONE_PRIORITY = {
  "의원직 상실": 0,
  유죄확정: 1,
  재판중: 2,
  수사중: 3,
  "무죄·불기소": 4,
};

function trialSummaryFor(trials) {
  if (!trials?.length) return null;
  // 의원직을 잃은 사건은 배지에서도 '의원직 상실'로 보여 준다.
  const effective = trials.map((trial) => ({
    ...trial,
    effectiveGroup: trial.seat_lost ? "의원직 상실" : trial.status_group,
  }));
  effective.sort(
    (a, b) => (TONE_PRIORITY[a.effectiveGroup] ?? 9) - (TONE_PRIORITY[b.effectiveGroup] ?? 9),
  );
  return { count: trials.length, worst: effective[0] };
}

export const metadata = {
  title: "국회의원",
  description: "22대 국회의원 목록과 표결 참여 현황",
};

export default function MembersPage() {
  const all = getAllMembers();
  const trialsByMember = new Map();
  for (const trial of getTrials()) {
    if (!trialsByMember.has(trial.member)) trialsByMember.set(trial.member, []);
    trialsByMember.get(trial.member).push(trial);
  }
  const members = all.filter((m) => !m.status || m.status === "재직");
  const departed = all
    .filter((m) => m.status === "이탈")
    .sort((a, b) => (a.hg_nm || "").localeCompare(b.hg_nm || "", "ko"));

  // 정당별 그룹 → 의원 수 내림차순, 의원은 이름순
  const byParty = new Map();
  for (const m of members) {
    if (!byParty.has(m.poly_nm)) byParty.set(m.poly_nm, []);
    byParty.get(m.poly_nm).push(m);
  }
  const parties = [...byParty.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  for (const [, list] of parties) {
    list.sort((a, b) => (a.hg_nm || "").localeCompare(b.hg_nm || "", "ko"));
  }

  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <p className="eyebrow">의정 모니터링</p>
        <h1 className="page-title">국회의원</h1>
        <p className="page-lead">
          22대 국회의원의 기본 정보와 본회의 표결 참여 기록을 확인하세요. 표결
          기록은 국회 본회의 표결정보를 그대로 옮긴 것입니다. 수사·재판 중인
          의원에게는 <a href="/trials">재판</a> 탭의 사건 상태 배지가 함께
          표시됩니다.
        </p>

        <div className="meta-line">
          <span>
            재직 의원 <strong>{members.length}명</strong>
            {departed.length ? (
              <>
                {" "}· 임기 중 이탈 <strong>{departed.length}명</strong>
              </>
            ) : null}
          </span>
          <span>출처 국회 열린국회정보</span>
        </div>

        <div className="members-actions">
          <a className="link-button" href="/members/compare/">
            두 의원 비교하기 →
          </a>
          <span className="subtle">
            정당·지역구·발의 건수·공동발의 겹침·표결 일치율을 나란히 봅니다.
          </span>
        </div>

        {parties.map(([party, list]) => (
          <section className="section" key={party}>
            <h2>
              <span
                className="party-dot"
                style={{ background: partyColor(party) }}
                aria-hidden="true"
              />
              {party} ({list.length})
            </h2>
            <div className="member-grid">
              {list.map((m) => (
                  <a
                    href={`/members/${m.mona_cd}/`}
                    className="member-chip member-chip-photo"
                    key={m.mona_cd}
                    style={{ borderLeftColor: partyColor(m.poly_nm) }}
                  >
                    {m.photo_url ? (
                      <img
                        src={m.photo_url}
                        alt=""
                        className="member-thumb"
                        loading="lazy"
                      />
                    ) : null}
                    <span className="member-chip-text">
                      <strong>{m.hg_nm}</strong>
                      <span className="subtle">{m.orig_nm}</span>
                      {(() => {
                        const info = trialSummaryFor(trialsByMember.get(m.hg_nm));
                        if (!info) return null;
                        return (
                          <span
                            className={`member-trial-badge status-${statusTone(
                              info.worst.effectiveGroup,
                            )}`}
                          >
                            수사·재판 {info.count}건 · {info.worst.effectiveGroup}
                          </span>
                        );
                      })()}
                    </span>
                  </a>
                ))}
            </div>
          </section>
        ))}

        {departed.length ? (
          <section className="section">
            <h2>임기 중 이탈한 의원 ({departed.length})</h2>
            <p className="subtle">
              사퇴·제명·의원직 상실 등으로 재직이 끝난 22대 의원입니다.
              표결 기록은 재직 당시 기준으로 남아 있습니다.
            </p>
            <div className="member-grid">
              {departed.map((m) => (
                <a
                  href={`/members/${m.mona_cd}/`}
                  className="member-chip member-chip-photo"
                  key={m.mona_cd}
                  style={{ borderLeftColor: partyColor(m.poly_nm) }}
                >
                  {m.photo_url ? (
                    <img
                      src={m.photo_url}
                      alt=""
                      className="member-thumb"
                      loading="lazy"
                    />
                  ) : null}
                  <span className="member-chip-text">
                    <strong>{m.hg_nm}</strong>
                    <span className="subtle">
                      {m.poly_nm} · {m.active_period}
                    </span>
                    {(() => {
                      const info = trialSummaryFor(trialsByMember.get(m.hg_nm));
                      if (!info) return null;
                      return (
                        <span
                          className={`member-trial-badge status-${statusTone(
                            info.worst.effectiveGroup,
                          )}`}
                        >
                          수사·재판 {info.count}건 · {info.worst.effectiveGroup}
                        </span>
                      );
                    })()}
                  </span>
                </a>
              ))}
            </div>
          </section>
        ) : null}
      </main>

      <SiteFooter />
    </>
  );
}
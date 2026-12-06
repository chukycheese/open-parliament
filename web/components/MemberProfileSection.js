/**
 * 의원 상세 「학력 및 당선 전 경력」 섹션.
 * 중앙선관위 제22대 총선·2026 재보선 당선인명부와 열린국회정보 의원 약력을
 * 바탕으로 고등교육(전문대·대학·대학원 이상) 학력과 22대 당선 전 경력을 표시한다.
 */
const INITIAL_CAREER_LIMIT = 8;

const ELECTION_LABELS = {
  "20240410": "22대 총선 등록",
  "20260603": "2026 재보선 등록",
};

export default function MemberProfileSection({ profile }) {
  if (!profile) return null;

  const education = Array.isArray(profile.education) ? profile.education : [];
  const careers = Array.isArray(profile.pre_careers) ? profile.pre_careers : [];
  const hasAnyContent =
    education.length > 0 ||
    careers.length > 0 ||
    Boolean(profile.nec_edu_raw) ||
    Boolean(profile.nec_job);

  if (!hasAnyContent) return null;

  const initialCareers = careers.slice(0, INITIAL_CAREER_LIMIT);
  const restCareers = careers.slice(INITIAL_CAREER_LIMIT);
  const electionLabel = ELECTION_LABELS[profile.nec_election] ?? "선거 등록";

  return (
    <section
      className="section member-section"
      id="member-career"
      aria-labelledby="member-profile-heading"
    >
      <h2 id="member-profile-heading">학력 및 당선 전 경력</h2>

      {education.length > 0 ? (
        <div className="member-edu-block">
          <h3 className="block-title">고등교육 학력</h3>
          <ul className="member-edu-list">
            {education.map((edu, idx) => {
              const badgeText = [edu.degree, edu.status].filter(Boolean).join(" · ");
              return (
                <li
                  key={`${edu.school}-${edu.major ?? ""}-${idx}`}
                  className="member-edu-item"
                >
                  <div className="member-edu-main">
                    <strong className="member-edu-school">{edu.school}</strong>
                    {edu.major ? (
                      <span className="member-edu-major">{edu.major}</span>
                    ) : null}
                  </div>
                  {badgeText ? <span className="badge">{badgeText}</span> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : profile.nec_edu_raw ? (
        <div className="member-edu-block">
          <h3 className="block-title">최종 학력</h3>
          <p className="member-edu-fallback">{profile.nec_edu_raw}</p>
        </div>
      ) : null}

      {careers.length > 0 || profile.nec_job ? (
        <div className="member-career-block">
          <h3 className="block-title">당선 전 주요 경력</h3>
          {profile.nec_job ? (
            <p className="subtle member-career-meta">
              {electionLabel} 당시 직업: <strong>{profile.nec_job}</strong>
            </p>
          ) : null}
          {initialCareers.length > 0 ? (
            <ul className="bullets member-career-list">
              {initialCareers.map((item, idx) => (
                <li key={`${item.text}-${idx}`}>{item.text}</li>
              ))}
            </ul>
          ) : null}
          {restCareers.length > 0 ? (
            <details className="profile-rest">
              <summary>추가 경력 {restCareers.length}건 펼치기</summary>
              <ul className="bullets member-career-list member-career-list-rest">
                {restCareers.map((item, idx) => (
                  <li key={`${item.text}-rest-${idx}`}>{item.text}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}

      <p className="section-footnote">
        출처: 중앙선거관리위원회 제22대 총선·재보궐선거 당선인명부 및 국회 열린국회정보
        의원 약력. 제22대 국회 당선 이후 의정 직함은 제외했습니다.
      </p>
    </section>
  );
}

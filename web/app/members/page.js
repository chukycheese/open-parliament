import Link from "next/link";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { getAllMembers } from "@/lib/data";
import { partyColor } from "@/lib/parties";

export const metadata = {
  title: "국회의원",
  description: "22대 국회의원 목록과 표결 참여 현황",
};

export default function MembersPage() {
  const members = getAllMembers();
  const parties = [...new Set(members.map((m) => m.poly_nm))];

  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <p className="eyebrow">의정 모니터링</p>
        <h1 className="page-title">국회의원</h1>
        <p className="page-lead">
          22대 국회의원의 기본 정보와 본회의 표결 참여 기록을 확인하세요. 표결
          기록은 국회 본회의 표결정보를 그대로 옮긴 것입니다.
        </p>

        <div className="meta-line">
          <span>
            의원 <strong>{members.length}명</strong>
          </span>
          <span>출처 국회 열린국회정보</span>
        </div>

        {parties.map((party) => (
          <section className="section" key={party}>
            <h2>
              <span
                className="party-dot"
                style={{ background: partyColor(party) }}
                aria-hidden="true"
              />
              {party} ({members.filter((m) => m.poly_nm === party).length})
            </h2>
            <div className="member-grid">
              {members
                .filter((m) => m.poly_nm === party)
                .map((m) => (
                  <Link
                    href={`/members/${m.mona_cd}`}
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
                    </span>
                  </Link>
                ))}
            </div>
          </section>
        ))}
      </main>

      <SiteFooter />
    </>
  );
}
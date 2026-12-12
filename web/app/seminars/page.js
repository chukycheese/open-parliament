import JsonLd from "@/components/JsonLd";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import SeminarWeek from "@/components/SeminarWeek";
import TopicLandscape from "@/components/TopicLandscape";
import { getSeminarData, getSeminarTopics } from "@/lib/data";
import { kstDate } from "@/lib/kstTime.mjs";
import { pageSeo } from "@/lib/pageSeo.mjs";
import { decorateEvents, normalizeToday } from "@/lib/seminars.mjs";

const seo = pageSeo({
  path: "/seminars/",
  title: "국회 행사 — 세미나·토론회",
  description:
    "의원실이 국회도서관에 등록한 국회 세미나·토론회 일정을 날짜별로 모으고, 제목 키워드로 분류한 주제별 지형과 의원별 대표발의 건수를 나란히 보여 줍니다. 출처 국회도서관 「국회의원 세미나 일정」.",
});

export const metadata = seo.metadata;

export default function SeminarsPage() {
  const raw = getSeminarData();
  const stats = getSeminarTopics();
  const events = decorateEvents(raw?.events ?? []);
  const today = normalizeToday();
  const coverage = stats?.coverage?.seminars;
  const window = raw?.window;
  // generated_at은 UTC 타임스탬프라 앞 10자를 자르면 하루 밀린다 — KST 날짜로 옮긴다.
  const updatedDate = kstDate(raw?.generated_at);

  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />
      <main className="shell page">
        <p className="eyebrow">국회 장부</p>
        <h1 className="page-title">국회 행사 — 세미나·토론회</h1>
        <p className="page-lead">
          의원실이 국회도서관에 등록한 세미나·토론회 일정입니다. 이번 주 일정을
          날짜별로 모으고, 제목을 키워드로 분류한 주제맵에서 어떤 의원이 어떤
          주제로 자리를 만들었는지와 그 주제의 대표발의 법안 건수를 나란히
          놓았습니다. 점수나 평가가 아니라 공개된 일정과 법안 건수의 병치입니다.
        </p>

        <div className="meta-line">
          <span>
            수집 기간{" "}
            <strong>
              {window ? `${window.from} ~ ${window.to}` : "집계 전"}
            </strong>
          </span>
          <span>
            행사 <strong>{events.length.toLocaleString("ko-KR")}건</strong>
          </span>
          <span>
            주제 분류 <strong>{coverage ? `${coverage.tagged}/${coverage.total}` : "—"}</strong>
            {coverage ? ` (미분류 ${coverage.untagged.toLocaleString("ko-KR")}건)` : null}
          </span>
          <span>
            갱신{" "}
            <strong>{updatedDate ?? "—"}</strong>
          </span>
          <span>출처 국회도서관 「국회의원 세미나 일정」</span>
        </div>

        <section className="section stats-section" aria-labelledby="seminars-week">
          <h2 id="seminars-week">이번 주 국회 행사</h2>
          <p className="section-lead">
            오늘부터 7일간 예정된 행사입니다. 날짜·시작 시각 순으로 정렬했습니다.
          </p>
          <SeminarWeek events={events} today={today} />
        </section>

        <section className="section stats-section" aria-labelledby="seminars-topics">
          <h2 id="seminars-topics">세미나 주제 지형</h2>
          <p className="section-lead">
            같은 분류기로 세미나 제목과 법안 제목을 주제별로 나눴습니다. 주제마다
            세미나를 가장 많이 연 의원과 그 의원이 그 주제로 대표발의한 법안
            건수를 함께 적었습니다. 두 숫자는 서로 다른 사건(주최·발의)의
            건수이며, 많고 적음을 점수로 매기지 않습니다.
          </p>
          <TopicLandscape topics={stats?.topics ?? []} />
        </section>

        <section className="section stats-section seminar-notes" aria-labelledby="seminars-limits">
          <h2 id="seminars-limits">이 화면의 한계</h2>
          <ul className="notes-list">
            <li>
              주제는 <strong>제목의 한국어 키워드</strong>로 분류했습니다. 같은
              내용을 다른 표현으로 적은 세미나·법안은 잡히지 않을 수 있고, 한
              제목이 여러 주제에 걸릴 수 있습니다(최대 3개). 분류하지 못한
              제목은 숨기지 않고 「기타」로 남겼습니다.
            </li>
            <li>
              주최자는 공개된 <strong>이름 문자열</strong>로 의원을 찾았습니다.
              이름이 같은 의원이 둘 이상인 경우(예: 박지원)에는 어느 쪽인지
              단정하지 않고 매칭에서 제외했습니다.
            </li>
            <li>
              공동주최와 단독주최는 구분하지 않습니다. 주최 원문을 그대로
              표시하니 실제 주최 구성을 그 문자열로 확인하세요.
            </li>
            <li>
              이 목록은 의원실이 등록한 세미나·토론회 일정이며, 정당 행사와 외부
              대관(음악회·시사회 등)은 포함되지 않습니다. 국회 회의록(발언)은
              아직 반영하지 않았습니다.
            </li>
          </ul>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

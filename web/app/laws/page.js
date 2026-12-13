import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import JsonLd from "@/components/JsonLd";
import { getLawIndex } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { lawEntryHref, lawStatusShares } from "@/lib/laws.mjs";
import { pageMetadata } from "@/lib/seo";
import {
  breadcrumbJsonLd,
  collectionPageJsonLd,
  jsonLdGraph,
} from "@/lib/structuredData.mjs";
import LawsExplorer from "./LawsExplorer";

const PATH = "/laws/";
const TITLE = "법률별 개정안";
const DESCRIPTION =
  "22대 국회에 발의된 개정안을 고치려는 법률(모법)별로 모아, 어느 법률에 개정안이 몰렸는지와 계류·처리 현황, 개정안 목록을 한 화면에서 보여 줍니다.";

export const metadata = pageMetadata({
  path: PATH,
  title: TITLE,
  description: DESCRIPTION,
});

// 많이 발의된 법률 카드 수 — 목록 전체는 아래 탐색기에서 검색·펼치기로 본다.
const TOP_LAW_COUNT = 8;

function LawSplitBar({ law }) {
  return (
    <span className="stack-bar laws-bar" aria-hidden="true">
      {lawStatusShares(law).map((segment) => (
        <span
          key={segment.key}
          className={`stack-seg stack-${segment.key}`}
          style={{ width: `${segment.pct}%` }}
        />
      ))}
    </span>
  );
}

export default function LawsPage() {
  const index = getLawIndex();
  const laws = Array.isArray(index?.laws) ? index.laws : [];
  const stats = index?.stats ?? null;
  const topLaws = laws.slice(0, TOP_LAW_COUNT);
  const explorerLaws = laws.slice(0, 30);

  return (
    <>
      <SiteHeader />
      <JsonLd
        data={jsonLdGraph([
          collectionPageJsonLd({ path: PATH, name: TITLE, description: DESCRIPTION }),
          breadcrumbJsonLd([
            { name: "국회 장부", path: "/" },
            { name: "전체 법안", path: "/bills/" },
            { name: TITLE, path: PATH },
          ]),
        ])}
      />

      <main className="shell page">
        <p className="eyebrow">입법·표결</p>
        <h1 className="page-title">
          법률별로 모아 보는
          <br />
          개정안
        </h1>
        <p className="page-lead">
          같은 법률을 고치려는 개정안을 한 법률에 모았습니다. 어느 법률에 개정안이
          몰렸는지, 그중 몇 건이 아직 계류 중이고 몇 건이 처리됐는지 나란히 두고
          개정안 원문으로 바로 갈 수 있습니다.
        </p>

        {stats ? (
          <div className="meta-line">
            <span>
              개정 대상 법률 <strong>{stats.law_count.toLocaleString("ko-KR")}개</strong>
            </span>
            <span>
              개정안 <strong>{stats.bill_count.toLocaleString("ko-KR")}건</strong>
            </span>
            <span>
              계류 <strong>{stats.pending.toLocaleString("ko-KR")}건</strong>
            </span>
            <span>
              처리 <strong>{stats.processed.toLocaleString("ko-KR")}건</strong>
            </span>
            {index?.as_of ? (
              <span>
                최신 발의일 <strong>{formatDate(index.as_of)}</strong>
              </span>
            ) : null}
          </div>
        ) : null}

        {laws.length === 0 ? (
          <div className="empty" role="status">
            <p>
              <strong>법률별 묶음 데이터가 아직 없습니다.</strong>
            </p>
            <p className="subtle">
              법안 데이터를 내려받아 묶음을 만들면 이 화면이 채워집니다. 지금은{" "}
              <a href="/bills/">전체 법안</a>에서 검색할 수 있습니다.
            </p>
          </div>
        ) : (
          <>
            <section className="laws-top-section" aria-labelledby="laws-top-heading">
              <div className="laws-section-head">
                <h2 id="laws-top-heading">개정안이 많이 모인 법률</h2>
                <p className="section-lead">
                  개정안 건수가 많은 법률부터입니다. 카드를 누르면 개정안 목록이
                  펼쳐집니다.
                </p>
              </div>
              <ul className="laws-top-grid">
                {topLaws.map((law, idx) => (
                  <li key={law.key} className="laws-top-card">
                    <a href={lawEntryHref(law)} className="laws-top-link">
                      <span className="laws-top-rank" aria-hidden="true">
                        {idx + 1}
                      </span>
                      <span className="laws-top-name">{law.name}</span>
                      <span className="laws-top-count">
                        개정안 <strong>{law.total.toLocaleString("ko-KR")}건</strong>
                      </span>
                      <LawSplitBar law={law} />
                      <span className="laws-top-split">
                        계류 {law.pending.toLocaleString("ko-KR")} · 처리{" "}
                        {law.processed.toLocaleString("ko-KR")}
                      </span>
                      {law.latest_date ? (
                        <span className="laws-top-latest">
                          최근 발의 {formatDate(law.latest_date)}
                        </span>
                      ) : null}
                    </a>
                  </li>
                ))}
              </ul>
            </section>

            <section className="laws-explorer-section" aria-labelledby="laws-explorer-heading">
              <div className="laws-section-head">
                <h2 id="laws-explorer-heading">법률 찾기</h2>
                <p className="section-lead">
                  법률 이름으로 찾고 계류·처리 상태로 걸러 봅니다. 개정안 2건 이상인
                  법률은 목록에서 펼쳐 전체 개정안을 볼 수 있습니다.
                </p>
              </div>
              <LawsExplorer
                initialLaws={explorerLaws}
                totalLaws={laws.length}
                asOf={index?.as_of ?? null}
              />
            </section>

            <p className="stats-note laws-note">
              묶음 기준은 법안 이름에 적힌 모법입니다. &ldquo;○○법 일부개정법률안&rdquo;·&ldquo;전부개정법률안&rdquo;처럼
              기존 법률을 고치는 법안만 모으고, 새 법을 만드는 제정법안·특별법안은
              빠집니다. 계류는 처리 결과가 아직 확인되지 않은 법안입니다.
            </p>
          </>
        )}
      </main>

      <SiteFooter />
    </>
  );
}

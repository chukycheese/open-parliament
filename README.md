# OpenParliament — 국회 장부

국회의원이 무엇을 했고 무엇에 투표했는지 적어 두고, 시민이 의견을 낼 지점을 알려주는 곳.
Python 파이프라인이 데이터를 만들고, Next.js가 정적 페이지로 렌더링합니다.

## 구조

```
open-parliament/
├─ fetch_bills.py        국회 Open API 수집 + 의안 원문(HWP/HWPX/PDF) 텍스트 추출
├─ summarize_bill.py     NVIDIA NIM 구조화 요약
├─ summary_lint.py       요약 품질·분량 린터
├─ db.py                 SQLite(bills.db) 저장/조회
├─ app.py                Streamlit 관리자 화면 (로컬 검수용)
├─ main.py               CLI 파이프라인 (수집 → 요약 → 저장)
├─ backfill.py           22대 전체 백필 (수집·요약·재개)
├─ bench_models.py       요약 모델 A/B 벤치마크
├─ fetch_attendance.py    본회의·위원회 출결 파일(xlsx/pdf) 수집·파싱 (이슈 #25)
├─ fetch_speeches.py      회의록(발언) 수집·정규화 (이슈 #43, 국회 회의록 사이트)
├─ fetch_bill_alternatives.py  위원회 대안 ↔ 대안반영폐기 연결 수집 (이슈 #80)
├─ export_speeches.py     발언 집계 → web/data/speech-stats.json (이슈 #43)
├─ export_json.py        bills.db → web/data/bills.json
└─ web/                  Next.js 정적 사이트
   ├─ app/page.js        목록 + 검색
   ├─ app/bills/[id]/    법안 상세 (SSG)
   ├─ components/        헤더·푸터
   └─ data/bills.json    빌드 입력 데이터
```

## 실행

```bash
# 1) 데이터 수집·요약 (API 키는 .env)
uv run python main.py

# 2) 정적 사이트용 JSON 내보내기
uv run python export_json.py

# 3) 웹 개발 서버
cd web && npm run dev

# 4) 정적 빌드 (결과: web/out)
cd web && npm run build
```

## 배포 (CKCZ-55)

Cloudflare Workers 정적 자산으로 배포합니다. 빌드 결과(`web/out`)를 그대로 올립니다.

```bash
cd web
npx wrangler login   # 최초 1회
npm run deploy       # next build && wrangler deploy
```

- 공개 URL: https://bills.chukycheese.dev (커스텀 도메인; https://open-parliament.inkstone.workers.dev 도 계속 동작)
- 설정: `web/wrangler.jsonc` (`assets.directory = ./out`, `html_handling = auto-trailing-slash`, `not_found_handling = 404-page`)
- 헤더: `web/public/_headers` → `_next/static`은 1년 immutable, HTML은 재검증, 보안 헤더 적용
- `/bills/<id>`처럼 슬래시 없는 URL은 307로 `/bills/<id>/`에 리다이렉트됩니다.
- 로컬 프리뷰: `npm run preview` (wrangler dev)

## 자동 배포 (GitHub Actions)

웹 배포와 데이터 파이프라인은 실패 원인이 달라 워크플로를 나눠 둡니다.

| 워크플로 | 트리거 | 하는 일 |
| --- | --- | --- |
| `deploy-web.yml` | `main` push (`web/**`, `export_json.py`, `verify_db.py`, 워크플로 자체) · 수동 | R2의 DB로 `export_json.py` → `npm run build` → `wrangler deploy` (`build-and-deploy.yml` 호출) |
| `daily-pipeline.yml` | 매일 02:00 KST · 수동 | dlt 수집 → SQLite 동기화 → NIM 요약 백필(기본 200건, 3.5시간 예산, 500건마다 중간 R2 저장) → DuckDB 마이그레이션 → DB 점검 → R2 업로드 → 웹 배포 (`build-and-deploy.yml` 호출) · 실패 시 `ci-alert` 이슈 알림 |
| `pipeline-watchdog.yml` | 매일 10:00 KST · 수동 | 최근 36시간 내 `daily-pipeline.yml` 정상 실행 여부 점검 · 누락/실패 지속 시 `ci-alert` 이슈 알림 |

- `web/public/data/**`와 `web/data/{members,votes,stats}.json`은 git에 넣지 않으므로, 배포할 때마다 R2에서 DB(`bills_dlt.duckdb`, `bills.db`)를 받아 `export_json.py`로 데이터를 채웁니다.
- `verify_db.py`가 요약 데이터가 빈 DB를 잡으면 R2 업로드·배포를 중단합니다 (라이브 데이터 보호).
- 백필이 일부 실패해도 내보내기·배포·R2 업로드는 계속 진행되어 그날의 진행분이 남습니다. 실패율이 50%를 넘을 때만 job이 실패로 표시됩니다.
- 필요한 시크릿: `ASSEMBLY_API_KEY`, `NVIDIA_API_KEY`, `NVIDIA_MODEL`, `NVIDIA_RPM`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `R2_BUCKET`

## 데이터 흐름

```
국회 Open API → 원문 텍스트 → NIM 요약 → SQLite → bills.json → Next.js SSG
```

## 원문 파서 (CKCZ-54)

의안 원문 ZIP에는 `.hwp` / `.hwpx` / `.pdf`가 섞여 들어옵니다. `fetch_bills.py`는
우선순위대로 시도하고, 성공한 형식을 `ExtractResult.source`로 돌려줍니다.

| 형식 | 추출기 | 필요 환경 |
| --- | --- | --- |
| `.hwp` | `hwp5txt` (pyhwp) | `uv sync` (venv `bin`도 자동 탐색) |
| `.hwpx` | 내장 XML 파서 (`Contents/sectionN.xml`) | 없음 |
| `.pdf` | `pdftotext -layout` → 실패 시 `pypdf` | poppler(선택) / `pypdf` |

- 텍스트는 NFC 정규화, 줄바꿈 통일, 제어문자·파서 잔여물(`Clickhere:set:…`, 구분선, `<표>`) 제거 후 저장합니다.
- 50자 미만이면 파싱 실패로 간주합니다.
- 실패 시 사유·시도 형식·HTTP 상태·ZIP 항목이 `logs/parse_failures.jsonl`에 남습니다.
- 실행 1회 요약은 `logs/pipeline_runs.jsonl`에 저장되어 파싱 실패율을 추적할 수 있습니다.
- `logs/`는 git에서 제외됩니다.

## 의원·표결 데이터 (CKCZ-53)

`fetch_votes.py`가 같은 열린국회정보 API에서 의원·표결 데이터를 수집합니다.

| 서비스 코드 | 내용 | 필수 파라미터 |
| --- | --- | --- |
| `nwvrqwxyaytdsfvhu` | 국회의원 정보 (현역 299명) | - |
| `ncocpgfiaoituanbr` | 의안별 표결현황 — 본회의에서 표결된 **모든** 의안(의원·정부·위원장 대안·부결 포함) | `AGE` |
| `nojepdqqaweusdfbi` | 의원별 본회의 표결 | `BILL_ID` + `AGE` |

법안 목록 자체는 `dlt_collect.py`가 의안검색 API `TVBPMBILL11`(법률안 심사 및 처리(의안검색))에서
`AGE=22`로 받습니다. 이 응답의 `PROPOSER_KIND`가 발의 주체(의원/정부/위원장)이며, `bill_backlog`에
`proposer_kind`로 저장되어 `bills.json`·법안 목록 필터·`/stats` 발의 주체별 분포에 쓰입니다.
필드가 없는 예전 수집분은 추정하지 않고 `미상`으로 표시합니다. (이슈 #22)

SQLite 스키마 (`db.py`의 `init_vote_tables`):

- `members` — 의원 (`mona_cd` PK, 이름·정당·선거구·위원회·선수 등)
- `member_history` — 의원 변동 이력 (수집 시 정당·위원회·선거구 등 변경 감지 → old/new 기록).
  임기 중 사보임·탈당은 `members`가 최신값으로 갱신되고 이력이 남음. 과거 표결의 정당 귀속은
  `member_votes.poly_nm`(표결 당시 값)이 보존.
- `votes` — 표결 의안 (`bill_id` PK, 처리결과·처리일 + 찬성/반대/기권/불참 집계)
- `member_votes` — 의원별 표결 (`bill_id`+`mona_cd` PK, `result_vote`)

**불참 vs 미투표 규칙**: 표결 API는 매 의안마다 현역 의원 전원을 행으로 반환하며
`RESULT_VOTE_MOD`가 `찬성/반대/기권/불참` 중 하나로 명시됩니다. 별도 추정이 필요 없습니다.

실행: `uv run python fetch_votes.py all` (의원·이탈 의원 + 표결된 의안 전체, 이미 받은 표결은 건너뜀)
`daily-pipeline`의 수집 단계(`dlt_collect.py`)가 끝에서 같은 함수를 호출하므로 매일 새 표결만 갱신됩니다.
GitHub App에 `workflows` 권한이 없어 워크플로 YAML에 별도 step을 넣지 못하는 대신, 수집 스크립트가
직접 호출합니다(`SKIP_VOTE_COLLECT=1`이면 생략).

### 표결 검증 절차

1. 의안정보시스템 원문(`votes.detail_link`)에서 의결일자·의결결과를 대조합니다. (자동화 완료)
2. 표결 수치는 [의안별 표결정보](https://likms.assembly.go.kr/bill/bi/bill/state/voteInfoSchPage.do)에서
   의안번호로 검색해 육안 대조합니다. (JS 렌더링 페이지라 자동 추출 불가)
   - 예: 의안번호 2218763 (2026-11-06 수정가결) → API 집계 찬성 168 / 반대 1 / 기권 0 / 불참 130, 재석 169
3. 알려진 이슈: 포털 Q&A에 일부 의원 누락 사례가 보고되어 있으므로, 집계 합계와
   명단 행 수 일치 여부를 매번 확인합니다.
   - **재적의원 수는 표결 시점 기준**입니다 (22대: 개원 300명 → 사퇴·상실 286명 → 보궐 후 299명).
     현재 의원 수(299)와 과거 표결 행 수가 다른 것은 정상입니다.
   - 표결 기록이 없는 가결 의안 6건(INFO-200): 방문판매법·공정거래법·은행법 및 특검법 3건.
     특검법은 원안 대신 **대안(위원회안) 의안ID**로 표결이 기록된 것으로 추정 — 후속 확인 필요.

## 의원 비교·공동발의 관계도 (이슈 #1)

의원 상세(`/members/[id]`)에 **자주 함께 발의한 의원**과 **정당 일치율**을,
`/members/compare`에 **두 의원 비교**를 붙였습니다.

- 공동발의 관계: `bill_proposers`를 의원 쌍 단위로 집계해 "같은 의안에 함께 이름을 올린 횟수"를 셉니다.
  대표발의·공동발의를 가리지 않고, 같은 정당(타당) 의원도 포함합니다. 화면에서 전체·교차정당·같은 정당으로 거릅니다.
- 정당 일치율: 표결별로 `poly_nm`(표결 당시 정당) 다수를 구해, 의원이 표를 던진 표결 중 다수와 같은 표의 비율을 냅니다.
  찬성·반대·기권만 대상으로 하고 불참은 분모에서 뺍니다. 다수 판정이 동률이면 그 표결은 제외합니다.
- 두 의원 비교: 두 사람이 모두 표를 던진 본회의 표결만 모아 일치율·엇갈린 표결을 계산하고,
  공동발의 겹침 건수와 각자의 정당 일치율을 나란히 보여 줍니다.

추가로 내보내는 파일 (`export_json.py`):

| 파일 | 내용 |
| --- | --- |
| `web/data/members/{mona_cd}.json` | `partners`(상위 10명 + 교차정당 상위 10명, 최근 함께 발의한 의안 2건) 추가 |
| `web/public/data/members-index.json` | 비교 화면 의원 선택 목록 (이름·정당·지역구·발의/표결 집계·정당 일치율) |
| `web/public/data/members/{mona_cd}.json` | 의원별 표결(찬성/반대/기권) + 공동발의 파트너 건수 |
| `web/public/data/vote-names.json` | 표결 의안명·의결일 (위 파일의 용량을 줄이기 위한 공용 색인) |

`members.json`·`votes.json`과 마찬가지로 파이프라인 산출물이며 git에 넣지 않습니다.
`bill_proposers`가 비어 있거나(`fetch_proposers.py` 미실행) 표결이 없으면 해당 섹션은 안내 문구로 대체되고,
빌드는 그대로 통과합니다(`staticParamsOrFallback`).

정당·지역구는 **수집 시점 기준**이므로, 과거 표결 당시의 정당과 다를 수 있습니다.

## 의정 통계 (/stats) — 이슈 #2

상임위별 처리율, 월별 발의·처리 추이, 표결별 당론 이탈표를 한 화면에 모았습니다.

- **집계 시점**: `npm run build` 직전에 `web/scripts/build-stats.mjs`가 `web/data/stats.json`을 만듭니다
  (prebuild). 브라우저는 집계를 다시 하지 않고 결과만 받습니다. `stats.json`은 파이프라인 산출물이라 git에 넣지 않습니다.
- **입력**: `web/data/bills.json`, `web/data/votes.json`, `web/public/data/votes/{bill_id}.json`(의원 명단).
  표결 산출물이 없어도 빌드는 통과하고, 해당 묶음은 “데이터 없음” 안내로 대체됩니다.
- **처리결과 보강**: `export_json.py`가 `analyzed_bills`에 비어 있는 `proc_result`·`proc_dt`·`committee`·
  `cmt_proc_result` 등을 의안 레지스트리(DuckDB `assembly.bill_backlog` 우선, SQLite `assembly_bills` 차선)에서
  채워 `bills.json`에 내보냅니다. 대표발의자 정당도 `proposer_party`로 함께 내보냅니다.
- **처리결과가 절반 미만이면** 처리율을 숫자 대신 “—”로 표시하고 “처리결과 미집계” 안내를 띄웁니다.
  수집이 덜 된 상태를 0%로 오해하지 않게 하기 위한 것입니다.
- **당론 이탈표**: 표결별로 정당 다수(찬성·반대·기권 중 최다, 동률 제외)를 구해 이탈 의원을 셉니다.
  “여야 모두 이탈”은 10명 이상 정당 두 곳 이상에서 각각 2명 이상 이탈한 표결입니다. 정당은 수집 시점
  `poly_nm`(현재 정당) 기준입니다.

## 위원회 대안 연결 (/bills 대안 안내) — 이슈 #80

- **수집** (`fetch_bill_alternatives.py`): 의안정보시스템 `POST /bill/bi/bill/detail/anBillInfo.do`
  (파라미터는 `billId` 하나)로 대안 법안의 「대안정보」 탭을 읽습니다. 응답 HTML에는 `대안` 표(대안 법안 자신)와
  `대안반영폐기 의안(N)` 표(이 대안에 반영된 원안)가 있고, 같은 표가 PC·모바일용으로 두 번 나와 첫 묶음만 씁니다.
  대안 후보는 `/bill/bi/bill/state/suggestBillPage.do`(`stateId=suggest`) 미처리 대안 목록과
  `bills.db`·`bills_dlt.duckdb`의 의결·번호 부여 `%(대안)%` 법안(`find_db_substitute_candidates()`)을 함께 수집하며,
  기준선 JSON(`1,028건` 대안 · `5,241건` 반영 원안)을 누적 보존합니다.
- **원안→대안 방향**: 원안 페이지의 탭은 원안이 어느 대안으로 갔는지 주지 않으므로(2026-12-07 실측 — 자기 자신만 표시),
  대안별 반영 원안을 모은 뒤 뒤집어 `by_original` 색인을 만듭니다.
- **저장·내보내기**: `bills.db`의 `bill_alternatives`·`bill_alternative_links`와 `web/data/bill-alternatives.json`(git 포함).
  `daily-pipeline.yml`의 독립 step이 `fetch_bill_alternatives.py`를 매일 실행하고, `export_json.py`는 커밋된 기준선 JSON과
  SQLite 연결 테이블을 병합해 내보냅니다. DB가 없으면 저장소에 커밋된 JSON을 그대로 씁니다.
- **처리결과 보강**: 연결에 있는 원안은 `proc_result`가 비어 있을 때 `대안반영폐기`로 채웁니다(처리일은 대안 의결일).
- **화면**: 법안 상세(정적 `/bills/[id]/`·동적 `/bills/view/`) 상단에 원안이면 `대안 반영 안내`, 대안이면
  `이 대안에 반영된 법안`을 표시하고, 의원 상세의 발의 카드에는 `↳ 반영 대안:`을 붙입니다. 동적 상세(`/bills/view/`)는
  빌드 시 생성된 해시 버킷(`public/data/bills/buckets/<0..63>.json`)에 내장된 `alt` 컨텍스트로 단일 요청 렌더링합니다.

## 회기 활동 (/sessions) — 이슈 #23

회기(정기회·임시회)별 개회일수, 본회의·상임위 전체회의 개최 일수, 회기별 법안 발의·처리를 보여 줍니다.

- **수집** (`fetch_sessions.py`): 회기정보 `BILLSESSPROD`, 본회의 일정 `nekcaiymatialqlxr`,
  위원회별 전체회의 일정 `nttmdfdcaakvibdar`(UNIT_CD=100022). `bills.db`의 `sessions`·
  `plenary_meetings`·`committee_schedule`에 저장합니다.
- **회기 구분**: 회기정보 API에는 정기회/임시회가 없어 일정 응답의 회기 표기
  (“제439회국회(정기회)”)에서 읽습니다. 표기가 없는 회기는 9월 1일 시작만 정기회로 추정하고
  화면에 “정기회(추정)”으로 표시합니다.
- **집계** (`web/lib/sessions.mjs`): 개회일수는 회기 시작~종료 달력 일수, 본회의·상임위는 그 기간에
  실제 열린 날짜(중복 제거) 수입니다. 법안은 발의일·처리일이 회기 기간에 든 것으로 귀속하고,
  휴회일·개원 전 발의분은 `outside`로 따로 셉니다.
- **내보내기**: `export_json.py`가 `web/data/sessions.json`을 만듭니다(git 제외). 파일이 없으면
  `/sessions`는 “미수집” 안내를 보여 주고 빌드는 그대로 통과합니다.

## 출석률 (/stats) — 이슈 #25

본회의·상임위 출결 자료를 받아 의원별 출석률을 냅니다. **표결 참여율과 섞지 않습니다.**

- **자료**: 국회 정보공개포털의 파일(API 없음).
  - 본회의 출결: 회기별 `.xlsx` (`infId O4Q5B50011905O18367`)
  - 위원회 출결: 월별 `.pdf` (`infId OND4F9001191DA18437`) — 상임위·특위, 전체회의만
  - 목록 `searchFileData.do`, 다운로드 `downloadFileData.do` (2026-12-05 실제 페이지 스크립트로 확인)
- **파서** (`fetch_attendance.py`): pdf는 두 서식을 모두 읽습니다 — 2024-06~2026-08월의
  위원회별 합계표와 2026-09월 이후의 목록형(한 줄 = 의원 × 회의). xlsx는 `openpyxl`.
- **검증**: 행마다 `출석+결석+청가+출장+결석신고서 == 회의일수`를 확인하고 어긋난 행은 경고로 남깁니다.
  제438회 파일의 누적 블록(119회)과 23개 회기 합계가 일치하는 것을 확인했습니다.
- **저장**: `attendance_files`, `attendance_records`(파일 × 위원회 × 의원). 이미 파싱한 파일은 건너뜁니다.
- **내보내기**: `export_json.py` → `web/data/attendance.json`(의원별 합계, 이름 미매칭·동명이인 목록).
  동명이인(현재 박지원 2명)은 출결 자료에 구분 정보가 없어 집계에서 뺍니다.
- **집계** (`web/lib/attendance.mjs`): 출석률 = 출석 ÷ 회의일수. 자료 없음/표본 부족 의원을 따로 세고,
  기준 회기·월과 공개일을 화면에 표시합니다. 회기·월 종료 후 1~2개월 늦게 공개됩니다.

## 회의록 발언 수집 — 이슈 #43

회의록(발언)을 발언 단위로 정규화해 의원별 발언 기록을 만듭니다. 3축 주제 프로파일
(대표발의 법안 · 주최 세미나 · 발언)의 세 번째 축 재료입니다.

- **출처**: 열린국회정보 Open API의 회의록 오퍼레이션은 **발언 텍스트를 주지 않습니다.**
  명세서(xlsx, 2026-12-06 확인)를 보면 본회의 회의록 `nzbyfwhwaoanttzje`는 회의 1건이 안건 행으로
  오고 필드는 회의번호·회의명·회의종류·대수·회의일자·안건명·영상/회의록/PDF 링크·회의ID뿐입니다
  (요청제한 200,000회/일, pSize 최대 1,000). 그래서 목록과 원문을 국회 회의록 사이트
  (`record.assembly.go.kr`)에서 받습니다. **Open API 할당량(개발계정 월 10,000회)을 쓰지 않습니다.**
- **수집** (`fetch_speeches.py`): 회의록 트리(회기 → 위원회 → 회의)에서 회의 목록을 받고
  (`/mnts/async/sess.do`, `/mnts/async/cmit.do`), 회의록 뷰어 HTML(`/viewer/minutes/xml.do?id=…`)을
  파싱해 발언자 블록(`div[id^=spk_]`, `data-name`·`data-pos`)과 그 본문(`span.spk_sub`)을 읽습니다.
  안건 제목은 본문의 `p.tit_sm.angun > a[id^=item]`에서 가져오고, 발언 본문은 다음 발언자·안건
  제목·시각 표시 전에서 자릅니다(안 그러면 다음 안건 제목이 앞 발언에 붙습니다).
- **저장**: `speeches`(발언 원문 포함) · `speech_meetings`(회의 단위 요약). 의원 매칭은 **이름 기반**이며
  동명이인(현재 박지원 2명)은 매칭하지 않습니다 — 출결·표결과 같은 규칙입니다. 장관·전문위원 등
  비의원 발언은 `mona_cd`가 비어 집계에서 빠집니다.
- **규모**: 최근 12개월 908회의 · 발언 약 70만 건 · 원문 약 85백만 자(UTF-8 약 210MB)로 추정·실측했습니다
  (표본 34회의 평균 98.9천 자/회의, 805발언/회의). 그래서 **원문을 배포 산출물에 넣지 않습니다.**
  원문은 R2의 `bills.db`에만 두고, 배포 파일에는 집계만 넣습니다.
- **기간 창·상한**: `SPEECH_WINDOW_DAYS`(기본 182일 — 첫 실행 14일로 CI 소요 시간을 잰 뒤 넓힘), `SPEECH_MAX_MEETINGS`(기본 40/실행),
  `SPEECH_MAX_SECONDS`(기본 900). 이미 받은 회의는 `speech_meetings`로 건너뛰므로 매일 조금씩 채워집니다.
  `SKIP_SPEECH_COLLECT=1`로 끌 수 있고, 수집이 실패해도 파이프라인은 계속됩니다.
- **내보내기**: `export_json.py` → `web/data/speech-stats.json`(의원별 발언 건수·글자 수·위원회 분포)과
  `web/public/data/speeches/{mona_cd}.json`(최근 회의 목록·회의록 링크). 발언 원문은 들어가지 않습니다.
- **주제 태깅**: 분류기 `web/lib/topicTags.mjs`가 main에 들어온 뒤 붙입니다. 지금은 태깅하지 않고
  원문·메타만 저장합니다(같은 분류기를 두 벌 만들지 않기 위해서).
- **한계**: 회의록 공개는 회의 후 수 주 걸리고, 서면발언·영상회의록은 빠집니다. 위원장·의장의 진행 발언도
  한 건으로 세므로 건수만으로 발언량을 재면 과대평가됩니다(글자 수를 함께 냅니다).

### 원문 보관 정책과 `bills.db` 크기 (R2 업로드 300 MiB)

R2 업로드 단계(`wrangler r2 object put`)는 **300 MiB를 넘는 파일을 거부합니다**. 2026-12-07
정기 실행에서 `bills.db`가 309 MiB가 되어 `Upload DB to R2`가 실패한 뒤(파이프라인 run 47713645938),
코드 차원의 보관·크기 예산(`speech_topics.enforce_size_budget()`)에 더해 `.github/workflows/daily-pipeline.yml`과
`build-and-deploy.yml`을 **`bills.db.gz` 압축 업로드·다운로드**(PR #92)로 전환해 182일 보관 및 자동 원문 복구가 활성화되어 있습니다.

**보관 정책은 워크플로의 업로드 방식에 따라 두 갈래입니다** (`speech_topics.retention_policy()`).

| 모드 | 판별 | 보관 기간 | 크기 초과 시 |
| --- | --- | --- | --- |
| 평문 | 워크플로가 `bills.db`를 그대로 올림 | `KEEP_DAYS_PLAIN` **30일** | `HARD_LIMIT_BYTES`(285 MiB) 넘을 때만 강제 삭제 |
| gzip | 워크플로가 `bills.db.gz`를 올리거나 `bills.db`를 gzip으로 압축 | `KEEP_DAYS_GZIP` **182일**(수집 창과 같음) | **지우지 않음**(업로드 파일은 5배 이상 작음) |

- **gzip 모드 판별** (`speech_topics.detect_gzip_upload()`): `.github/workflows/daily-pipeline.yml`에서
  `r2 object put … bills.db.gz` 또는 `gzip … bills.db` 줄을 찾습니다. 정규식이라 오탐이 있을 수 있지만,
  오탐은 "gzip 모드"로 기울 뿐이라 원문을 **덜** 지웁니다 — 실제 업로드가 평문이면 Wrangler 300 MiB
  상한에서 단계가 실패하며 로그에 드러납니다(데이터 삭제 없음). 미탐은 원문을 지우는 쪽이므로
  신호가 하나라도 보이면 gzip으로 봅니다. `SPEECH_STORAGE_MODE=gzip|plain` 환경변수로 강제할 수 있습니다.
- **무엇을 남기나**: 사이트는 발언의 건수·글자 수·주제·의원·회의·날짜만 씁니다. 원문(全文)은
  `web/lib/topicTags.mjs`로 주제를 뽑을 때 말고는 쓰이지 않습니다.
- **순서**: ① 아직 분류하지 않은 발언의 주제를 `speech_topics`(발언별 주제 JSON)에 저장
  (`web/scripts/classify-speeches.mjs`, 웹과 같은 분류기) → ② 보관 기간이 지난 발언의
  `speeches.body`와 `speeches.agenda_title`을 `NULL`로 변경 → ③ `VACUUM`으로 빈 페이지 회수.
  달력 기준(최근 20개 회의)만 안건명을 보여 주므로 기간 지난 안건명은 화면에 쓰이지 않습니다.
- **남기는 컬럼**: `mnts_id`·`speech_no`·`mona_cd`·`hg_nm`·`poly_nm`·`position`·`committee`·
  `subcommittee`·`conf_dt`·`agenda_no`·`chars` + `speech_topics.topics`. `/members/[id]`
  발언 축과 `/stats`는 이 컬럼만 씁니다.
- **호출 지점**: 수집 직후 `fetch_speeches.py`가 주제 저장·기간 지난 원문 삭제를 하고
  (`SKIP_SPEECH_DIET=1`로 끔), 업로드 직전에 항상 도는 `migrate_to_duckdb.py`가
  `speech_topics.enforce_size_budget()`으로 같은 정책을 적용하고 `VACUUM`합니다. 보관 기간은
  두 곳 모두 `retention_policy()` 한 곳에서 정합니다(`SPEECH_BODY_KEEP_DAYS`로 수동 지정 가능).
  `SKIP_DB_DIET=1`로 끕니다.
- **원문 복구(backfill)**: 2026-12-07 과잉 삭제로 모든 발언 본문이 NULL이 되었습니다.
  gzip 모드에서만 `fetch_speeches.py`가 수집 기간(182일) 안에서 `body IS NULL`인 회의를
  최신순으로 찾아 회의록에서 **다시 받아 `body`·`agenda_title`을 채웁니다**. 기존 파서
  (`parse_minutes`)를 그대로 쓰고, 한 실행에 `SPEECH_BACKFILL_MAX_MEETINGS`(기본 **60**)
  회의까지만 처리한 뒤 남은 회의 수를 로그로 남깁니다(실측 회의당 약 4초 → 60회의 ≈ 4분).
  이미 본문이 있는 행은 건드리지 않아 여러 번 돌려도 같은 일을 하지 않으며(멱등), 발화자 이름이
  저장된 `hg_nm`과 다르면 건너뜁니다. 평문 모드에서는 30일 정책이 다시 지우므로 아예 하지 않습니다
  (`SPEECH_SKIP_BACKFILL=1`로 끌 수 있습니다).
- **지어지는 것과 잃는 것**: 평문 모드에서 기간이 지난 발언의 **원문과 안건명**을 잃습니다.
  그 원문으로 주제를 다시 뽑으려면 회의록을 다시 받아야 합니다(주제 값 자체는 `speech_topics`에 남습니다).
  건수·글자 수·의원·회의·날짜는 그대로라 화면 숫자는 바뀌지 않습니다.
- **점검**: `verify_db.py`가 매번 `bills.db` 크기와 테이블별 점유(`dbstat`)를 찍고,
  현재 보관 모드(gzip/평문)와 gzip 파일 크기가 상한과 무관함을 함께 보여 줍니다.
  `python speech_topics.py --report-only`로 같은 표를 따로 볼 수 있습니다.
- **실측(2026-12-07, 실제 수집 데이터 16,858발언·40회의 표본)**: 파일 10.03 → 5.29 MiB,
  `speeches` 7.39 → 2.18 MiB(행당 460B → 136B), `speech_topics` +0.36 MiB. 같은 비율을
  현재 파이프라인 규모(발언 156,598건)에 대면 원문 관련 약 **-48 MiB**(+주제 테이블 약 4 MiB).

## RSS 피드·북마크 — 이슈 #4

새 법안·표결을 구독하고, 관심 의원·키워드를 브라우저에 저장해 모아 봅니다.

- **`/feed.xml`**: `npm run build`가 `next build` 뒤에 `web/scripts/build-feed.mjs`를 실행해
  `web/out/feed.xml`을 만듭니다. route handler 대신 post-build 스크립트라 `output: "export"`에서도
  파일 생성이 보장됩니다.
  - 입력: `web/data/bills.json`(필수) + `web/data/votes.json`(없으면 법안만으로 폴백).
  - 최근 50건, 날짜 내림차순. 법안은 `[법안] {bill_name}`·`/bills/{bill_id}/`·`propose_date`·`committee`,
    표결은 `[표결] {bill_name}`·`/votes/{bill_id}/`·`찬성 N · 반대 N · 기권 N · 불참 N`·`proc_dt`.
  - 채널 `lastBuildDate`는 `bills.json`의 최신 `created_at`(KST). XML 특수문자(`& < > " '`)는 모두 이스케이프합니다.
  - 모든 페이지 `<head>`에 `<link rel="alternate" type="application/rss+xml">`가 들어가고,
    푸터에 RSS 링크가 있습니다.
- **Content-Type**: `web/public/_headers`가 `/feed.xml`을 `application/rss+xml; charset=utf-8`로 서빙합니다
  (Workers가 `out/_headers`를 읽음).
- **북마크**(`/bookmarks`): 서버·로그인 없이 `localStorage` 키 `op.bookmarks.v1`만 씁니다.
  - 저장: 의원 상세의 “관심 의원”, 법안 목록의 “이 검색어 저장”, 법안 목록·상세의 태그(키워드).
  - 정적 export라 첫 렌더에는 `localStorage`를 읽지 않고(빈 상태), `useEffect` 뒤에 읽습니다.
    변경은 커스텀 이벤트(`op:bookmarks-changed`)와 `storage` 이벤트로 헤더 배지까지 즉시 전파됩니다.
  - 키워드 목록은 태그·제목·한 줄 요약 부분 일치로 최신 법안을 걸러 냅니다(최대 50건 표시).

## 요약 스키마 (확정)

`summarize_bill.py`의 `BillSummary`와 `summary_lint.py`가 형식을 강제합니다.

| 필드 | 내용 | 제약 |
| --- | --- | --- |
| `one_line_summary` | 핵심 취지 1문장 | 150자 이내 |
| `key_points` | 주요 변경·도입 사항 | 정확히 3개, 각 100자 이내 |
| `stakeholder_impact.citizens` | 시민의 권리·의무·혜택 | 1문장, 120자 이내 |
| `stakeholder_impact.industry` | 산업·기업의 지원·규제 | 1문장, 120자 이내 |
| `issues_and_debates` | 주요 쟁점·찬반 논점 | 200자 이내 |
| `tags` | 키워드 태그 | 3~5개 |

린터 hard 규칙: 빈 필드, 나열식 서술, 150자 초과 한 줄, 메타 발언, `key_points` 개수 불일치, 길이 초과.
평가성 수식어는 warn, 대화체 접두어는 자동 수정합니다.

### 모델

| 모델 | 속도 | 토큰/건 | 비고 |
| --- | --- | --- | --- |
| `nvidia/nemotron-3.5-bolt-e4b` | **6.7초** | **2,016** | 백필 기본 모델 |
| `nvidia/nemotron-3.5-lightning-30b-a3b` | 33.2초 | 7,805 | 기존 |
| `google/gemma-4-31b-it` | 101.5초 | 2,019 | |
| `minimaxai/minimax-m3.1-flash` | 91.6초 | 2,327 | |
| `z-ai/glm-5.3-flash` | 165.4초 | 6,817 | |

동일 3건·동일 프롬프트 기준입니다. `bench_models.py`로 재측정할 수 있습니다.

### 백필

```bash
python backfill.py collect          # 22대 전체 목록 (21,138건)
python backfill.py status           # 진행 상태
python backfill.py run --workers 8  # pending 처리
python backfill.py retry-failed     # 실패 건 재시도
```

진행 상태는 `bill_backlog`(pending/summarized/failed)에 남고, 완료본만 `analyzed_bills`에 저장됩니다.
중단 후 다시 실행하면 pending부터 이어서 처리합니다.

NIM 무료 티어는 분당 요청 수를 넘기면 429를 반환합니다. `summarize_bill.py`가
전역 레이트리미터와 지수 백오프로 이를 흡수하고, 429가 연속되면 실행을 멈춥니다.

| 환경변수 | 기본값 | 설명 |
| --- | --- | --- |
| `NVIDIA_RPM` | 40 | 전체 요청 속도 상한 (workers와 무관) |
| `NVIDIA_API_ATTEMPTS` | 6 | 429·일시 오류 재시도 횟수 |
| `NVIDIA_RETRY_MAX` | 60 | 429 백오프 상한(초) |
| `NVIDIA_RATE_LIMIT_ABORT` | 15 | 429 연속 발생 시 중단 기준 |

## 검색 최적화 · 수동 관리 데이터 기준

- **경량 검색 및 버킷 상세** (`web/scripts/build-bill-index.mjs`, `web/lib/billPartition.mjs`):
  - 전역 검색(`Cmd/Ctrl+K`)·홈 필터는 요약·태그를 뺀 경량 인덱스 `bills-index-lite.json`(v3)을 우선 불러오고,
    필요 시 `bills-index.json`(v2)으로 점진 보강합니다. `budget-index.json`으로 `/budget` 예산·결산 안건도 검색합니다.
  - 동적 법안 상세(`/bills/view/?id=...`)는 FNV-1a 64개 해시 버킷(`public/data/bills/buckets/<0..63>.json`)에서
    단일 요청으로 로드합니다.
- **정적 사이트맵** (`web/lib/seoRoutes.mjs`, `web/scripts/build-seo.mjs`): `/budget/`, `/seminars/`, `/sessions/`를 포함한 11개 최상위 탭과 정적 법안·표결·의원 경로를 `sitemap.xml`에 반영합니다.
- **수동·참고 데이터 기준**:
  - `web/data/trials.json`(수사·재판 현황): 기준일 `2026-11-30` (신규 선고·기소 반영 시 수동 점검·갱신 필요)
  - `web/data/member-profiles.json`(당선 전 경력·고등교육 학력): 총 321명 중 경력 321명, 학력 319명 수록(승계 비례대표 등 선관위·열린국회정보 학력 미공개 2명 제외)

## 원칙

- 요약은 원문(제안이유·주요내용)에 근거하며 평가·점수를 만들지 않습니다.
- 모든 법안에 국회 의안정보시스템 원문 링크를 제공합니다.
- AI 요약은 보조 자료이며, 최종 판단은 원문 확인을 전제로 합니다.

## 참고

- 국회 Open API: https://open.assembly.go.kr
- 의안정보시스템: https://likms.assembly.go.kr

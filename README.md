# OpenParliament — 국회 법안 브리프

국회에 발의된 법안을 수집·요약해 공개하는 의정 모니터링 프로젝트입니다.
Python 파이프라인이 데이터를 만들고, Next.js가 정적 페이지로 렌더링합니다.

## 구조

```
open-parliament/
├─ fetch_bills.py        국회 Open API 수집 + 의안 원문(HWP) 텍스트 추출
├─ summarize_bill.py     NVIDIA NIM 구조화 요약
├─ db.py                 SQLite(bills.db) 저장/조회
├─ app.py                Streamlit 관리자 화면 (로컬 검수용)
├─ main.py               CLI 파이프라인 (수집 → 요약 출력)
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

## 데이터 흐름

```
국회 Open API → 원문 텍스트 → NIM 요약 → SQLite → bills.json → Next.js SSG
```

## 의원·표결 데이터 (CKCZ-53)

`fetch_votes.py`가 같은 열린국회정보 API에서 의원·표결 데이터를 수집합니다.

| 서비스 코드 | 내용 | 필수 파라미터 |
| --- | --- | --- |
| `nwvrqwxyaytdsfvhu` | 국회의원 정보 (현역 299명) | - |
| `nzmimeepazxkubdpn` | 발의법률안 (`PROC_RESULT=원안가결/수정가결` 필터) | `AGE` |
| `nojepdqqaweusdfbi` | 의원별 본회의 표결 | `BILL_ID` + `AGE` |

SQLite 스키마 (`db.py`의 `init_vote_tables`):

- `members` — 의원 (`mona_cd` PK, 이름·정당·선거구·위원회·선수 등)
- `member_history` — 의원 변동 이력 (수집 시 정당·위원회·선거구 등 변경 감지 → old/new 기록).
  임기 중 사보임·탈당은 `members`가 최신값으로 갱신되고 이력이 남음. 과거 표결의 정당 귀속은
  `member_votes.poly_nm`(표결 당시 값)이 보존.
- `votes` — 표결 의안 (`bill_id` PK, 처리결과·처리일 + 찬성/반대/기권/불참 집계)
- `member_votes` — 의원별 표결 (`bill_id`+`mona_cd` PK, `result_vote`)

**불참 vs 미투표 규칙**: 표결 API는 매 의안마다 현역 의원 전원을 행으로 반환하며
`RESULT_VOTE_MOD`가 `찬성/반대/기권/불참` 중 하나로 명시됩니다. 별도 추정이 필요 없습니다.

실행: `uv run python fetch_votes.py` (의원 10명 + 최근 가결 의안 5건 스파이크)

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

## 원칙

- 요약은 원문(제안이유·주요내용)에 근거하며 평가·점수를 만들지 않습니다.
- 모든 법안에 국회 의안정보시스템 원문 링크를 제공합니다.
- AI 요약은 보조 자료이며, 최종 판단은 원문 확인을 전제로 합니다.

## 참고

- 국회 Open API: https://open.assembly.go.kr
- 의안정보시스템: https://likms.assembly.go.kr

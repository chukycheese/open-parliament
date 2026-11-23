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

## 원칙

- 요약은 원문(제안이유·주요내용)에 근거하며 평가·점수를 만들지 않습니다.
- 모든 법안에 국회 의안정보시스템 원문 링크를 제공합니다.
- AI 요약은 보조 자료이며, 최종 판단은 원문 확인을 전제로 합니다.

## 참고

- 국회 Open API: https://open.assembly.go.kr
- 의안정보시스템: https://likms.assembly.go.kr

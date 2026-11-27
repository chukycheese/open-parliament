# CKCZ-70: 의원 인적사항 정합성 통일 — 비교 리포트

## 조사 대상
- 현역 API (nwvrqwxyaytdsfvhu): 299명
- FORMER_SERVICE (nfzegpkvaclgtscxt): 22명 (이탈 의원)
- DEPARTED_INFO_API (npffdutiapkzbfyvr): 22명 (이탈 의원 인적사항)

## 1. 현역 299명 내부 정합성
- POLY_NM 비어있음: 0건
- REELE_GBN_NM 비어있음: 0건
- ELECT_GBN_NM 이상값: 0건
- ORIG_NM 비어있음: 0건
- **결론: 현역 299명 내부 정합성 이상 없음**

## 2. 이탈 22명: FORMER_SERVICE vs DEPARTED_INFO_API 비교

### 불일치 발견 (22명 중 22명)
| 필드 | FORMER_SERVICE | DEPARTED_INFO_API | 원인 |
|---|---|---|---|
| REELE_GBN_NM | (빈값) | 초선/재선/3선 등 | FORMER_SERVICE가 REELE_GBN_NM을 제공하지 않음 |
| POLY_NM | 6명에서 다름 | 정당명 다름 | 정당 이탈 후 변경 (더불어민주연합→더불어민주당, 국민의미래→국민의힘) |

### POLY_NM 불일치 6명
| 이름 | FORMER_SERVICE | DEPARTED_INFO_API |
|---|---|---|
| 강유정 | 더불어민주연합 | 더불어민주당 |
| 김상욱 | 국민의힘 | 더불어민주당 |
| 위성락 | 더불어민주연합 | 더불어민주당 |
| 인요한 | 국민의미래 | 국민의힘 |
| 임광현 | 더불어민주연합 | 더불어민주당 |
| 정을호 | 더불어민주연합 | 더불어민주당 |

### 해석
- **REELE_GBN_NM**: FORMER_SERVICE가 이 필드를 제공하지 않음. DEPARTED_INFO_API를 canonical source로 사용.
- **POLY_NM**: FORMER_SERVICE는 이탈 시점의 정당(더불어민주연합, 국민의미래), DEPARTED_INFO_API는 현재/역사적 정당(더불어민주당, 국민의힘). 이탈 후 정당 변경으로 인한 차이.

## 3. 권장 사항
1. **REELE_GBN_NM**: DEPARTED_INFO_API를 canonical source로 사용 (FORMER_SERVICE에 없음)
2. **POLY_NM**: 이탈 의원의 정당은 이탈 시점 기준(FORMER_SERVICE/PROFILE_SJ)을 사용. DEPARTED_INFO_API의 POLY_NM은 현재 정당일 수 있음.
3. **통일 원칙**: 현역 의원은 현역 API, 이탈 의원은 FORMER_SERVICE(PROFILE_SJ)를 canonical source로 사용. DEPARTED_INFO_API는 ENG_NM·사진 보강용으로만 사용.

## 결론
- 현역 299명: 내부 정합성 이상 없음
- 이탈 22명: 6명의 정당명이 이탈 시점과 현재 간 차이 (예상된 차이, 버그 아님)
- REELE_GBN_NM은 DEPARTED_INFO_API에서만 제공됨 (FORMER_SERVICE 미제공)
- DB에 저장된 이탈 의원 데이터는 이탈 시점 기준 정당명을 사용 중 (정상)
EOF
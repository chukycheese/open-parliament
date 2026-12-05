/**
 * 주제 분류기 — 세미나 제목과 법안 제목에 같은 기준을 적용한다.
 *
 * 국회가 공개하는 세미나 일정에는 주제 분류 필드가 없다. 그래서 제목의
 * 한국어 키워드로 주제를 붙인다. 이 분류는 **키워드 휴리스틱**이라
 * 다른 표현으로 적힌 법안·세미나는 잡히지 않을 수 있고, 경계가 겹치는
 * 주제(예: 돌봄 → 복지·연금 / 저출생·보육)는 한 항목에 여러 주제가 붙는다.
 * 화면에서는 이 한계를 항상 함께 보여 준다.
 *
 * - 한 항목에 최대 MAX_TOPICS개 주제까지 붙인다(키워드 적중 수가 많은 순).
 * - 어떤 키워드도 맞지 않으면 OTHER_TOPIC(기타) 하나만 붙인다. 숨기지 않는다.
 */

export const MAX_TOPICS = 3;

export const TOPICS = [
  {
    id: "ai-digital",
    label: "AI·디지털",
    keywords: [
      "인공지능", "AI", "생성형", "디지털", "데이터", "데이터센터", "플랫폼",
      "반도체", "소프트웨어", "정보통신", "ICT", "사이버", "알고리즘", "클라우드",
      "메타버스", "로봇", "통신", "인터넷", "온라인", "전자정부", "개인정보",
      "정보보호", "빅데이터", "디지털전환", "스마트",
    ],
  },
  {
    id: "housing",
    label: "부동산·주거",
    keywords: [
      "주거", "주택", "부동산", "재개발", "재건축", "임대", "전세", "월세",
      "청약", "공공주택", "토지", "도시재생", "집값", "주택공급", "관리비",
      "주거환경", "주거비", "그린리모델링", "빈집", "주거복지", "정비사업", "공사비",
    ],
  },
  {
    id: "economy-industry",
    label: "경제·산업",
    keywords: [
      "경제", "산업", "기업", "중소기업", "소상공인", "벤처", "스타트업", "창업",
      "수출", "공정거래", "상생", "규제", "특구", "공공기관", "경쟁력",
      "이노비즈", "산단", "첨단산업", "공급망", "핵심광물", "제조업", "자영업",
      "프랜차이즈", "가맹", "유통", "소비자", "민영화", "국가전략", "투자유치",
      // '통상'은 '통상적으로' 같은 부사로도 쓰여 뺐다.
      "통상교섭", "통상정책", "통상협상", "통상마찰", "통상분쟁",
      "일감몰아주기", "하도급", "납품단가", "재벌", "대기업",
    ],
  },
  {
    id: "labor",
    label: "노동",
    keywords: [
      "노동", "근로", "일자리", "고용", "임금", "최저임금", "노동자", "산업재해",
      "산재", "산업안전", "안전보건", "비정규직", "플랫폼노동", "직장", "해고",
      "노조", "근로시간", "퇴직", "프리랜서", "특수고용", "이주노동", "외국인노동",
      "직업훈련", "고용보험", "실업", "일하는", "근로자", "임금체불", "직장인",
      "아르바이트", "근로기준",
    ],
  },
  {
    id: "health",
    label: "의료·보건",
    keywords: [
      "의료", "보건", "병원", "간호", "환자", "건강", "질환", "백신", "감염",
      "정신건강", "의약품", "헬스케어", "응급", "치매", "암", "수술", "진료",
      "약사", "희귀질환", "공공의료", "필수의료", "건강보험", "신약",
      // '의사'는 발언에서 '뜻·의향'이나 '의사일정·의사진행'으로 훨씬 자주 쓰인다
      // (50자 이상 발언 346건 중 의료 맥락 33건). 진료 맥락이 분명한 형태만 남긴다.
      "의사협회", "의사과학자", "전공의", "주치의", "의료인",
      "당뇨", "비만", "의료기기", "재활", "의료분쟁", "구강", "치과", "요양병원",
    ],
  },
  {
    id: "education",
    label: "교육",
    keywords: [
      "교육", "학교", "대학", "교사", "교원", "학생", "입시", "유아교육", "장학",
      "평생교육", "직업교육", "학부모", "교과", "수능", "사교육", "등록금",
      "학원", "특수교육", "교육청", "교실", "학생인권", "인재", "학습", "교육과정",
      "아카데미", "공교육", "초등", "중등",
    ],
  },
  {
    id: "childcare",
    label: "저출생·보육",
    keywords: [
      "저출생", "출산", "보육", "육아", "어린이집", "유보통합", "양육", "임신",
      "난임", "아이돌봄", "아동수당", "유아", "영아", "출생", "보호출산",
      // '가족'은 '가족 간 관계' 같은 일반 용법으로도 자주 쓰여 구체 형태만 남겼다.
      "한부모가족", "다문화가족", "가족정책", "가족돌봄", "가족지원", "건강가정",
      "위탁가정", "입양", "청년주거", "신혼부부", "다자녀", "한부모", "미혼",
      "결혼", "인구감소", "인구정책", "저출산", "초등돌봄",
    ],
  },
  {
    id: "environment",
    label: "환경·기후",
    keywords: [
      // '환경'·'생태'·'대기' 같은 일반명사는 뺐다. '근무환경'·'교육환경'·'자본시장
      // 생태계'·'대기업' 안에서 걸려 다른 주제를 불렀다(2026-12-05 실측). 대신
      // 실제로 환경 정책을 가리키는 구체 명사만 남긴다.
      "기후", "탄소", "온실가스", "미세먼지", "폐기물", "재활용",
      "생물다양성", "녹색", "탈탄소", "오염", "하천", "환경영향",
      "탄소중립", "기후위기", "물환경", "해양오염", "플라스틱", "COP", "순환경제",
      "해양", "자원순환", "친환경", "환경보건", "유전자변형", "생물체",
      "환경부", "환경청", "환경오염", "환경보호", "환경보전", "환경규제",
      "환경정책", "환경법", "환경기준", "환경교육", "환경단체", "환경문제",
      "환경피해", "환경훼손", "환경파괴", "환경개선", "환경복원", "환경분쟁",
      "자연환경", "생태환경", "생태복원", "생태보전", "생태축", "생태독성",
      "대기오염", "대기환경", "대기질",
    ],
  },
  {
    id: "energy",
    label: "에너지",
    keywords: [
      "에너지", "전력", "원전", "원자력", "재생에너지", "태양광", "풍력",
      "전기요금", "수소", "석유", "송전", "핵발전",
      "에너지전환", "LNG", "전력망", "에너지요금", "전기차충전", "발전소", "발전사업", "발전원",
    ],
  },
  {
    id: "finance-tax",
    label: "금융·세제",
    keywords: [
      "금융", "세제", "조세", "세금", "예산", "재정", "은행", "증권", "자본시장",
      "보험업", "실손보험", "자동차보험", "보험사기", "대출", "가상자산", "코인", "상속세", "증여세", "부가세",
      // '투자'는 'r&d 투자'·'지역재투자'까지 걸려 뺐다.
      "투자자", "투자심사", "투자보호", "투자은행", "외국인투자",
      "회계", "핀테크", "금투세", "국세", "지방세", "재정지출", "조세지출",
      "금리", "환율", "주식", "신용", "채권", "금융투자", "디지털자산", "지식재산", "특허",
    ],
  },
  {
    id: "safety",
    label: "안전·재난",
    keywords: [
      "재난", "재해", "화재", "소방", "지진", "홍수", "폭염", "태풍", "감염병",
      "위기관리", "안전관리", "시설안전", "생활안전", "붕괴", "안전기준",
      "위험물", "구급", "안전사고", "중대재해", "안전점검",
      // '구조'는 '구조적 불평등'·'기업지배구조'에서 걸려 뺐다.
      "구조대", "인명구조", "구조구급", "구조장비", "구조활동",
    ],
  },
  {
    id: "foreign-security",
    label: "외교·안보",
    keywords: [
      // '안보'·'국제'·'해외'는 일반명사라 '산업안보'·'국제학술세미나'에도 걸렸다.
      // 문맥이 분명한 형태만 남긴다.
      "외교", "국방", "북한", "한반도", "통일", "한미", "미중", "전쟁",
      "군사", "병역", "평화", "남북", "동맹", "핵무기", "우크라이나",
      // '중국'·'일본'은 국가 이름만으로 외교·안보를 부르기 어려워 뺐다('중국에 가서도 접속').
      "대북", "주한미군", "국경", "이민정책", "재외국민", "ODA",
      "전작권", "전시작전권", "방산", "보훈", "국립묘지", "참전",
      "무기체계", "방위사업", "방사청",
      "개발협력", "인도적", "국제기구", "수교", "관세", "무역협정",
      "국가안보", "안보위협", "안보전략", "안보정책", "안보체계", "안보공백",
      "국제관계", "국제질서", "국제사회", "국제법", "국제협력",
    ],
  },
  {
    id: "rights-justice",
    label: "인권·법사",
    keywords: [
      "인권", "차별", "사법", "재판", "검찰", "형법", "성폭력", "장애인", "난민",
      "이민", "다문화", "시민권", "표현의자유", "아동학대", "가정폭력",
      "디지털성범죄", "교정", "피해자", "법조", "사면", "헌법", "민사", "소송",
      "법률구조", "공익신고", "역사왜곡", "민주화", "5·18", "언론", "성평등",
      "성주류", "혐오", "경찰", "수사", "소년법", "가석방", "성범죄", "디지털성폭력",
    ],
  },
  {
    id: "transport",
    label: "교통·SOC",
    keywords: [
      "교통", "철도", "버스", "지하철", "공항", "항공", "물류", "SOC",
      "자율주행", "전기차", "충전기", "국토", "주차", "택시", "해운", "항만",
      "드론", "고속도로", "대중교통", "보행", "자전거", "GTX", "모빌리티", "선박",
      "조선", "우주항공", "항공우주",
      // '도로'는 '정도로'·'고도로' 안에서 걸려 뺐다.
      "도로공사", "도로교통", "도로망", "도로시설", "도로법", "국도",
    ],
  },
  {
    id: "agri-fishery",
    label: "농림·수산",
    keywords: [
      "농업", "농식품", "쌀", "축산", "수산", "어업", "농촌", "임업", "산림",
      "식품", "먹거리", "농가", "원산지", "농지", "가축", "수산물",
      "식량안보", "귀농", "농어촌", "양봉", "종자", "농민", "수입개방",
      // '어민'은 '더불어민주당' 안에서, '양식'은 '문서 양식'에서 걸렸다.
      "어민 소득", "어촌", "수산업", "어업인", "양식업", "양식장", "수산양식",
    ],
  },
  {
    id: "culture-sports",
    label: "문화·체육",
    keywords: [
      "문화", "예술", "콘텐츠", "공연", "영화", "관광", "체육", "스포츠", "방송",
      "미디어", "게임", "출판", "도서관", "웹툰", "저작권", "박물관", "K-컬처",
      "문화유산", "아티스트", "선수", "체육시설", "역사", "고전", "한글", "축제",
      "독립운동", "근현대사", "마사회", "경마",
      "만화", "웹드라마", "OTT", "공연예술", "예술인",
    ],
  },
  {
    id: "welfare-pension",
    label: "복지·연금",
    keywords: [
      "복지", "연금", "국민연금", "기초연금", "사회보장", "돌봄", "기초생활",
      "소득보장", "노인", "고령", "사회서비스", "노후", "장기요양",
      // '자립'은 '에너지 자립도시'에서도 걸려 구체 형태만 남겼다.
      "자립지원", "자립준비청년", "자립생활", "경제적 자립",
      "복지사각지대", "긴급복지", "청년수당", "기초생활보장", "기본소득", "사회안전망",
      "통합돌봄", "장애인연금", "아동복지", "모자보건",
    ],
  },
];

export const OTHER_TOPIC = { id: "other", label: "기타", keywords: [] };

export const TOPIC_BY_ID = new Map(
  [...TOPICS, OTHER_TOPIC].map((topic) => [topic.id, topic]),
);

/** 화면에서 쓰는 고정 순서 (기타는 항상 마지막). */
export const TOPIC_ORDER = [...TOPICS.map((topic) => topic.id), OTHER_TOPIC.id];

export function topicLabel(id) {
  return TOPIC_BY_ID.get(id)?.label ?? OTHER_TOPIC.label;
}

/** 비교·차트에서 같은 주제가 같은 색을 갖도록 하는 고정 팔레트. */
export const TOPIC_COLORS = {
  "ai-digital": "#2563eb",
  housing: "#b45309",
  labor: "#dc2626",
  health: "#0f766e",
  education: "#7c3aed",
  childcare: "#db2777",
  environment: "#15803d",
  energy: "#ca8a04",
  "economy-industry": "#0d9488",
  "finance-tax": "#475569",
  safety: "#ea580c",
  "foreign-security": "#1e3a8a",
  "rights-justice": "#6d28d9",
  transport: "#0891b2",
  "agri-fishery": "#4d7c0f",
  "culture-sports": "#be185d",
  "welfare-pension": "#0369a1",
  other: "#a8a29e",
};

// 한 글자 키워드나 흔한 조사가 붙은 키워드는 오분류를 만든다. 2자 이상만 쓴다.
// 두 글자라도 일반명사는 구체 명사로 바꿨다(위 주석 참고).
const MIN_KEYWORD_LENGTH = 2;

/**
 * 배제어 — 합성어 안의 조각이 키워드로 오인되는 경우를 매칭 전에 지운다.
 *
 * 실측(2026-12-05 세미나 2,629건·법안 21,650건·발언 표본)에서 확인된 것만 넣는다.
 * 지운 자리는 공백으로 바꿔 다른 키워드의 매칭을 막지 않는다. 예:
 * "더불어민주당 전국소상공인위원회" → " 전국소상공인위원회" (소상공인은 그대로 잡힌다).
 * 여기에 없는 새 합성어가 나오면 키워드 쪽을 문맥형으로 바꾸는 것이 먼저다.
 */
export const EXCLUSIONS = [
  // 정당 이름 — '더불어민주당'의 '어민'
  "더불어민주당", "더불어 민주당", "국민의힘", "조국혁신당", "개혁신당",
  "진보당", "정의당", "기본소득당", "사회민주당", "노동당", "녹색당",
  // 그 밖에 실측에서 확인된 합성어 (괄호는 걸리던 키워드)
  "재정비", // 재정
  "주식회사", // 주식
  "전세계", // 전세
  "노후화", // 노후
  "동물복지", // 복지
  "문화확산", "기업문화", "조직문화", "근무문화", "소비문화", "음주문화", // 문화
  "재해석", // 재해
  "전력지원체계", // 전력 — 국방 조달 용어(전투지원 체계)라 에너지가 아니다
  "성평등가족부", "여성가족부", // 가족·성평등 — 부처 이름은 주제 신호로 쓰지 않는다
  "명문화", // 문화 — '명문화하다'(법에 명시)'
  "승인권", // 인권 — '승인권'(승인할 권한)
  "첨단전력", "소해전력", // 전력 — 국방 조달 용어
  "식품의약품안전처", "식약처", // 식품·의약품 — 부처 이름
  "농림축산식품해양수산위원회", "농림축산식품해양수산부", // 해양 — 위원회 이름
];

function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const NORMALIZED_EXCLUSIONS = EXCLUSIONS.map(normalize).sort((a, b) => b.length - a.length);

/** 배제어를 지운 문자열을 돌려준다. */
function stripExclusions(haystack) {
  let text = haystack;
  for (const word of NORMALIZED_EXCLUSIONS) {
    if (text.includes(word)) text = text.split(word).join(" ");
  }
  return text;
}

// 라틴 문자만으로 된 키워드는 단어 경계를 요구한다. 한국어에는 경계가 없지만
// 라틴 문자에는 있어서, 경계를 안 보면 'AI'가 fair·air 안에서 걸린다.
const LATIN_ONLY = /^[a-z0-9][a-z0-9 .&+-]*$/;

function buildMatcher(keyword) {
  if (!LATIN_ONLY.test(keyword)) {
    return (text) => text.includes(keyword);
  }
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`);
  return (text) => pattern.test(text);
}

const COMPILED = [...TOPICS, OTHER_TOPIC]
  .map((topic) => ({
    id: topic.id,
    keywords: topic.keywords
      .map((keyword) => normalize(keyword))
      .filter((keyword) => keyword.length >= MIN_KEYWORD_LENGTH)
      .map((keyword) => ({ keyword, match: buildMatcher(keyword) })),
  }))
  .filter((topic) => topic.keywords.length > 0);

/**
 * 제목 하나를 주제 id 배열로 분류한다.
 * @param {string} text 세미나 제목 또는 법안명
 * @param {{maxTopics?: number}} [options]
 * @returns {string[]} 최대 maxTopics개. 분류 불가면 ["other"].
 */
export function classifyTopics(text, options = {}) {
  const maxTopics = options.maxTopics ?? MAX_TOPICS;
  const haystack = stripExclusions(normalize(text));
  if (!haystack.trim()) return [OTHER_TOPIC.id];

  const hits = [];
  for (const topic of COMPILED) {
    let count = 0;
    for (const { match } of topic.keywords) {
      if (match(haystack)) count += 1;
    }
    if (count > 0) hits.push({ id: topic.id, count });
  }
  if (hits.length === 0) return [OTHER_TOPIC.id];

  // 적중 키워드가 많은 주제 먼저, 같으면 TOPIC_ORDER 순서(안정 정렬).
  const order = new Map(TOPIC_ORDER.map((id, index) => [id, index]));
  hits.sort((a, b) => b.count - a.count || order.get(a.id) - order.get(b.id));
  return hits.slice(0, Math.max(1, maxTopics)).map((hit) => hit.id);
}

/**
 * 어떤 키워드가 걸려서 그 주제가 붙었는지 돌려준다(디버깅·오분류 검토용).
 * @param {string} text
 * @returns {Record<string, string[]>} {topicId: [matchedKeyword, ...]}
 */
export function explainTopics(text) {
  const haystack = stripExclusions(normalize(text));
  const hits = {};
  if (!haystack.trim()) return hits;
  for (const topic of COMPILED) {
    const matched = topic.keywords.filter(({ match }) => match(haystack)).map(({ keyword }) => keyword);
    if (matched.length) hits[topic.id] = matched;
  }
  return hits;
}

/** 여러 항목의 주제별 건수를 센다. 미분류(other)도 포함해 돌려준다. */
export function countTopics(items) {
  const counts = Object.fromEntries(TOPIC_ORDER.map((id) => [id, 0]));
  for (const item of items) {
    const topics = Array.isArray(item?.topics) && item.topics.length
      ? item.topics
      : [OTHER_TOPIC.id];
    for (const id of topics) {
      if (!(id in counts)) continue;
      counts[id] += 1;
    }
  }
  return counts;
}

/** 분류 커버리지: 전체·태깅·미분류 건수. 화면 한계 문구에 쓴다. */
export function taggingCoverage(items) {
  const total = items.length;
  let untagged = 0;
  for (const item of items) {
    const topics = item?.topics ?? [];
    if (topics.length === 0 || topics.every((id) => id === OTHER_TOPIC.id)) {
      untagged += 1;
    }
  }
  return { total, tagged: total - untagged, untagged };
}

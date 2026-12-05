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
      "수출", "통상", "공정거래", "상생", "규제", "특구", "공공기관", "경쟁력",
      "이노비즈", "산단", "첨단산업", "공급망", "핵심광물", "제조업", "자영업",
      "프랜차이즈", "가맹", "유통", "소비자", "민영화", "국가전략", "투자유치",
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
      "약사", "희귀질환", "의사", "공공의료", "필수의료", "건강보험", "신약",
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
      "난임", "아이돌봄", "아동수당", "가족", "유아", "영아", "출생", "보호출산",
      "위탁가정", "입양", "청년주거", "신혼부부", "다자녀", "한부모", "미혼",
      "결혼", "인구감소", "인구정책", "저출산", "초등돌봄",
    ],
  },
  {
    id: "environment",
    label: "환경·기후",
    keywords: [
      "환경", "기후", "탄소", "온실가스", "미세먼지", "대기", "폐기물", "재활용",
      "생물다양성", "녹색", "탈탄소", "오염", "하천", "생태", "환경영향",
      "탄소중립", "기후위기", "물환경", "해양오염", "플라스틱", "COP", "순환경제",
      "해양", "자원순환", "친환경", "환경보건", "유전자변형", "생물체",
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
      "보험업", "실손보험", "자동차보험", "보험사기", "대출", "가상자산", "코인", "투자", "상속세", "증여세", "부가세",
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
      "위험물", "구조", "구급", "안전사고", "중대재해", "안전점검",
    ],
  },
  {
    id: "foreign-security",
    label: "외교·안보",
    keywords: [
      "외교", "안보", "국방", "북한", "한반도", "통일", "한미", "미중", "전쟁",
      "군사", "병역", "평화", "남북", "국제", "동맹", "핵무기", "우크라이나",
      "중국", "일본", "대북", "주한미군", "국경", "이민정책", "재외국민", "ODA",
      "전작권", "전시작전권", "방산", "보훈", "국립묘지", "참전",
      "개발협력", "인도적", "국제기구", "수교", "관세", "무역협정", "해외",
    ],
  },
  {
    id: "rights-justice",
    label: "인권·법사",
    keywords: [
      "인권", "차별", "사법", "재판", "검찰", "형법", "성폭력", "장애인", "난민",
      "이민", "다문화", "시민권", "표현의자유", "아동학대", "가정폭력",
      "디지털성범죄", "교정", "피해자", "법조", "사면", "헌법", "민사", "소송",
      "법률구조", "공익신고", "역사왜곡", "민주화", "5·18", "언론", "표현", "성평등",
      "성주류", "혐오", "경찰", "수사", "소년법", "가석방", "성범죄", "디지털성폭력",
    ],
  },
  {
    id: "transport",
    label: "교통·SOC",
    keywords: [
      "교통", "철도", "도로", "버스", "지하철", "공항", "항공", "물류", "SOC",
      "자율주행", "전기차", "충전기", "국토", "주차", "택시", "해운", "항만",
      "드론", "고속도로", "대중교통", "보행", "자전거", "GTX", "모빌리티", "선박",
      "조선", "우주항공", "항공우주",
    ],
  },
  {
    id: "agri-fishery",
    label: "농림·수산",
    keywords: [
      "농업", "농식품", "쌀", "축산", "수산", "어업", "농촌", "임업", "산림",
      "식품", "먹거리", "농가", "양식", "원산지", "농지", "가축", "수산물",
      "식량안보", "귀농", "농어촌", "양봉", "종자", "농민", "어민", "수입개방",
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
      "소득보장", "자립", "노인", "고령", "사회서비스", "노후", "장기요양",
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
const MIN_KEYWORD_LENGTH = 2;

function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const COMPILED = [...TOPICS, OTHER_TOPIC]
  .map((topic) => ({
    id: topic.id,
    keywords: topic.keywords
      .map((keyword) => normalize(keyword))
      .filter((keyword) => keyword.length >= MIN_KEYWORD_LENGTH),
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
  const haystack = normalize(text);
  if (!haystack) return [OTHER_TOPIC.id];

  const hits = [];
  for (const topic of COMPILED) {
    let count = 0;
    for (const keyword of topic.keywords) {
      if (haystack.includes(keyword)) count += 1;
    }
    if (count > 0) hits.push({ id: topic.id, count });
  }
  if (hits.length === 0) return [OTHER_TOPIC.id];

  // 적중 키워드가 많은 주제 먼저, 같으면 TOPIC_ORDER 순서(안정 정렬).
  const order = new Map(TOPIC_ORDER.map((id, index) => [id, index]));
  hits.sort((a, b) => b.count - a.count || order.get(a.id) - order.get(b.id));
  return hits.slice(0, Math.max(1, maxTopics)).map((hit) => hit.id);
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

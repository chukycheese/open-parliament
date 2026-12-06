/**
 * 본회의 표결 목록 필터·페이지네이션 순수 함수.
 */
export const VOTE_PAGE_SIZE = 30;

/**
 * 공백으로 나눈 모든 토큰이 의안명·의안번호·처리결과·의결일에 포함되면 통과한다.
 */
export function filterVotes(votes = [], query = "") {
  const tokens = String(query ?? "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return votes ?? [];
  return (votes ?? []).filter((v) => {
    const haystack = `${v?.bill_name ?? ""} ${v?.bill_no ?? ""} ${v?.proc_result ?? ""} ${v?.proc_dt ?? ""}`.toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}

/**
 * 표결 배열을 page(1-based) 단위로 자르고 페이지 메타를 돌려준다.
 */
export function paginateVotes(votes = [], page = 1, pageSize = VOTE_PAGE_SIZE) {
  const list = Array.isArray(votes) ? votes : [];
  const size = Math.max(1, Number(pageSize) || VOTE_PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(list.length / size));
  const numericPage = Number.isFinite(Number(page)) ? Math.floor(Number(page)) : 1;
  const clamped = Math.max(1, Math.min(totalPages, numericPage));
  const start = (clamped - 1) * size;
  return {
    items: list.slice(start, start + size),
    page: clamped,
    totalPages,
    total: list.length,
  };
}

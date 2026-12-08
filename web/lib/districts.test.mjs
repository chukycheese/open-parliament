import test from "node:test";
import assert from "node:assert/strict";

import {
  ALL,
  PROPORTIONAL,
  buildDistrictFilter,
  buildDistrictIndex,
  collectSidos,
  describeDistrictSelection,
  districtsOfSido,
  parseDistrict,
  resolveDistrictSelection,
} from "./districts.mjs";

const MEMBERS = [
  { mona_cd: "A", hg_nm: "김수지", orig_nm: "경기 용인시수지구을" },
  { mona_cd: "B", hg_nm: "이처인", orig_nm: "경기 용인시처인구" },
  { mona_cd: "C", hg_nm: "박고양", orig_nm: "경기 고양시정" },
  { mona_cd: "D", hg_nm: "최세종", orig_nm: "세종특별자치시갑" },
  { mona_cd: "E", hg_nm: "정세종", orig_nm: "세종특별자치시을" },
  { mona_cd: "F", hg_nm: "강비례", orig_nm: "비례대표" },
  { mona_cd: "G", hg_nm: "한이탈", orig_nm: "" },
  { mona_cd: "H", hg_nm: "조홍성", orig_nm: "충남 홍성군예산군" },
  { mona_cd: "I", hg_nm: "윤무", orig_nm: "경기 수원시무" },
];

test("parseDistrict: 시·도와 선거구, 갑·을·병·정·무 구획을 나눈다", () => {
  assert.deepEqual(parseDistrict("경기 용인시수지구을"), {
    full: "경기 용인시수지구을",
    sido: "경기",
    name: "용인시수지구",
    letter: "을",
    label: "용인시수지구을",
    display: "경기 용인시수지구을",
    proportional: false,
  });

  const single = parseDistrict("서울 종로구");
  assert.equal(single.letter, "");
  assert.equal(single.name, "종로구");
  assert.equal(single.display, "서울 종로구");

  const jeong = parseDistrict("경기 고양시정");
  assert.equal(jeong.name, "고양시");
  assert.equal(jeong.letter, "정");

  const mu = parseDistrict("경기 수원시무");
  assert.equal(mu.name, "수원시");
  assert.equal(mu.letter, "무");

  const multi = parseDistrict("충남 홍성군예산군");
  assert.equal(multi.name, "홍성군예산군");
  assert.equal(multi.letter, "");
});

test("parseDistrict: 공백이 없는 세종은 시·도 접두로 자른다", () => {
  const sidos = collectSidos(MEMBERS);
  const gap = parseDistrict("세종특별자치시갑", sidos);
  assert.equal(gap.sido, "세종특별자치시");
  assert.equal(gap.label, "갑");
  assert.equal(gap.display, "세종특별자치시 갑");
});

test("parseDistrict: 비례대표와 빈 값", () => {
  assert.equal(parseDistrict(""), null);
  assert.equal(parseDistrict(undefined), null);
  const proportional = parseDistrict(PROPORTIONAL);
  assert.equal(proportional.proportional, true);
  assert.equal(proportional.sido, PROPORTIONAL);
  assert.equal(proportional.display, "비례대표");
});

test("buildDistrictIndex: 시·도 묶음은 의원 수 순, 비례대표는 마지막", () => {
  const index = buildDistrictIndex(MEMBERS);
  assert.deepEqual(
    index.groups.map((group) => [group.key, group.count]),
    [
      ["경기", 4],
      ["세종특별자치시", 2],
      ["충남", 1],
      [PROPORTIONAL, 1],
    ],
  );
  // 선거구가 없는 의원(임기 중 이탈)은 색인에 들어가지 않는다
  assert.ok(!index.districts.some((district) => district.full === ""));
  assert.equal(index.byMemberId.get("G"), null);
});

test("buildDistrictIndex: 같은 시·도의 선거구는 이름순, 같은 이름이면 갑·을·병 순", () => {
  const index = buildDistrictIndex([
    { mona_cd: "1", orig_nm: "서울 강남구을" },
    { mona_cd: "2", orig_nm: "서울 종로구" },
    { mona_cd: "3", orig_nm: "서울 강남구갑" },
    { mona_cd: "4", orig_nm: "서울 강남구병" },
  ]);
  assert.deepEqual(
    districtsOfSido(index, "서울").map((district) => district.full),
    ["서울 강남구갑", "서울 강남구을", "서울 강남구병", "서울 종로구"],
  );
});

test("resolveDistrictSelection: 모르는 값은 전체로 되돌린다", () => {
  const index = buildDistrictIndex(MEMBERS);
  assert.deepEqual(resolveDistrictSelection(index, { sido: "없는시도" }), {
    sido: ALL,
    district: ALL,
  });
  assert.deepEqual(resolveDistrictSelection(index, { sido: "경기", district: "서울 종로구" }), {
    sido: "경기",
    district: ALL,
  });
  assert.deepEqual(resolveDistrictSelection(index, { sido: "경기", district: "경기 용인시수지구을" }), {
    sido: "경기",
    district: "경기 용인시수지구을",
  });
});

test("buildDistrictFilter: 시·도와 선거구로 의원을 고른다", () => {
  const index = buildDistrictIndex(MEMBERS);
  const all = buildDistrictFilter(index, { sido: ALL });
  assert.equal(MEMBERS.every(all), true);

  const gyeonggi = MEMBERS.filter(buildDistrictFilter(index, { sido: "경기" })).map((m) => m.mona_cd);
  assert.deepEqual(gyeonggi, ["A", "B", "C", "I"]);

  const one = MEMBERS.filter(
    buildDistrictFilter(index, { sido: "경기", district: "경기 용인시수지구을" }),
  ).map((m) => m.mona_cd);
  assert.deepEqual(one, ["A"]);

  const proportional = MEMBERS.filter(
    buildDistrictFilter(index, { sido: PROPORTIONAL }),
  ).map((m) => m.mona_cd);
  assert.deepEqual(proportional, ["F"]);

  // 선거구가 없는 의원은 어떤 지역구 필터에도 걸리지 않는다
  assert.equal(buildDistrictFilter(index, { sido: "경기" })({ mona_cd: "G" }), false);
});

test("describeDistrictSelection: 화면 문구", () => {
  const index = buildDistrictIndex(MEMBERS);
  assert.equal(describeDistrictSelection(index, { sido: ALL }), "");
  assert.equal(describeDistrictSelection(index, { sido: "경기" }), "경기");
  assert.equal(
    describeDistrictSelection(index, { sido: "경기", district: "경기 용인시수지구을" }),
    "경기 용인시수지구을",
  );
});

test("buildDistrictIndex: 빈 목록에서도 안전하다", () => {
  const index = buildDistrictIndex();
  assert.deepEqual(index.groups, []);
  assert.deepEqual(index.districts, []);
  assert.equal(buildDistrictFilter(index)({ mona_cd: "A" }), true);
});

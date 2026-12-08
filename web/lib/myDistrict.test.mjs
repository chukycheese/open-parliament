import test from "node:test";
import assert from "node:assert/strict";

import {
  MY_DISTRICT_KEY,
  clearMyDistrict,
  makeMyDistrict,
  myDistrictHref,
  normalizeMyDistrict,
  readMyDistrict,
  writeMyDistrict,
} from "./myDistrict.mjs";

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => void data.set(key, String(value)),
    removeItem: (key) => void data.delete(key),
    _data: data,
  };
}

test("normalizeMyDistrict: 형식이 어긋난 값은 버린다", () => {
  assert.equal(normalizeMyDistrict(null), null);
  assert.equal(normalizeMyDistrict("경기 용인시수지구을"), null);
  assert.equal(normalizeMyDistrict({ sido: "경기" }), null);
  assert.equal(normalizeMyDistrict({ sido: " ", district: "경기 용인시수지구을" }), null);
});

test("normalizeMyDistrict: 이름 목록을 정리하고 라벨이 없으면 선거구명을 쓴다", () => {
  const saved = normalizeMyDistrict({
    sido: "경기",
    district: " 경기 용인시수지구을 ",
    members: [" 김수지 ", "", null, 3],
  });
  assert.deepEqual(saved, {
    sido: "경기",
    district: "경기 용인시수지구을",
    label: "경기 용인시수지구을",
    members: ["김수지"],
  });
});

test("read/write/clear: 저장하고 읽고 지운다", () => {
  const storage = memoryStorage();
  assert.equal(readMyDistrict(storage), null);

  const written = writeMyDistrict(
    { sido: "서울", district: "서울 종로구", label: "서울 종로구", members: ["곽상언"] },
    storage,
  );
  assert.equal(written.label, "서울 종로구");
  assert.deepEqual(readMyDistrict(storage), written);

  assert.equal(clearMyDistrict(storage), true);
  assert.equal(readMyDistrict(storage), null);
  assert.equal(storage._data.has(MY_DISTRICT_KEY), false);
});

test("readMyDistrict: 깨진 저장값은 null로 돌려주고 예외를 던지지 않는다", () => {
  const storage = memoryStorage({ [MY_DISTRICT_KEY]: "{not json" });
  assert.equal(readMyDistrict(storage), null);

  const wrongShape = memoryStorage({ [MY_DISTRICT_KEY]: JSON.stringify({ sido: 1 }) });
  assert.equal(readMyDistrict(wrongShape), null);
});

test("저장소가 없거나 막혀 있어도 안전하다", () => {
  assert.equal(readMyDistrict(null), null);
  assert.equal(writeMyDistrict({ sido: "경기", district: "경기 용인시수지구을" }, null), null);
  assert.equal(clearMyDistrict(null), false);

  const throwing = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  assert.equal(readMyDistrict(throwing), null);
  assert.equal(writeMyDistrict({ sido: "경기", district: "경기 용인시수지구을" }, throwing), null);
  assert.equal(clearMyDistrict(throwing), false);
});

test("myDistrictHref: 의원 목록의 지역구 선택 주소", () => {
  assert.equal(myDistrictHref(null), "/members/");
  const href = myDistrictHref({
    sido: "경기",
    district: "경기 용인시수지구을",
    label: "경기 용인시수지구을",
  });
  const params = new URLSearchParams(href.split("?")[1]);
  assert.equal(href.startsWith("/members/?"), true);
  assert.equal(params.get("sido"), "경기");
  assert.equal(params.get("district"), "경기 용인시수지구을");
});

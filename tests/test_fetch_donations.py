"""선관위 정치후원금센터 후원회 수집·매칭 단위 테스트 (이슈 #134)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import fetch_donations as fd  # noqa: E402


def row(**overrides):
    base = {
        "rnum": 1,
        "supportNo": 23142,
        "indexNo": 17413,
        "politicCd": "17",
        "supportName": "국회의원강대식후원회",
        "headerName": "조성원",
        "name": "강대식",
        "supportState": "HST101",
        "certGubun": "CER101",
        "congressKind": "지역구",
        "sido": None,
        "sigungu": "동구을",
        "supportYn": "Y",
        "sdate": 1576854000000,
        "edate": 1577804340000,
        "stateDate": "Y",
        "onlineGiveState": "OK",
        "politicCdNm": "국민의힘",
    }
    base.update(overrides)
    return base


def member(mona_cd, hg_nm, poly_nm, orig_nm, status="재직"):
    return {
        "mona_cd": mona_cd,
        "hg_nm": hg_nm,
        "poly_nm": poly_nm,
        "orig_nm": orig_nm,
        "status": status,
    }


class ParseSupporterRowTest(unittest.TestCase):
    def test_normalizes_fields_and_url(self):
        item = fd.parse_supporter_row(row())
        self.assertEqual(item["support_no"], 23142)
        self.assertEqual(item["index_no"], 17413)
        self.assertEqual(item["support_name"], "국회의원강대식후원회")
        self.assertEqual(item["representative"], "조성원")
        self.assertEqual(item["member_name"], "강대식")
        self.assertEqual(item["party"], "국민의힘")
        self.assertEqual(item["district"], "동구을")
        self.assertEqual(item["state"], "모금가능")
        self.assertEqual(item["state_code"], "OK")
        self.assertEqual(item["url"], "https://www.give.go.kr/portal/give.do?supportNo=23142")

    def test_state_labels(self):
        self.assertEqual(fd.normalize_state("OK"), ("모금가능", "OK"))
        self.assertEqual(fd.normalize_state("STOP"), ("모금중지", "STOP"))
        self.assertEqual(fd.normalize_state("NOPAY"), ("온라인결제불가", "NOPAY"))
        # 사이트 스크립트도 OK/STOP 외 값은 모두 '온라인결제불가'로 표시한다.
        self.assertEqual(fd.normalize_state("ETC"), ("온라인결제불가", "ETC"))
        self.assertEqual(fd.normalize_state(None), ("온라인결제불가", "온라인결제불가"))

    def test_missing_name_is_dropped(self):
        self.assertIsNone(fd.parse_supporter_row(row(name="")))
        self.assertIsNone(fd.parse_supporter_row(row(supportName=" ")))
        self.assertIsNone(fd.parse_supporter_row("not a row"))

    def test_missing_support_no_falls_back_to_center_list_url(self):
        item = fd.parse_supporter_row(row(supportNo=None))
        self.assertIsNone(item["support_no"])
        self.assertEqual(item["url"], fd.SUPPORTER_INFO_URL)


class BuildSupporterRowsTest(unittest.TestCase):
    def test_dedupes_by_support_no(self):
        rows = fd.build_supporter_rows(
            [row(), row(rnum=2), row(supportNo=99999, supportName="국회의원강대식후원회")]
        )
        self.assertEqual([r["support_no"] for r in rows], [23142, 99999])

    def test_ignores_unusable_rows(self):
        rows = fd.build_supporter_rows([row(), row(name=None), {}])
        self.assertEqual(len(rows), 1)


class MatchDonationsTest(unittest.TestCase):
    def setUp(self):
        self.members = [
            member("M1", "강대식", "국민의힘", "대구 동구군위군을"),
            member("M2", "박지원", "더불어민주당", "전북 군산시김제시부안군을"),
            member("M3", "박지원", "더불어민주당", "전남광주통합특별시 해남군완도군진도군"),
        ]

    def test_unique_name_matches_even_when_party_differs(self):
        # 당을 떠난 의원(무소속)의 후원회는 등록 당명이 그대로 남는다 — 이름이 유일하면 연결한다.
        rows = fd.build_supporter_rows([row(name="강대식", politicCdNm="더불어민주당")])
        result = fd.match_donations(rows, self.members)
        self.assertEqual(list(result["members"]), ["M1"])

    def test_duplicate_name_resolved_by_district(self):
        rows = fd.build_supporter_rows(
            [
                row(supportNo=1, name="박지원", sigungu="군산시김제시부안군을"),
                row(supportNo=2, name="박지원", sigungu="해남군완도군진도군"),
            ]
        )
        result = fd.match_donations(rows, self.members)
        self.assertEqual(result["members"]["M2"]["support_no"], 1)
        self.assertEqual(result["members"]["M3"]["support_no"], 2)
        self.assertEqual(result["ambiguous"], [])

    def test_duplicate_name_without_district_is_ambiguous(self):
        rows = fd.build_supporter_rows(
            [row(supportNo=1, name="박지원", sigungu=None, onlineGiveState="STOP")]
        )
        result = fd.match_donations(rows, self.members)
        self.assertEqual(result["members"], {})
        self.assertEqual(len(result["ambiguous"]), 1)
        self.assertEqual(result["ambiguous"][0]["candidates"], ["M2", "M3"])

    def test_unknown_name_is_unmatched(self):
        rows = fd.build_supporter_rows([row(supportNo=1, name="없는사람")])
        result = fd.match_donations(rows, self.members)
        self.assertEqual(result["unmatched"][0]["reason"], "명부에 없는 이름")

    def test_same_member_twice_is_ambiguous(self):
        rows = fd.build_supporter_rows(
            [row(supportNo=1, name="강대식"), row(supportNo=2, name="강대식")]
        )
        result = fd.match_donations(rows, self.members)
        self.assertEqual(len(result["members"]), 1)
        self.assertEqual(result["ambiguous"][0]["reason"], "M1 중복 후원회")


class BuildDonationsPayloadTest(unittest.TestCase):
    def test_counts_and_source(self):
        members = [member("M1", "강대식", "국민의힘", "대구 동구군위군을")]
        rows = fd.build_supporter_rows(
            [
                row(supportNo=1, name="강대식", onlineGiveState="OK"),
                row(supportNo=2, name="강대식", onlineGiveState="STOP"),
                row(supportNo=3, name="강대식", onlineGiveState="NOPAY"),
                row(supportNo=4, name="없는사람"),
            ]
        )
        payload = fd.build_donations_payload(rows, members, as_of="2026-12-11")
        self.assertEqual(payload["as_of"], "2026-12-11")
        self.assertEqual(payload["counts"]["collected"], 4)
        self.assertEqual(payload["counts"]["matched"], 1)
        self.assertEqual(payload["counts"]["ambiguous"], 2)
        self.assertEqual(payload["counts"]["unmatched"], 1)
        self.assertEqual(payload["counts"]["recruiting"], 1)
        self.assertEqual(payload["source"]["support_gubun"], "GUB101")
        entry = payload["members"]["M1"]
        self.assertEqual(entry["hg_nm"], "강대식")
        self.assertEqual(entry["district"], "대구 동구군위군을")
        self.assertEqual(entry["state"], "모금가능")

    def test_empty_members_leaves_every_row_unmatched(self):
        payload = fd.build_donations_payload(fd.build_supporter_rows([row()]), [])
        self.assertEqual(payload["counts"]["matched"], 0)
        self.assertEqual(payload["counts"]["unmatched"], 1)


if __name__ == "__main__":
    unittest.main()

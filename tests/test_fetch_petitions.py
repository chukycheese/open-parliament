import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import fetch_petitions as fp


SAMPLE_BILLS = [
    {
        "bill_id": "PRC_EQUALITY",
        "bill_no": "2222676",
        "bill_name": "평등에 관한 법률안",
        "proposer": "박주민의원 등 12인",
    },
    {
        "bill_id": "PRC_ELECTION_1",
        "bill_no": "2222542",
        "bill_name": "공직선거법 일부개정법률안",
        "proposer": "김미애의원 등 37인",
    },
    {
        "bill_id": "PRC_ELECTION_2",
        "bill_no": "2222983",
        "bill_name": "공직선거법 일부개정법률안",
        "proposer": "임미애의원 등 10인",
    },
    {
        "bill_id": "PRC_REGISTRY_1",
        "bill_no": "2211318",
        "bill_name": "부동산등기법 일부개정법률안",
        "proposer": "홍기원의원 등 13인",
    },
    {
        "bill_id": "PRC_REGISTRY_2",
        "bill_no": "2210133",
        "bill_name": "부동산등기법 일부개정법률안",
        "proposer": "문진석의원 등 12인",
    },
]


class FetchPetitionsTests(unittest.TestCase):
    def test_helpers(self):
        self.assertEqual(fp.normalize_date("2026-12-25 23:59:59.0"), "2026-12-25")
        self.assertEqual(fp.normalize_date("2026.12.08"), "2026-12-08")
        self.assertEqual(fp.normalize_date("20261208"), "2026-12-08")
        self.assertIsNone(fp.normalize_date(""))
        self.assertIsNone(fp.clean_committee("미확정"))
        self.assertEqual(fp.clean_committee("정무위원회"), "정무위원회")
        self.assertEqual(fp.to_int("50,014"), 50014)

    def test_skips_member_introduced_petitions(self):
        row = {
            "pttDivCd": "MI",
            "petitId": "TEST_MI",
            "petitSj": "의원소개 청원",
            "sttusCode": "PETIT_FORMATN",
        }
        self.assertIsNone(fp.normalize_petition(row, as_of_date="2026-12-09"))

    def test_normalize_ongoing_before_and_after_established(self):
        before = fp.normalize_petition(
            {
                "pttDivCd": "PA",
                "petitId": "PET_BEFORE",
                "petitSj": "성립 전 청원",
                "petitObjet": "취지",
                "petitCn": "본문",
                "petitRealmNm": "보건의료",
                "petrNm": "박**",
                "agreCo": 3801,
                "agreBeginDe": "2026-11-25 17:24:03",
                "agreEndDe": "2026-12-25 23:59:59",
                "jrsdCmitNm": "미확정",
                "sttusCode": "AGRE_PROGRS",
                "sttusCodeNm": "동의진행중",
                "proceedAt": "Y",
            },
            as_of_date="2026-12-09",
        )
        self.assertEqual(before["stage"], "성립 전")
        self.assertTrue(before["is_ongoing"])
        self.assertIsNone(before["committee"])
        self.assertEqual(before["agree_end_date"], "2026-12-25")
        self.assertEqual(
            before["petition_url"],
            "https://petitions.assembly.go.kr/proceed/onGoingAll/PET_BEFORE",
        )

        after = fp.normalize_petition(
            {
                "pttDivCd": "PA",
                "petitId": "PET_AFTER",
                "petitSj": "성립 후 동의 진행 청원",
                "agreCo": 54091,
                "agreBeginDe": "2026-12-02 09:00:00",
                "agreEndDe": "2027-01-01 23:59:59",
                "jrsdCmitNm": "정무위원회",
                "sttusCode": "CMIT_FRWRD",
                "sttusCodeNm": "위원회회부",
                "resultCodeNm": "위원회심사",
                "proceedAt": "Y",
                "billId": "PRC_PET_AFTER",
                "committeeDt": "2026-12-08 00:00:00",
            },
            as_of_date="2026-12-09",
            status_by_bill_id={
                "PRC_PET_AFTER": {"billNo": "2200373", "procStageCd": "소관위접수"}
            },
        )
        self.assertEqual(after["stage"], "성립 후")
        self.assertTrue(after["is_ongoing"])
        self.assertEqual(after["committee"], "정무위원회")
        self.assertEqual(after["bill_no"], "2200373")
        self.assertEqual(after["result_label"], "위원회심사")
        self.assertIsNone(after["result_date"])

    def test_normalize_ended_with_open_api_enrichment(self):
        ended = fp.normalize_petition(
            {
                "pttDivCd": "PA",
                "petitId": "PET_DONE",
                "petitSj": "처리된 청원",
                "agreCo": 50000,
                "agreEndDe": "2025-12-01 23:59:59",
                "petitEndDt": "2025-12-01 23:59:59",
                "jrsdCmitNm": "국토교통위원회",
                "sttusCode": "CMIT_FRWRD",
                "resultCodeNm": "위원회심사",
                "proceedAt": "N",
                "billId": "PRC_DONE",
            },
            as_of_date="2026-12-09",
            judge_by_bill_id={
                "PRC_DONE": {
                    "PTT_ID": "PRC_DONE",
                    "PTT_NO": "2200287",
                    "JRCMIT_PROC_DT": "2026-04-03",
                    "JRCMIT_PROC_RSLT": "본회의불부의",
                    "LINK_URL": "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_DONE",
                }
            },
            processed_by_bill_id={
                "PRC_DONE": {
                    "BILL_ID": "PRC_DONE",
                    "BILL_NO": "2200287",
                    "PROC_RESULT_CD": "본회의불부의",
                }
            },
        )
        self.assertFalse(ended["is_ongoing"])
        self.assertEqual(ended["result_label"], "본회의불부의")
        self.assertEqual(ended["result_date"], "2026-04-03")
        self.assertEqual(ended["bill_no"], "2200287")

    def test_strict_bill_linking_no_fuzzy_or_ambiguous_noise(self):
        by_no, by_name = fp.build_bill_lookup(SAMPLE_BILLS)

        # 1) 의안번호로 특정된 경우 동명 일반 법률안(공직선거법 2건 중 다른 건)을 붙이지 않는다
        links_1 = fp.find_linked_bills(
            "국회에 발의된 「공직선거법 일부개정법률안」(의안번호 제2222542호)의 철회를 요구합니다.",
            by_no,
            by_name,
        )
        self.assertEqual(len(links_1), 1)
        self.assertEqual(links_1[0]["bill_id"], "PRC_ELECTION_1")
        self.assertEqual(links_1[0]["match_type"], "bill_no")
        self.assertIn("2222542", links_1[0]["evidence_snippet"])

        # 2) 단일 일치 법률안명은 정확히 매칭된다
        links_2 = fp.find_linked_bills(
            "「평등에 관한 법률안」 제정에 반대합니다.",
            by_no,
            by_name,
        )
        self.assertEqual(len(links_2), 1)
        self.assertEqual(links_2[0]["bill_id"], "PRC_EQUALITY")
        self.assertEqual(links_2[0]["match_type"], "bill_name")

        # 3) 동명 법률안이 여럿이고 의안번호·발의자 특정을 못 하면 연결하지 않는다
        links_3 = fp.find_linked_bills(
            "「공직선거법 일부개정법률안」을 조속히 심사해 주세요.",
            by_no,
            by_name,
        )
        self.assertEqual(links_3, [])

        # 4) 유사 제목/약칭('차별금지법', '평등법')만으로는 절대 연결하지 않는다
        links_4 = fp.find_linked_bills(
            "박주민 의원의 평등법(차별금지법)과 부동산 등기 수수료 인하를 촉구합니다.",
            by_no,
            by_name,
        )
        self.assertEqual(links_4, [])

        # 5) 쉼표로 이어진 의안번호 목록도 추출한다
        links_5 = fp.find_linked_bills(
            "「부동산등기법 일부개정법률안」(의안번호 제2201742호, 제2211318호)을 병합 심사해 주세요.",
            by_no,
            by_name,
        )
        self.assertEqual(len(links_5), 1)
        self.assertEqual(links_5[0]["bill_id"], "PRC_REGISTRY_1")


if __name__ == "__main__":
    unittest.main()

"""의원 학력·당선 전 경력 파서 및 선관위 매칭 단위 테스트."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import member_profile_parser as mp  # noqa: E402


class HigherEducationParserTest(unittest.TestCase):
    def test_rejects_primary_and_secondary_schools_including_attached_high(self):
        for line in (
            "송정초등학교",
            "안심중학교",
            "경북대학교 사범대학 부속고등학교",
            "서울대학교 사범대학 부설고등학교 졸업",
            "대전고등학교",
            "고졸 검정고시",
        ):
            self.assertFalse(mp.is_higher_education(line), f"should reject: {line}")

    def test_accepts_universities_and_graduate_schools(self):
        for line in (
            "서울대학교 국제경제학과 졸업",
            "고려대학교 법무대학원 의료법학과 졸업(법학석사)",
            "미국 하버드대학교 케네디스쿨 졸업(행정학석사, 2000.7.~2001.6.)",
            "이화여대 심리학과 학사",
            "한국과학기술원(KAIST) 미래전략대학원 프로그램 졸업(경영학석사)",
        ):
            self.assertTrue(mp.is_higher_education(line), f"should accept: {line}")

    def test_parses_school_major_degree_and_status(self):
        e1 = mp.parse_education_entry("서울대학교 국제경제학과 졸업", "nec")
        self.assertEqual(e1["school"], "서울대학교")
        self.assertEqual(e1["major"], "국제경제학과")
        self.assertEqual(e1["status"], "졸업")

        e2 = mp.parse_education_entry("고려대학교 법무대학원 의료법학과 졸업(법학석사)", "nec")
        self.assertEqual(e2["school"], "고려대학교 법무대학원")
        self.assertEqual(e2["major"], "의료법학과")
        self.assertEqual(e2["degree"], "법학석사")
        self.assertEqual(e2["status"], "졸업")

        e3 = mp.parse_education_entry("미국 하버드대학교 케네디스쿨 졸업(행정학석사, 2000.7.~2001.6.)", "nec")
        self.assertEqual(e3["school"], "미국 하버드대학교 케네디스쿨")
        self.assertEqual(e3["degree"], "행정학석사")
        self.assertEqual(e3["status"], "졸업")

        e4 = mp.parse_education_entry("이화여대 심리학과 학사", "assembly")
        self.assertEqual(e4["school"], "이화여대")
        self.assertEqual(e4["major"], "심리학과")
        self.assertEqual(e4["degree"], "학사")

        e5 = mp.parse_education_entry("연세대학교 행정대학원 정치행정리더십전공 석사과정 졸업", "nec")
        self.assertEqual(e5["school"], "연세대학교 행정대학원")
        self.assertEqual(e5["major"], "정치행정리더십전공")
        self.assertEqual(e5["degree"], "석사과정")
        self.assertEqual(e5["status"], "졸업")

        e6 = mp.parse_education_entry("서강대학교 언론대학원 졸업[언론학석사(방송)]", "nec")
        self.assertEqual(e6["school"], "서강대학교 언론대학원")
        self.assertEqual(e6["degree"], "언론학석사(방송)")
        self.assertEqual(e6["status"], "졸업")


class PreElectionCareerParserTest(unittest.TestCase):
    def test_splits_nec_careers(self):
        items = mp.parse_nec_careers(
            "(전) 국가인권위원회 비상임위원 (현) 법무법인 인강 대표변호사"
        )
        self.assertEqual(
            items,
            ["(전) 국가인권위원회 비상임위원", "(현) 법무법인 인강 대표변호사"],
        )

    def test_filters_post_22nd_parliament_roles_only(self):
        for role in (
            "현) 제22대 국회의원(대구 동구군위군을/국민의힘)",
            "현) 제22대 국회 국토교통위원회 위원",
            "2024.5~ 제22대 국회의원 (비례대표/조국혁신당)",
            "2024. 6. ~ 2026. 6. 국회 환경노동위원회 위원",
            "국회운영위원회 위원(현)",
            "더불어민주당 원내대변인(현)",
        ):
            self.assertTrue(mp.is_post_22nd_election_career(role), f"should filter: {role}")

        for career in (
            "전) 제21대 국회의원(대구 동구을/국민의힘)",
            "전) 대구광역시 동구 구청장",
            "2007.4~ 원광대학교 중등특수교육과 교수",
            "현) 국민의힘 대구 동구군위군을 당원협의회 운영위원장",
            "김앤장 법률사무소 변호사",
        ):
            self.assertFalse(mp.is_post_22nd_election_career(career), f"should keep: {career}")

    def test_merges_and_deduplicates_profile(self):
        nec = {
            "election": "20240410",
            "job": "국회의원",
            "edu": "영남대학교 대학원 경영학과 졸업(경영학 박사)",
            "career": "(전) 제21대 국회의원 (전) 대구광역시 동구 구청장",
        }
        mem_title = (
            "[학력]\r\n송정초등학교\r\n경북대학교 사범대학 부속고등학교\r\n"
            "영남대학교 경영대학원 경영학 석사\r\n영남대학교 대학원 경영학 박사\r\n\r\n"
            "[경력]\r\n현) 제22대 국회의원\r\n전) 제21대 국회의원\r\n전) 대구광역시 동구의회 의장\r\n"
        )
        prof = mp.build_member_profile(nec_record=nec, mem_title_raw=mem_title)
        self.assertEqual(len(prof["education"]), 2)
        self.assertEqual(prof["education"][0]["school"], "영남대학교 대학원")
        self.assertEqual(prof["education"][0]["major"], "경영학과")
        self.assertEqual(prof["education"][1]["school"], "영남대학교 경영대학원")
        career_texts = [c["text"] for c in prof["pre_careers"]]
        self.assertNotIn("현) 제22대 국회의원", career_texts)
        self.assertIn("(전) 대구광역시 동구 구청장", career_texts)
        self.assertIn("전) 대구광역시 동구의회 의장", career_texts)


class NecMemberMatchTest(unittest.TestCase):
    def test_distinguishes_homonyms_by_birthdate_and_district(self):
        nec_rows = [
            {"name": "박지원", "birth": "1942-06-05", "district": "전라남도 해남군완도군진도군", "edu": "단국대학교 상학과 졸업"},
            {"name": "박지원", "birth": "1974-03-11", "district": "전북특별자치도 군산시김제시부안군을", "edu": "서울대학교 법과대학 법학부 졸업"},
        ]
        db_members = [
            {"mona_cd": "8BF5855P", "hg_nm": "박지원", "orig_nm": "전남 해남군완도군진도군"},
            {"mona_cd": "H7X3372O", "hg_nm": "박지원", "orig_nm": "전북 군산시김제시부안군을"},
        ]
        matched = mp.match_nec_to_members(
            nec_rows,
            db_members,
            birthdates={"8BF5855P": "1942-06-05", "H7X3372O": "1974-03-11"},
        )
        self.assertEqual(matched["8BF5855P"]["edu"], "단국대학교 상학과 졸업")
        self.assertEqual(matched["H7X3372O"]["edu"], "서울대학교 법과대학 법학부 졸업")

        # 생년월일이 비어 있어도 선거구 토큰으로 매칭된다
        matched_dist = mp.match_nec_to_members(nec_rows, db_members, birthdates={})
        self.assertEqual(matched_dist["8BF5855P"]["edu"], "단국대학교 상학과 졸업")
        self.assertEqual(matched_dist["H7X3372O"]["edu"], "서울대학교 법과대학 법학부 졸업")


if __name__ == "__main__":
    unittest.main()

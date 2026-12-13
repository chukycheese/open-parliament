import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import fetch_bills


SAMPLE_DETAIL_HTML = """
<html><body>
<div class="textType02" id="summaryContentDiv">
  이 법안은 공공데이터 제공 절차를 간소화하고<br/>
  &lt;민간 활용 범위&gt;를 명확히 하여 데이터 산업 발전에 이바지하려는 것임.
</div>
</body></html>
"""


class FetchBillsHtmlFallbackTest(unittest.TestCase):
    def test_extracts_normalized_text_from_summary_div(self):
        text = fetch_bills._extract_summary_from_detail_html(SAMPLE_DETAIL_HTML)
        self.assertIn("공공데이터 제공 절차를 간소화하고", text)
        self.assertIn("<민간 활용 범위>를 명확히 하여", text)

    def test_falls_back_to_html_summary_on_http_400(self):
        zip_fail = SimpleNamespace(status_code=400, headers={}, content=b"")
        html_ok = SimpleNamespace(status_code=200, text=SAMPLE_DETAIL_HTML)

        with patch.object(fetch_bills.httpx, "post", return_value=zip_fail), \
             patch.object(fetch_bills.httpx, "get", return_value=html_ok), \
             patch.object(fetch_bills, "_log_failure") as log_mock:
            result = fetch_bills.extract_bill_text("PRC_TEST_400")

        self.assertTrue(result.ok)
        self.assertEqual(result.source, "html_summary")
        self.assertEqual(result.error, "")
        self.assertIn("공공데이터 제공 절차를 간소화하고", result.text)
        log_mock.assert_not_called()

    def test_preserves_http_400_error_when_html_fallback_empty(self):
        zip_fail = SimpleNamespace(status_code=400, headers={}, content=b"")
        html_empty = SimpleNamespace(status_code=200, text="<html><body>빈 페이지</body></html>")

        with patch.object(fetch_bills.httpx, "post", return_value=zip_fail), \
             patch.object(fetch_bills.httpx, "get", return_value=html_empty), \
             patch.object(fetch_bills, "_log_failure") as log_mock:
            result = fetch_bills.extract_bill_text("PRC_TEST_EMPTY")

        self.assertFalse(result.ok)
        self.assertEqual(result.error, "다운로드 HTTP 400")
        log_mock.assert_called_once()

    def test_classifies_withdrawn_from_decision_div_only(self):
        withdrawn_html = (
            "<html><body><h1>민법 일부개정법률안</h1>"
            "<strong>의결결과</strong> <div> 철회 </div></body></html>"
        )
        title_only_html = (
            "<html><body><h1>철회권 강화에 관한 법률안</h1>"
            "<strong>의결결과</strong> <div> </div></body></html>"
        )
        self.assertEqual(
            fetch_bills._classify_missing_source_from_detail_html(withdrawn_html),
            "원문 없음 (철회)",
        )
        self.assertEqual(
            fetch_bills._classify_missing_source_from_detail_html(title_only_html),
            "원문 미공개",
        )
        self.assertIsNone(
            fetch_bills._classify_missing_source_from_detail_html("<html><body>기타 오류</body></html>")
        )

    def test_marks_withdrawn_and_unreleased_on_http_400_or_empty(self):
        zip_fail = SimpleNamespace(status_code=400, headers={}, content=b"")
        withdrawn_html = SimpleNamespace(
            status_code=200,
            text="<html><body><strong>의결결과</strong><div>원안철회</div></body></html>",
        )
        unreleased_html = SimpleNamespace(
            status_code=200,
            text="<html><body><strong>의결결과</strong><div> </div></body></html>",
        )

        with patch.object(fetch_bills.httpx, "post", return_value=zip_fail), \
             patch.object(fetch_bills.httpx, "get", return_value=withdrawn_html), \
             patch.object(fetch_bills, "_log_failure"):
            res_withdrawn = fetch_bills.extract_bill_text("PRC_WITHDRAWN")
        self.assertFalse(res_withdrawn.ok)
        self.assertEqual(res_withdrawn.error, "원문 없음 (철회)")

        with patch.object(fetch_bills.httpx, "post", return_value=zip_fail), \
             patch.object(fetch_bills.httpx, "get", return_value=unreleased_html), \
             patch.object(fetch_bills, "_log_failure"):
            res_unreleased = fetch_bills.extract_bill_text("PRC_UNRELEASED")
        self.assertFalse(res_unreleased.ok)
        self.assertEqual(res_unreleased.error, "원문 미공개 (다운로드 HTTP 400)")

        empty_ok = SimpleNamespace(status_code=200, headers={}, content=b"")
        with patch.object(fetch_bills.httpx, "post", return_value=empty_ok), \
             patch.object(fetch_bills.httpx, "get", return_value=unreleased_html), \
             patch.object(fetch_bills, "_log_failure"):
            res_empty = fetch_bills.extract_bill_text("PRC_EMPTY_200")
        self.assertFalse(res_empty.ok)
        self.assertEqual(res_empty.error, "원문 미공개 (빈 응답)")

    def test_http_500_stays_genuine_failure(self):
        zip_500 = SimpleNamespace(status_code=500, headers={}, content=b"")
        unreleased_html = SimpleNamespace(
            status_code=200,
            text="<html><body><strong>의결결과</strong><div> </div></body></html>",
        )
        with patch.object(fetch_bills.httpx, "post", return_value=zip_500) as post_mock, \
             patch.object(fetch_bills.httpx, "get", return_value=unreleased_html), \
             patch.object(fetch_bills.time, "sleep"), \
             patch.object(fetch_bills, "_log_failure"):
            res = fetch_bills.extract_bill_text("PRC_ERR_500")
        self.assertFalse(res.ok)
        self.assertEqual(res.error, "다운로드 HTTP 500")
        self.assertEqual(post_mock.call_count, fetch_bills.LIKMS_RETRY_ATTEMPTS)

    def test_retries_on_transient_timeout_and_succeeds(self):
        timeout_exc = fetch_bills.httpx.ReadTimeout("timed out")
        zip_400 = SimpleNamespace(status_code=400, headers={}, content=b"")
        html_ok = SimpleNamespace(status_code=200, text=SAMPLE_DETAIL_HTML)

        with patch.object(fetch_bills.httpx, "post", side_effect=[timeout_exc, zip_400]) as post_mock, \
             patch.object(fetch_bills.httpx, "get", return_value=html_ok), \
             patch.object(fetch_bills.time, "sleep") as sleep_mock, \
             patch.object(fetch_bills, "_log_failure"):
            res = fetch_bills.extract_bill_text("PRC_RETRY_TIMEOUT")

        self.assertTrue(res.ok)
        self.assertEqual(res.source, "html_summary")
        self.assertEqual(post_mock.call_count, 2)
        sleep_mock.assert_called_once()

    def test_retries_on_http_503_and_succeeds(self):
        zip_503 = SimpleNamespace(status_code=503, headers={}, content=b"")
        zip_400 = SimpleNamespace(status_code=400, headers={}, content=b"")
        html_ok = SimpleNamespace(status_code=200, text=SAMPLE_DETAIL_HTML)

        with patch.object(fetch_bills.httpx, "post", side_effect=[zip_503, zip_400]) as post_mock, \
             patch.object(fetch_bills.httpx, "get", return_value=html_ok), \
             patch.object(fetch_bills.time, "sleep") as sleep_mock, \
             patch.object(fetch_bills, "_log_failure"):
            res = fetch_bills.extract_bill_text("PRC_RETRY_503")

        self.assertTrue(res.ok)
        self.assertEqual(post_mock.call_count, 2)
        sleep_mock.assert_called_once()

    def test_does_not_retry_http_400(self):
        zip_400 = SimpleNamespace(status_code=400, headers={}, content=b"")
        unreleased_html = SimpleNamespace(
            status_code=200,
            text="<html><body><strong>의결결과</strong><div>원안철회</div></body></html>",
        )
        with patch.object(fetch_bills.httpx, "post", return_value=zip_400) as post_mock, \
             patch.object(fetch_bills.httpx, "get", return_value=unreleased_html), \
             patch.object(fetch_bills.time, "sleep") as sleep_mock, \
             patch.object(fetch_bills, "_log_failure"):
            res = fetch_bills.extract_bill_text("PRC_NO_RETRY_400")

        self.assertFalse(res.ok)
        self.assertEqual(res.error, "원문 없음 (철회)")
        self.assertEqual(post_mock.call_count, 1)
        sleep_mock.assert_not_called()

    def test_exhausted_timeouts_fall_back_to_html_or_report_error(self):
        timeout_exc = fetch_bills.httpx.ReadTimeout("timed out")
        html_empty = SimpleNamespace(status_code=200, text="<html><body>빈 페이지</body></html>")

        with patch.object(fetch_bills.httpx, "post", side_effect=timeout_exc) as post_mock, \
             patch.object(fetch_bills.httpx, "get", return_value=html_empty), \
             patch.object(fetch_bills.time, "sleep"), \
             patch.object(fetch_bills, "_log_failure") as log_mock:
            res = fetch_bills.extract_bill_text("PRC_TIMEOUT_ALL")

        self.assertFalse(res.ok)
        self.assertEqual(post_mock.call_count, fetch_bills.LIKMS_RETRY_ATTEMPTS)
        self.assertIn("다운로드 실패:", res.error)
        log_mock.assert_called_once()


if __name__ == "__main__":
    unittest.main()

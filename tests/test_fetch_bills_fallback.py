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


if __name__ == "__main__":
    unittest.main()

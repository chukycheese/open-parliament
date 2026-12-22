"""국회 Open API 일시 타임아웃·429/5xx 재시도 단위 테스트 (이슈 #162, CKCZ-237).

실행: python -m unittest discover -s tests -v

외부 네트워크 없이 httpx를 모킹한다. 2026-12-16 daily-pipeline 실패
(https://github.com/chukycheese/open-parliament/actions/runs/49930095619)처럼
bill_backlog 수집 중 httpx.ConnectTimeout("timed out")이 나면 지수 백오프로
재시도하고, 재시도를 다 쓰면 원래 예외가 그대로 전파되는지 검증한다.
"""
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import httpx  # noqa: E402
from dlt.extract.exceptions import ResourceExtractionError  # noqa: E402

import dlt_collect  # noqa: E402
import fetch_bills  # noqa: E402

CATALOG_URL = f"{fetch_bills.BASE_URL}/{fetch_bills.BILL_SEARCH_SERVICE}"


def _row(bill_id: str) -> dict:
    """의안검색 API(TVBPMBILL11) 응답 1행 최소 형태."""
    return {
        "BILL_ID": bill_id,
        "BILL_NAME": f"테스트 법안 {bill_id}",
        "PROPOSER_KIND": "의원",
        "AGE": "22",
    }


def _catalog_payload(rows: list) -> dict:
    return {"TVBPMBILL11": [{"전체 건수": str(len(rows))}, {"row": rows}]}


def _http_response(status_code: int, payload: dict | None = None) -> httpx.Response:
    """raise_for_status·json이 동작하는 실제 httpx.Response."""
    request = httpx.Request("GET", CATALOG_URL)
    if payload is None:
        return httpx.Response(status_code, request=request)
    return httpx.Response(status_code, json=payload, request=request)


def _ok(payload: dict) -> httpx.Response:
    return _http_response(200, payload)


class GetBillCatalogPageRetryTest(unittest.TestCase):
    """get_bill_catalog_page (dlt bill_backlog 리소스의 HTTP 계층)."""

    def test_retries_after_connect_timeout_and_succeeds(self):
        # (a) 일시적 접속 타임아웃 → 재시도 1회로 성공
        timeout_exc = httpx.ConnectTimeout("timed out")
        payload = _catalog_payload([_row("PRC_A")])

        with patch.object(fetch_bills.httpx, "get", side_effect=[timeout_exc, _ok(payload)]) as get_mock, \
             patch.object(fetch_bills.time, "sleep") as sleep_mock:
            rows = fetch_bills.get_bill_catalog_page(api_key="test-key", page_index=1)

        self.assertEqual([r["bill_id"] for r in rows], ["PRC_A"])
        self.assertEqual(get_mock.call_count, 2)
        sleep_mock.assert_called_once()
        # 요청 타임아웃이 연결/읽기 분리된 OPENAPI_TIMEOUT(httpx.Timeout)인지 검증
        timeout = get_mock.call_args.kwargs["timeout"]
        self.assertIsInstance(timeout, httpx.Timeout)
        self.assertEqual(timeout, fetch_bills.OPENAPI_TIMEOUT)
        self.assertLessEqual(timeout.connect, 30.0)
        self.assertGreaterEqual(timeout.read, 90.0)

    def test_retries_after_read_timeout_and_succeeds(self):
        # (a) 읽기 타임아웃도 같은 재시도 대상
        timeout_exc = httpx.ReadTimeout("timed out")
        payload = _catalog_payload([_row("PRC_B"), _row("PRC_C")])

        with patch.object(fetch_bills.httpx, "get", side_effect=[timeout_exc, _ok(payload)]) as get_mock, \
             patch.object(fetch_bills.time, "sleep"):
            rows = fetch_bills.get_bill_catalog_page(api_key="test-key", page_index=2)

        self.assertEqual([r["bill_id"] for r in rows], ["PRC_B", "PRC_C"])
        self.assertEqual(get_mock.call_count, 2)

    def test_retries_on_429_and_503_and_succeeds(self):
        # (a) 일시적 상태 코드(429·503)도 지수 백오프 재시도 대상
        responses = [_http_response(429), _http_response(503), _ok(_catalog_payload([_row("PRC_D")]))]

        with patch.object(fetch_bills.httpx, "get", side_effect=responses) as get_mock, \
             patch.object(fetch_bills.time, "sleep") as sleep_mock:
            rows = fetch_bills.get_bill_catalog_page(api_key="test-key")

        self.assertEqual([r["bill_id"] for r in rows], ["PRC_D"])
        self.assertEqual(get_mock.call_count, 3)
        self.assertEqual(sleep_mock.call_count, 2)

    def test_raises_original_exception_after_max_attempts(self):
        # (b) 최대 재시도 초과 시 원래 타임아웃 예외가 그대로 전파된다
        timeout_exc = httpx.ConnectTimeout("timed out")

        with patch.object(fetch_bills.httpx, "get", side_effect=timeout_exc) as get_mock, \
             patch.object(fetch_bills.time, "sleep") as sleep_mock:
            with self.assertRaises(httpx.ConnectTimeout) as ctx:
                fetch_bills.get_bill_catalog_page(api_key="test-key")

        self.assertIs(ctx.exception, timeout_exc)
        self.assertEqual(get_mock.call_count, fetch_bills.OPENAPI_RETRY_ATTEMPTS)
        self.assertEqual(sleep_mock.call_count, fetch_bills.OPENAPI_RETRY_ATTEMPTS - 1)

    def test_does_not_retry_permanent_http_error(self):
        # (b) 404 등 영구 오류는 재시도하지 않고 즉시 raise_for_status로 전파한다
        with patch.object(fetch_bills.httpx, "get", return_value=_http_response(404)) as get_mock, \
             patch.object(fetch_bills.time, "sleep") as sleep_mock:
            with self.assertRaises(httpx.HTTPStatusError):
                fetch_bills.get_bill_catalog_page(api_key="test-key")

        self.assertEqual(get_mock.call_count, 1)
        sleep_mock.assert_not_called()

    def test_openapi_retry_uses_openapi_constants_not_likms(self):
        # 기본 재시도 횟수·타임아웃은 OPENAPI 상수를 쓴다 (LIKMS 값과 분리)
        with patch.object(fetch_bills.httpx, "get", return_value=_ok(_catalog_payload([]))) as get_mock:
            fetch_bills.get_bill_catalog_page(api_key="test-key")

        kwargs = get_mock.call_args.kwargs
        self.assertEqual(kwargs["timeout"], fetch_bills.OPENAPI_TIMEOUT)
        self.assertNotEqual(kwargs["timeout"], fetch_bills.LIKMS_TIMEOUT)


class OpenApiTimeoutSplitTest(unittest.TestCase):
    """OPENAPI_TIMEOUT connect/read/write/pool 분리 및 환경변수 설정 검증 (CKCZ-255)."""

    def test_default_timeout_separates_fast_connect_and_generous_read(self):
        timeout = fetch_bills.OPENAPI_TIMEOUT
        self.assertIsInstance(timeout, httpx.Timeout)
        self.assertEqual(timeout.connect, fetch_bills.OPENAPI_CONNECT_TIMEOUT)
        self.assertEqual(timeout.read, fetch_bills.OPENAPI_READ_TIMEOUT)
        self.assertEqual(timeout.write, fetch_bills.OPENAPI_WRITE_TIMEOUT)
        self.assertEqual(timeout.pool, fetch_bills.OPENAPI_POOL_TIMEOUT)
        self.assertLess(timeout.connect, timeout.read)
        self.assertLessEqual(timeout.connect, 20.0)
        self.assertGreaterEqual(timeout.read, 120.0)

    def test_env_overrides_configure_connect_and_read_timeouts(self):
        with patch.dict(
            os.environ,
            {
                "OPENAPI_CONNECT_TIMEOUT": "7.5",
                "OPENAPI_READ_TIMEOUT": "95.0",
                "OPENAPI_WRITE_TIMEOUT": "20.0",
                "OPENAPI_POOL_TIMEOUT": "10.0",
            },
            clear=False,
        ):
            timeout = fetch_bills._build_openapi_timeout()

        self.assertEqual(timeout.connect, 7.5)
        self.assertEqual(timeout.read, 95.0)
        self.assertEqual(timeout.write, 20.0)
        self.assertEqual(timeout.pool, 10.0)

    def test_legacy_openapi_timeout_env_falls_back_to_read_timeout(self):
        env = {k: v for k, v in os.environ.items() if k != "OPENAPI_READ_TIMEOUT"}
        env["OPENAPI_TIMEOUT"] = "150.0"
        with patch.dict(os.environ, env, clear=True):
            timeout = fetch_bills._build_openapi_timeout()

        self.assertEqual(timeout.connect, 15.0)
        self.assertEqual(timeout.read, 150.0)

    def test_explicit_timeout_argument_overrides_default_httpx_timeout(self):
        custom = httpx.Timeout(connect=3.0, read=10.0, write=5.0, pool=5.0)
        with patch.object(fetch_bills.httpx, "get", return_value=_ok(_catalog_payload([]))) as get_mock:
            fetch_bills._request_openapi_with_retry("get", CATALOG_URL, timeout=custom)

        self.assertEqual(get_mock.call_args.kwargs["timeout"], custom)


class RequestWithRetryCoreTest(unittest.TestCase):
    """_request_with_retry 공통 코어: 재시도 횟수·대기 시간 인자 분리 검증."""

    def test_backoff_delay_grows_exponentially(self):
        base_delay = 2.0
        with patch.object(fetch_bills.httpx, "get", side_effect=httpx.ConnectTimeout("timed out")), \
             patch.object(fetch_bills.time, "sleep") as sleep_mock:
            with self.assertRaises(httpx.ConnectTimeout):
                fetch_bills._request_with_retry(
                    "get", CATALOG_URL, attempts=4, timeout=1.0, base_delay=base_delay,
                )

        delays = [call.args[0] for call in sleep_mock.call_args_list]
        self.assertEqual(len(delays), 3)
        for attempt, delay in enumerate(delays, start=1):
            expected = base_delay * (2 ** (attempt - 1))
            # random.uniform(0.85, 1.15) 지터를 감안한 상하한
            self.assertGreaterEqual(delay, expected * 0.85)
            self.assertLessEqual(delay, expected * 1.15)

    def test_attempts_and_base_delay_arguments_override_constants(self):
        # 재시도 횟수·대기 시간은 인자로 분리되어 있어 테스트에서 짧게 조정 가능
        with patch.object(fetch_bills.httpx, "get", side_effect=httpx.ConnectTimeout("timed out")) as get_mock, \
             patch.object(fetch_bills.time, "sleep") as sleep_mock:
            with self.assertRaises(httpx.ConnectTimeout):
                fetch_bills._request_openapi_with_retry(
                    "get", CATALOG_URL, attempts=2, timeout=0.5,
                )

        self.assertEqual(get_mock.call_count, 2)
        self.assertEqual(sleep_mock.call_count, 1)
        first_delay = sleep_mock.call_args.args[0]
        self.assertGreaterEqual(first_delay, fetch_bills.OPENAPI_RETRY_BASE_DELAY * 0.85)
        self.assertLessEqual(first_delay, fetch_bills.OPENAPI_RETRY_BASE_DELAY * 1.15)

    def test_single_attempt_timeout_raises_without_sleep(self):
        with patch.object(fetch_bills.httpx, "get", side_effect=httpx.ReadTimeout("timed out")) as get_mock, \
             patch.object(fetch_bills.time, "sleep") as sleep_mock:
            with self.assertRaises(httpx.ReadTimeout):
                fetch_bills._request_with_retry(
                    "get", CATALOG_URL, attempts=1, timeout=1.0, base_delay=2.0,
                )

        self.assertEqual(get_mock.call_count, 1)
        sleep_mock.assert_not_called()


class NormalCollectionRegressionTest(unittest.TestCase):
    """정상 수집 회귀 없음: 재시도 계층을 거쳐도 기존 동작이 유지되는지."""

    def test_single_page_success_without_retry(self):
        payload = _catalog_payload([_row("PRC_A"), _row("PRC_B")])

        with patch.object(fetch_bills.httpx, "get", return_value=_ok(payload)) as get_mock, \
             patch.object(fetch_bills.time, "sleep") as sleep_mock:
            rows = fetch_bills.get_bill_catalog_page(api_key="test-key", page_index=1, page_size=2, age=22)

        self.assertEqual([r["bill_id"] for r in rows], ["PRC_A", "PRC_B"])
        self.assertEqual(rows[0]["proposer_kind"], "의원")
        self.assertEqual(get_mock.call_count, 1)
        sleep_mock.assert_not_called()
        self.assertEqual(get_mock.call_args.kwargs["params"]["pIndex"], 1)
        self.assertEqual(get_mock.call_args.kwargs["params"]["AGE"], 22)

    def test_catalog_pagination_walks_pages_until_info_200(self):
        # get_bill_catalog: 페이지를 순서대로 걷다가 INFO-200(빈 결과)에서 멈춘다
        page1 = _ok(_catalog_payload([_row("PRC_A"), _row("PRC_B")]))
        page2 = _ok(_catalog_payload([_row("PRC_C")]))
        empty = _ok({"RESULT": {"CODE": "INFO-200", "MESSAGE": "검색된 데이터가 없습니다."}})
        # page_size=2 → 1페이지(2건)는 계속, 2페이지(1건)에서 종료 → 3호출은 없어야 하지만
        # 안전하게 3번째 응답도 준비한다
        with patch.object(fetch_bills.httpx, "get", side_effect=[page1, page2, empty]) as get_mock, \
             patch.object(fetch_bills.time, "sleep"):
            bills = fetch_bills.get_bill_catalog(age=22, page_size=2, api_key="test-key")

        self.assertEqual([b["bill_id"] for b in bills], ["PRC_A", "PRC_B", "PRC_C"])
        self.assertEqual(get_mock.call_count, 2)
        self.assertEqual(get_mock.call_args_list[0].kwargs["params"]["pIndex"], 1)
        self.assertEqual(get_mock.call_args_list[1].kwargs["params"]["pIndex"], 2)

    def test_dlt_resource_yields_catalog_rows(self):
        # dlt bill_backlog 리소스가 정상 페이지를 그대로 yield 하는지
        # (get_bill_catalog_page는 매핑된 행을 돌려주므로 모킹도 매핑된 행을 반환)
        page1 = [fetch_bills.map_catalog_row(_row("PRC_A")),
                 fetch_bills.map_catalog_row(_row("PRC_B"))]

        with patch.object(dlt_collect, "get_bill_catalog_page", side_effect=[page1, []]):
            items = list(dlt_collect.assembly_bills(max_pages=0))

        self.assertEqual([i["bill_id"] for i in items], ["PRC_A", "PRC_B"])

    def test_dlt_resource_propagates_extraction_error(self):
        # HTTP 재시도 소진 후에는 dlt가 ResourceExtractionError로 원인을 감싸 전파한다
        # (2026-12-16 실패 실행과 동일한 실패 형태)
        timeout_exc = httpx.ConnectTimeout("timed out")

        with patch.object(dlt_collect, "get_bill_catalog_page", side_effect=timeout_exc):
            with self.assertRaises(ResourceExtractionError) as ctx:
                list(dlt_collect.assembly_bills(max_pages=0))

        cause = ctx.exception.__cause__
        self.assertIsInstance(cause, httpx.ConnectTimeout)
        self.assertIn("bill_backlog", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()

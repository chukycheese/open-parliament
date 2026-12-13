"""
NVIDIA NIM을 활용한 법률안 구조화 요약 모듈
"""
import os
import random
import threading
import time
from typing import List, Optional

import openai
from dotenv import load_dotenv
from openai import OpenAI
from pydantic import BaseModel, Field

load_dotenv()

DEFAULT_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b"
FALLBACK_MODELS = (
    "nvidia/nemotron-3.5-super-vl-120b-a12b",
    "nvidia/nemotron-3.5-lightning-30b-a3b",
    "minimaxai/minimax-m3.1-flash",
)
_UNAVAILABLE_MODELS: set[str] = set()
_UNAVAILABLE_LOCK = threading.Lock()


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


class RateLimiter:
    """전역 요청 간격 제한 (적응형).

    NIM 무료 티어는 분당 요청 수를 넘기면 429를 돌려준다. workers를 늘려도
    전체 호출 속도는 여기서 제한되므로, 동시성과 무관하게 안전한 RPM을 지킨다.
    429가 나면 간격을 늘리고(penalize), 잘 풀리면 조금씩 되돌린다(reward).
    """

    def __init__(self, rpm: float, min_rpm: float = 3.0):
        self.max_rpm = rpm if rpm and rpm > 0 else 0.0
        self.min_rpm = min_rpm
        self.rpm = self.max_rpm
        self._lock = threading.Lock()
        self._next = 0.0

    @property
    def interval(self) -> float:
        return 60.0 / self.rpm if self.rpm > 0 else 0.0

    def wait(self) -> None:
        if self.rpm <= 0:
            return
        with self._lock:
            # 워커들이 같은 슬롯에 몰리지 않도록 간격에 지터를 더한다 (1.0~1.2배)
            interval = self.interval * random.uniform(1.0, 1.2)
            now = time.monotonic()
            slot = max(now, self._next)
            self._next = slot + interval
            delay = slot - now
        if delay > 0:
            time.sleep(delay)

    def penalize(self, factor: float = 0.85) -> None:
        """429 발생 — 요청 간격을 늘린다 (최소 min_rpm까지)."""
        if self.rpm <= 0:
            return
        with self._lock:
            self.rpm = max(self.min_rpm, self.rpm * factor)

    def reward(self, factor: float = 1.03) -> None:
        """성공 — 원래 RPM으로 서서히 회복."""
        if self.rpm <= 0:
            return
        with self._lock:
            self.rpm = min(self.max_rpm, self.rpm * factor)


# 총 요청 속도 상한 (환경변수 NVIDIA_RPM으로 조정)
# 40 RPM에서도 429가 폭주했으므로 기본값은 보수적으로 20 (이슈 #7)
_LIMITER = RateLimiter(_env_float("NVIDIA_RPM", 20))


def _is_rate_limit(exc: Exception) -> bool:
    return isinstance(exc, openai.RateLimitError) or "429" in str(exc)


def _retry_after(exc: Exception):
    """429 응답의 Retry-After(초) 헤더. 없으면 None."""
    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", None)
    if not headers:
        return None
    try:
        raw = headers.get("retry-after") or headers.get("Retry-After")
    except Exception:
        return None
    if raw is None:
        return None
    try:
        return max(0.0, float(str(raw).strip()))
    except (TypeError, ValueError):
        return None


def _parse_with_retry(client: OpenAI, **kwargs):
    """레이트리밋·일시 오류를 지수 백오프로 재시도한다."""
    attempts = max(1, int(_env_float("NVIDIA_API_ATTEMPTS", 4)))
    max_backoff = _env_float("NVIDIA_RETRY_MAX", 30.0)

    for attempt in range(1, attempts + 1):
        _LIMITER.wait()
        try:
            completion = client.beta.chat.completions.parse(**kwargs)
            _LIMITER.reward()
            return completion
        except openai.RateLimitError as exc:
            _LIMITER.penalize()
            if attempt == attempts:
                raise
            retry_after = _retry_after(exc)
            if retry_after is not None:
                delay = min(retry_after, max_backoff * 2)
            else:
                delay = min(max_backoff, 5.0 * 2 ** (attempt - 1))
            delay += random.uniform(0, delay * 0.25)
            print(f"  ⏳ 429 레이트리밋 ({attempt}/{attempts - 1})"
                  f" — {delay:.1f}s 대기 (RPM↓ {_LIMITER.rpm:.0f})")
            time.sleep(delay)
        except (openai.APIConnectionError, openai.InternalServerError) as exc:
            if attempt == attempts:
                raise
            delay = min(30.0, 2.0 * 2 ** (attempt - 1)) + random.uniform(0, 1)
            print(f"  ⏳ API 일시 오류 {type(exc).__name__} ({attempt}/{attempts - 1}) — {delay:.1f}s 대기")
            time.sleep(delay)
        except openai.APIStatusError as exc:
            if exc.status_code not in (500, 502, 503, 504) or attempt == attempts:
                raise
            delay = min(30.0, 2.0 * 2 ** (attempt - 1)) + random.uniform(0, 1)
            print(f"  ⏳ API {exc.status_code} 오류 ({attempt}/{attempts - 1}) — {delay:.1f}s 대기")
            time.sleep(delay)

class StakeholderImpact(BaseModel):
    citizens: str = Field(description="일반 시민에게 적용되는 권리, 의무, 혜택 또는 영향 (1문장, 120자 이내)")
    industry: str = Field(description="관련 산업/기업에 적용되는 지원 요건 또는 규제 의무 (1문장, 120자 이내)")

class BillSummary(BaseModel):
    bill_name: str = Field(description="법안명")
    one_line_summary: str = Field(description="법안의 핵심 취지와 목적을 설명하는 1문장 요약 (150자 이내)")
    key_points: List[str] = Field(description="주요 변경/도입 사항. 정확히 3개, 각 항목 100자 이내")
    stakeholder_impact: StakeholderImpact
    issues_and_debates: str = Field(description="법안 제정/개정에 따라 발생하는 주요 쟁점이나 찬반 논점 (250자 이내)")
    tags: List[str] = Field(description="키워드 태그 3~5개 (예: #태그)")

INSTRUCTION = """
대한민국 국회 법률안의 [제안이유], [핵심·쟁점 조문 발췌], [주요 조문 목차] 등 원문 텍스트를 분석하여 구조화된 데이터로 추출하세요.

[지침]
1. 과장이나 주관적 수식어를 배제하고, 원문에 근거하여 중립적이고 명확한 사실 위주로 작성하세요.
2. 전문 법률 용어는 일상적인 표현으로 바꾸어 기술하세요.
3. 분량을 반드시 지키세요.
   - one_line_summary: 150자 이내 1문장
   - key_points: 정확히 3개, 각 100자 이내
   - stakeholder_impact.citizens / industry: 각 1문장, 120자 이내
   - issues_and_debates: 250자 이내
   - tags: 3~5개
4. 작성 지침이나 요약 과정에 대한 메타 발언(예: '제시된 법안', '지침에 따라') 없이 법안의 내용과 쟁점만 직접 서술하세요.
5. [핵심·쟁점 조문 발췌]나 본문에 노동(근로시간·기간제·파견 등)·환경·토지·세제·지배구조·타법 적용 배제 같은 구체적 특례나 제한 조항이 있으면, 제안이유에 없더라도 key_points와 issues_and_debates에 반드시 구체적으로 반영하세요.
"""

def get_nim_client(api_key: Optional[str] = None) -> OpenAI:
    key = api_key or os.getenv("NVIDIA_API_KEY")
    if not key or key == "your_nvidia_api_key_here":
        raise ValueError("NVIDIA_API_KEY가 설정되지 않았습니다. .env 파일을 확인해주세요.")
    
    base_url = os.getenv("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1")
    return OpenAI(base_url=base_url, api_key=key)


def _is_model_unavailable(exc: Exception) -> bool:
    """NIM 엔드포인트가 DEGRADED/미존재(400/404) 상태일 때만 True."""
    if isinstance(exc, openai.RateLimitError):
        return False
    if not isinstance(exc, openai.APIStatusError) or exc.status_code not in (400, 404):
        return False
    detail = f"{exc} {getattr(exc, 'body', '') or ''}".lower()
    return "degraded" in detail or "not found" in detail


def _extra_body_for_model(model_name: str) -> Optional[dict]:
    """Nemotron 3.5 계열의 추론 지연(thinking)을 기본 비활성화해 응답 속도를 확보한다."""
    if model_name.startswith("nvidia/nemotron-3.5-") and os.getenv("NVIDIA_ENABLE_THINKING") != "1":
        return {"chat_template_kwargs": {"enable_thinking": False}}
    return None


def _mark_model_unavailable(model_name: str) -> None:
    with _UNAVAILABLE_LOCK:
        _UNAVAILABLE_MODELS.add(model_name)


def _candidate_models(primary: str) -> List[str]:
    raw_fallbacks = os.getenv("NVIDIA_FALLBACK_MODELS")
    fallbacks = (
        [m.strip() for m in raw_fallbacks.split(",") if m.strip()]
        if raw_fallbacks is not None
        else list(FALLBACK_MODELS)
    )
    ordered: List[str] = []
    for m in [primary, *fallbacks]:
        if m and m not in ordered:
            ordered.append(m)
    with _UNAVAILABLE_LOCK:
        available = [m for m in ordered if m not in _UNAVAILABLE_MODELS]
    return available or ordered


def summarize_bill(bill_name: str, raw_text: str, client: Optional[OpenAI] = None,
                   usage_sink: Optional[list] = None,
                   model: Optional[str] = None) -> BillSummary:
    nim_client = client or get_nim_client()
    primary_model = model or os.getenv("NVIDIA_MODEL") or DEFAULT_MODEL
    candidates = _candidate_models(primary_model)

    prompt = f"[법안명] {bill_name}\n\n[내용]\n{raw_text}"
    base_messages = [
        {"role": "system", "content": INSTRUCTION},
        {"role": "user", "content": prompt},
    ]

    from summary_lint import autofix, lint

    max_attempts = 4
    last_error = None
    for idx, active_model in enumerate(candidates):
        extra_body = _extra_body_for_model(active_model)
        correction_messages: List[dict] = []
        had_parse_none = False
        for attempt in range(max_attempts):
            try:
                call_kwargs = {
                    "model": active_model,
                    "messages": base_messages + correction_messages,
                    "response_format": BillSummary,
                    # lint 교정 시 온도를 낮춰 장황한 재반복을 줄이고, 파싱 실패 시에만 살짝 높인다
                    "temperature": 0.2 if attempt == 0 else (0.35 if had_parse_none else 0.15),
                }
                if extra_body is not None:
                    call_kwargs["extra_body"] = extra_body

                completion = _parse_with_retry(nim_client, **call_kwargs)
                if usage_sink is not None and getattr(completion, "usage", None):
                    usage_sink.append({
                        "prompt_tokens": completion.usage.prompt_tokens,
                        "completion_tokens": completion.usage.completion_tokens,
                        "total_tokens": completion.usage.total_tokens,
                    })
                summary = completion.choices[0].message.parsed
                if summary is None:
                    last_error = "파싱 실패"
                    had_parse_none = True
                    correction_messages = []
                    print(f"⚠️ 파싱 실패 (시도 {attempt + 1}/{max_attempts}) — 재시도")
                    continue
                had_parse_none = False
                for fix in autofix(summary):
                    print(f"  🔧 lint autofix [{fix.field}] {fix.message}")
                issues = lint(summary)
                hard = [i for i in issues if i.hard]
                for i in issues:
                    if not i.hard:
                        print(f"  ⚠️ lint warn [{i.field}] {i.message}")
                if not hard:
                    return summary
                last_error = "; ".join(f"{i.code}:{i.field}" for i in hard)
                violations = "; ".join(f"{i.field}({i.message})" for i in hard)
                correction_messages = [
                    {"role": "assistant", "content": summary.model_dump_json()},
                    {
                        "role": "user",
                        "content": (
                            f"이전 응답이 다음 분량·형식 기준을 위반했습니다: {violations}. "
                            "위반한 항목은 핵심 쟁점만 남기고 현재보다 30% 이상 짧게(1~2문장) "
                            "대폭 압축해 다시 출력하세요."
                        ),
                    },
                ]
                print(f"⚠️ lint 위반 (시도 {attempt + 1}/{max_attempts}): {last_error} — 교정 재시도")
            except openai.RateLimitError:
                # _parse_with_retry에서 이미 429 재시도를 소진했으므로 lint 루프가 재호출을 증폭하지 않게 즉시 전파
                raise
            except Exception as exc:
                last_error = str(exc)
                if _is_model_unavailable(exc):
                    _mark_model_unavailable(active_model)
                    if idx + 1 < len(candidates):
                        print(f"⚠️ 모델 사용 불가 ({active_model}): {exc} — {candidates[idx + 1]} 로 전환")
                        break
                print(f"⚠️ NIM API 호출 실패 (시도 {attempt + 1}/{max_attempts}): {exc}")
        else:
            # 해당 모델로 시도 소진 (DEGRADED/404 전환이 아니었으므로 종료)
            break
    raise RuntimeError(f"AI 요약 실패 (lint/API): {last_error}")
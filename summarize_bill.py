"""
NVIDIA NIM을 활용한 법률안 구조화 요약 모듈
"""
import os
from typing import List, Optional
from dotenv import load_dotenv
from openai import OpenAI
from pydantic import BaseModel, Field

load_dotenv()

class StakeholderImpact(BaseModel):
    citizens: str = Field(description="일반 시민에게 적용되는 권리, 의무, 혜택 또는 영향")
    industry: str = Field(description="관련 산업/기업에 적용되는 지원 요건 또는 규제 의무")

class BillSummary(BaseModel):
    bill_name: str = Field(description="법안명")
    one_line_summary: str = Field(description="법안의 핵심 취지와 목적을 설명하는 1문장 요약")
    key_points: List[str] = Field(description="주요 변경/도입 사항 3가지")
    stakeholder_impact: StakeholderImpact
    issues_and_debates: str = Field(description="법안 제정/개정에 따라 발생하는 주요 쟁점이나 찬반 논점")
    tags: List[str] = Field(description="키워드 태그 목록 (예: #태그)")

INSTRUCTION = """
제시된 대한민국 국회 법률안의 [제안이유] 및 [주요내용] 텍스트를 분석하여 구조화된 데이터로 추출하세요.

[지침]
1. 과장이나 주관적 수식어를 배제하고, 원문에 근거하여 중립적이고 명확한 사실 위주로 작성하세요.
2. 전문 법률 용어는 일상적인 표현으로 바꾸어 기술하세요.
"""

def get_nim_client(api_key: Optional[str] = None) -> OpenAI:
    key = api_key or os.getenv("NVIDIA_API_KEY")
    if not key or key == "your_nvidia_api_key_here":
        raise ValueError("NVIDIA_API_KEY가 설정되지 않았습니다. .env 파일을 확인해주세요.")
    
    base_url = os.getenv("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1")
    return OpenAI(base_url=base_url, api_key=key)

def summarize_bill(bill_name: str, raw_text: str, client: Optional[OpenAI] = None) -> BillSummary:
    nim_client = client or get_nim_client()
    model_name = os.getenv("NVIDIA_MODEL", "meta/llama-3.3-70b-instruct")

    prompt = f"[법안명] {bill_name}\\n\\n[내용]\\n{raw_text}"

    try:
        completion = nim_client.beta.chat.completions.parse(
            model=model_name,
            messages=[
                {"role": "system", "content": INSTRUCTION},
                {"role": "user", "content": prompt}
            ],
            response_format=BillSummary,
            temperature=0.2,
        )
        return completion.choices[0].message.parsed
    except Exception as e:
        print(f"⚠️ NIM API 호출 실패: {e}")
        raise RuntimeError("AI 요약 실패") from e
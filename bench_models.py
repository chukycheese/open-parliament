"""
요약 모델 A/B 벤치마크 (CKCZ-77)

같은 법안·같은 프롬프트로 여러 NIM 모델을 비교한다. DB에는 저장하지 않는다.

사용:
    python bench_models.py --sample 5 --models nvidia/nemotron-3.5-lightning-30b-a3b,nvidia/nemotron-3.5-bolt-e4b
"""
import argparse
import time

from dotenv import load_dotenv

from db import get_backlog_batch, init_backlog_table, sync_analyzed_backlog
from fetch_bills import extract_bill_text
from summarize_bill import get_nim_client, summarize_bill
from summary_lint import lint

load_dotenv()

DEFAULT_MODELS = [
    "nvidia/nemotron-3.5-lightning-30b-a3b",
    "nvidia/nemotron-3.5-bolt-e4b",
    "z-ai/glm-5.3-flash",
]


def run_model(model: str, bills: list, texts: dict, client) -> dict:
    rows = []
    started = time.monotonic()
    for bill in bills:
        usage: list = []
        t0 = time.monotonic()
        try:
            summary = summarize_bill(
                bill_name=bill["bill_name"],
                raw_text=texts[bill["bill_id"]],
                client=client,
                usage_sink=usage,
                model=model,
            )
            warnings = [i for i in lint(summary) if not i.hard]
            rows.append({
                "ok": True,
                "seconds": time.monotonic() - t0,
                "usage": usage,
                "summary": summary.model_dump(),
                "warnings": len(warnings),
            })
        except Exception as exc:
            rows.append({
                "ok": False,
                "seconds": time.monotonic() - t0,
                "usage": usage,
                "error": str(exc)[:160],
            })

    elapsed = time.monotonic() - started
    ok = [r for r in rows if r["ok"]]
    tokens = sum(u.get("total_tokens", 0) for r in rows for u in r["usage"])
    prompt_tokens = sum(u.get("prompt_tokens", 0) for r in rows for u in r["usage"])
    completion_tokens = sum(u.get("completion_tokens", 0) for r in rows for u in r["usage"])
    key_counts = [len(r["summary"]["key_points"]) for r in ok]
    one_line = [len(r["summary"]["one_line_summary"]) for r in ok]

    return {
        "model": model,
        "ok": len(ok),
        "failed": len(rows) - len(ok),
        "elapsed": elapsed,
        "avg_seconds": elapsed / max(len(rows), 1),
        "tokens": tokens,
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "tokens_per_bill": tokens / max(len(rows), 1),
        "key_points": dict(sorted({k: key_counts.count(k) for k in set(key_counts)}.items())),
        "one_line_max": max(one_line) if one_line else 0,
        "warnings": sum(r.get("warnings", 0) for r in ok),
        "errors": [r["error"] for r in rows if not r["ok"]][:3],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="요약 모델 A/B 벤치마크")
    parser.add_argument("--sample", type=int, default=5)
    parser.add_argument("--models", default=",".join(DEFAULT_MODELS))
    args = parser.parse_args()

    models = [m.strip() for m in args.models.split(",") if m.strip()]

    init_backlog_table()
    sync_analyzed_backlog()
    bills = get_backlog_batch("pending", limit=args.sample)
    if not bills:
        print("비교할 pending 법안이 없습니다.")
        return 0

    print(f"표본 {len(bills)}건 원문 추출 중...")
    texts = {}
    for bill in bills:
        res = extract_bill_text(bill["bill_id"])
        if res.ok:
            texts[bill["bill_id"]] = res.text
    bills = [b for b in bills if b["bill_id"] in texts]
    print(f"원문 확보 {len(bills)}건\n")

    client = get_nim_client()
    results = []
    for model in models:
        print(f"▶ {model}")
        result = run_model(model, bills, texts, client)
        results.append(result)
        print(f"  성공 {result['ok']}/{len(bills)} | {result['avg_seconds']:.1f}s/건 "
              f"| {result['tokens_per_bill']:,.0f} tokens/건\n")

    print("\n" + "=" * 78)
    print(f"{'model':46} {'성공':>5} {'초/건':>7} {'토큰/건':>9} {'kp분포':>14}")
    print("-" * 78)
    for r in results:
        kp = ",".join(f"{k}x{v}" for k, v in r["key_points"].items())
        print(f"{r['model']:46} {r['ok']:>2}/{len(bills):<2} {r['avg_seconds']:>7.1f} "
              f"{r['tokens_per_bill']:>9,.0f} {kp:>14}")
    print("=" * 78)

    for r in results:
        if r["errors"]:
            print(f"\n{r['model']} 오류 예시:")
            for err in r["errors"]:
                print(f"  - {err}")

    best = max(results, key=lambda r: (r["ok"], -r["tokens_per_bill"]))
    print(f"\n최다 성공: {best['model']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

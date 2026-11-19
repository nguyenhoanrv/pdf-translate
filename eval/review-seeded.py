"""Bài test gieo lỗi cho lượt soát: biên tập viên có bắt được lỗi nghĩa không, và có sửa bậy đoạn đúng không.

Lấy các đoạn trong eval/passages.json và bản dịch eval/outputs/<system>.json làm "bản đúng". Với mỗi đoạn tạo:
  - clean:    giữ nguyên (đo tỷ lệ sửa bậy)
  - number:   đổi một con số (nếu đoạn có số)
  - word:     đổi một chữ làm đổi nghĩa ("máy"→"máu", "trái"→"phải", "tăng"→"giảm", "hai chiều"→"một chiều", "không"→bỏ)
  - omission: bỏ câu cuối
Mỗi ca chạy REVIEW_PROMPT của vilayer/proxy.py ở chế độ một đoạn, rồi kiểm tra lỗi đã được sửa chưa.

Dùng: spike/with-env.sh uv run --python 3.12 --with openai python -I eval/review-seeded.py [--system vi-layer-v1] [--workers 4]
"""
import argparse
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "vilayer"))
from proxy import REVIEW_PROMPT, acceptable  # noqa: E402

WORD_SWAPS = [("dịch máy", "dịch máu"), ("hai chiều", "một chiều"), ("bên trái", "bên phải"), ("trái", "phải"), ("tăng", "giảm"), ("ít hơn", "nhiều hơn"), ("không ", "")]


def seed_cases(pid: str, src: str, good: str):
    cases = [{"id": pid, "kind": "clean", "draft": good, "check": lambda out, g=good: norm(out) == norm(g)}]
    m = re.search(r"\d+(?:[.,]\d+)?", good)
    if m:
        bad_num = m.group(0)[::-1] if m.group(0)[::-1] != m.group(0) else m.group(0) + "0"
        draft = good[: m.start()] + bad_num + good[m.end() :]
        cases.append({"id": pid, "kind": "number", "draft": draft, "seeded": bad_num, "check": lambda out, g=m.group(0), b=bad_num: g in out and b not in out})
    for a, b in WORD_SWAPS:
        if a in good:
            draft = good.replace(a, b, 1)
            cases.append({"id": pid, "kind": "word", "draft": draft, "seeded": f"{a}→{b}", "check": lambda out, a=a, b=b, g=good: norm(out).count(norm(a)) == norm(g).count(norm(a))})
            break
    sentences = re.split(r"(?<=[.!?])\s+", good.strip())
    if len(sentences) >= 3:
        draft = " ".join(sentences[:-1])
        cases.append({"id": pid, "kind": "omission", "draft": draft, "seeded": sentences[-1][:40], "check": lambda out, last=sentences[-1]: norm(last[:25]) in norm(out)})
    return cases


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.strip().lower())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--system", default="vi-layer-v1")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--model")
    args = ap.parse_args()
    from openai import OpenAI

    client = OpenAI(api_key=os.environ["OPENROUTER_API_KEY"], base_url=os.environ.get("LLM_BASE_URL", "https://openrouter.ai/api/v1"))
    model = args.model or os.environ.get("REVIEW_MODEL") or os.environ.get("LLM_MODEL", "deepseek/deepseek-chat")
    passages = {p["id"]: p["text"] for p in json.loads((ROOT / "eval/passages.json").read_text(encoding="utf-8"))}
    good = json.loads((ROOT / f"eval/outputs/{args.system}.json").read_text(encoding="utf-8"))["translations"]
    cases = [c for pid, src in passages.items() if pid in good for c in seed_cases(pid, src, good[pid])]
    sysprompt = (ROOT / "eval/prompts/pdf-system-vi.txt").read_text(encoding="utf-8")

    def run(case):
        request = f"{sysprompt}\n\n## Output\nOutput ONLY the translated vi text.\n\nNow translate the following text:\n\n{passages[case['id']]}"
        resp = client.chat.completions.create(model=model, temperature=0.0, messages=[{"role": "user", "content": REVIEW_PROMPT.format(request=request, draft=case["draft"])}])
        out = (resp.choices[0].message.content or "").strip()
        reason = acceptable(passages[case["id"]], case["draft"], out)
        case["guard"] = reason  # None = chốt chặn của proxy cho qua
        if reason is not None:
            out = case["draft"]  # proxy sẽ trả lại nháp
        case["out"] = out
        case["changed"] = norm(out) != norm(case["draft"])
        case["ok"] = bool(case["check"](out))
        return case

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        results = list(pool.map(run, cases))
    by_kind = {}
    for c in results:
        k = by_kind.setdefault(c["kind"], {"n": 0, "ok": 0, "changed": 0})
        k["n"] += 1
        k["ok"] += c["ok"]
        k["changed"] += c["changed"]
        k["guarded"] = k.get("guarded", 0) + (c["guard"] is not None)
    print(f"model={model}, {len(results)} ca")
    for kind, k in by_kind.items():
        label = "không sửa bậy" if kind == "clean" else "bắt được lỗi"
        print(f"  {kind:9s} {label}: {k['ok']}/{k['n']}  (đổi nội dung: {k['changed']}, chốt chặn trả lại nháp: {k['guarded']})")
    print("--- ca thất bại:")
    for c in results:
        if not c["ok"]:
            print(f"  [{c['kind']}] {c['id']} gieo={c.get('seeded','')!r} chốt={c['guard']} | ra: {c['out'][:140]!r}")
    (ROOT / "eval/rounds/review-seeded.json").write_text(json.dumps([{k: v for k, v in c.items() if k != "check"} for c in results], ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()

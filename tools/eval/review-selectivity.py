"""Đo xem luật "chỉ soát đoạn có chữ số hoặc dài" tiết kiệm được bao nhiêu và bỏ lỡ bao nhiêu sửa có ích.

Đọc các dòng `status: items` trong review.jsonl (mỗi đoạn đã soát có độ dài nguồn, cờ có chữ số thật sự và cờ có được sửa),
nên chạy trên log của một lần dịch thật (hoặc lần chạy stub để lấy phân bố độ dài, khi đó cột "sửa" luôn bằng 0).

Dùng:  uv run python tools/eval/review-selectivity.py /tmp/cost/final-bert/review.jsonl [...]
Mỗi hàng là một ngưỡng độ dài T: đoạn KHÔNG có chữ số và ngắn hơn T ký tự sẽ không được soát.
Cột "tiết kiệm" là phần ký tự nguồn không phải soát (xấp xỉ phần token vào của lượt soát); "bỏ lỡ" là số sửa đã được chấp nhận
nằm trong các đoạn bị bỏ qua. Plan chọn ngưỡng khi tiết kiệm trên 20% mà bỏ lỡ tối đa 10%.
"""
import json
import sys
from pathlib import Path

THRESHOLDS = (0, 80, 150, 250, 400, 10**9)  # 10**9: bỏ soát mọi đoạn không có chữ số


def load_items(paths: list[str]) -> list[dict]:
    items = []
    for path in paths:
        for line in Path(path).read_text(encoding="utf-8").splitlines():
            record = json.loads(line)
            if record.get("status") == "items":
                items += record["items"]
    return items


def main(paths: list[str]) -> int:
    if not paths:
        print(__doc__)
        return 2
    items = load_items(paths)
    if not items:
        print("review.jsonl không có dòng status=items (chạy bằng bản pdf-translate có ghi log từng đoạn).")
        return 1
    total_chars = sum(i["src_chars"] for i in items) or 1
    useful = sum(i["changed"] for i in items)
    print(f"{len(items)} đoạn đã soát, {total_chars} ký tự nguồn, {sum(i['has_digit'] for i in items)} đoạn có chữ số, {useful} sửa được chấp nhận")
    print("| ngưỡng T (ký tự) | đoạn bỏ qua | tiết kiệm | sửa bị bỏ lỡ |")
    print("|---|---|---|---|")
    for t in THRESHOLDS:
        skipped = [i for i in items if not i["has_digit"] and i["src_chars"] < t]
        missed = sum(i["changed"] for i in skipped)
        label = "mọi đoạn không có số" if t == 10**9 else str(t)
        saved = sum(i["src_chars"] for i in skipped) / total_chars
        missed_text = f"{missed}/{useful}" + (f" ({missed / useful:.0%})" if useful else "")
        print(f"| {label} | {len(skipped)}/{len(items)} | {saved:.1%} | {missed_text} |")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

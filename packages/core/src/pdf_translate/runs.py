"""Sổ lần chạy `runs.jsonl` trong thư mục kết quả: mỗi lần dịch, dịch thêm hay dựng lại (kể cả lỗi và bị hủy) ghi đúng một dòng.

`result.json` bị ghi đè sau mỗi lần dựng lại hay dịch thêm và lần chạy lỗi không giữ số tiền, nên Thống kê và ước tính của app đọc sổ này.
File chỉ được ghi nối, không bao giờ bị xóa hay viết lại. Lần chạy bị từ chối ngay ở bước kiểm đầu vào (ví dụ dựng lại khi chưa có bản dịch,
dịch thêm trang đã dịch) không ghi. Mỗi dòng:
  run_id, kind (translate|append|rebuild), status (ok|error|cancelled), started_at, finished_at, model, review_model (null khi tắt soát),
  pages (chuỗi trang của lần chạy, số từ 1), page_count, chars (số ký tự lớp chữ của các trang đó, đơn vị của bộ đếm trong ocr.py),
  usage {glossary, draft, review} (mỗi lượt: prompt_tokens, completion_tokens, calls, cost_usd), cost_usd (null khi có lượt không biết giá),
  timing (ocr_s, glossary_s, translate_s, map_s luôn có, null khi bước đó không chạy; cùng các bước đo được khác), reviewed_items,
  changed_items.

Hình dạng một dòng: packages/contracts/schema/runs.schema.json (model `contracts.runs.RunRecord`). Dòng được dựng tay, không qua
`contracts_io.dump`: `cost_usd` là số nguyên `0` khi chưa có lượt nào gọi LLM, model sẽ ghi thành `0.0`.
"""

import json
import os
import secrets
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

from .contracts_io import RunResult, result_data

LEDGER_FILE = "runs.jsonl"
KINDS = ("translate", "append", "rebuild")
PASSES = ("glossary", "draft", "review")
TIMING_KEYS = ("ocr_s", "glossary_s", "translate_s", "map_s")


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def new_run_id() -> str:
    """Mã lần chạy: thời điểm bắt đầu (sắp theo thứ tự được) cộng phần ngẫu nhiên để hai lần chạy cùng giây không trùng."""
    return f"{datetime.now():%Y%m%dT%H%M%S}-{secrets.token_hex(3)}"


def usage_of(llms: dict[str, Any]) -> tuple[dict[str, dict], float | None]:
    """(usage từng lượt, tổng USD) của các `LLM`. Lượt không có lời gọi không tính; có lượt không biết giá thì tổng là None.

    Đọc `usage` không lấy khóa của LLM (`_throttle` ngủ khi giữ khóa); mỗi phép cộng vào `usage` đã nằm trong khóa nên số chỉ tăng."""
    usage = {name: llm.usage_report() for name, llm in llms.items()}
    costs = [u["cost_usd"] for u in usage.values() if u["calls"]]
    return usage, None if any(c is None for c in costs) else round(sum(costs), 6)


@dataclass
class Run:
    """Một lần chạy của lệnh `translate`, từ lúc bắt đầu tới dòng trong sổ. `home` là thư mục kết quả thật (lần dịch thêm hay dựng lại
    chạy bên trong một thư mục tạm, nhưng sổ, phần dở dang và `result.json` thuộc về `home`)."""

    kind: str
    home: Path | None
    model: str | None = None
    review_model: str | None = None
    fresh: bool = False  # "Dịch lại từ đầu" (--ignore-cache): bỏ phần dở dang của lần trước
    run_id: str = field(default_factory=new_run_id)
    started_at: str = field(default_factory=now_iso)
    llms: dict[str, Any] = field(default_factory=dict)  # glossary, draft, review: gán khi lần chạy bên trong tạo LLM
    result: RunResult | dict[str, Any] | None = None  # result của lần chạy bên trong (timing, proxy_stats); test gán thẳng một dict
    pages: str = ""
    page_count: int = 0
    chars: int = 0
    resume: Any = None  # ResumeStore của lần chạy, khi đã mở
    started: bool = False  # đã qua kiểm đầu vào và bắt đầu làm; lần bị từ chối trước đó không ghi vào sổ

    def cost(self) -> float | None:
        return usage_of(self.llms)[1]

    def record(self, status: str) -> dict:
        usage, cost = usage_of(self.llms)
        zero = {"prompt_tokens": 0, "completion_tokens": 0, "calls": 0, "cost_usd": 0.0}
        result = result_data(self.result) if isinstance(self.result, RunResult) else self.result or {}
        timing: dict[str, float | None] = {k: v for k, v in (result.get("timing") or {}).items() if isinstance(v, (int, float))}
        for key in TIMING_KEYS:
            timing.setdefault(key, None)
        stats = result.get("proxy_stats") or {}
        return {
            "run_id": self.run_id,
            "kind": self.kind,
            "status": status,
            "source_lang": result.get("source_lang") or "en",
            "started_at": self.started_at,
            "finished_at": now_iso(),
            "model": self.model,
            "review_model": self.review_model,
            "pages": self.pages,
            "page_count": self.page_count,
            "chars": self.chars,
            "usage": {name: usage.get(name, dict(zero)) for name in PASSES},
            "cost_usd": cost,
            "timing": timing,
            "reviewed_items": int(stats.get("reviewed_items", 0)),
            "changed_items": int(stats.get("changed_items", 0)),
        }

    def write(self, status: str) -> dict | None:
        """Ghi nối một dòng vào `home/runs.jsonl`. Lần chạy bị từ chối ngay ở bước kiểm đầu vào (chưa làm gì, chưa tốn gì) không ghi."""
        if not self.started or self.home is None or not self.home.is_dir():
            return None
        record = self.record(status)
        line = (json.dumps(record, ensure_ascii=False) + "\n").encode("utf-8")
        fd = os.open(self.home / LEDGER_FILE, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o644)
        try:
            os.write(fd, line)  # một lần ghi O_APPEND: dòng không bị xen với lần ghi khác
        finally:
            os.close(fd)
        return record

"""Chỗ người dùng sửa, được áp ở MỌI lần chạy: bản dịch của từng đoạn (`overrides.json`) và thuật ngữ (`glossary-user.csv`).

App chỉ ghi hai file này (qua lệnh Rust có kiểu); lõi đọc chúng. Hai file nằm cạnh bản dịch nên không bị lượt 0 hay `--ignore-cache` ghi đè.

  overrides.json     {"version": 1, "items": {paragraph_id: {"source_key", "src_text", "translation"}}}
                     `source_key` là khóa của chữ nguồn proxy nhận (xem memory.source_key); `src_text` chỉ để người đọc file hiểu.
  glossary-user.csv  source,target,tgt_lng (cùng dạng bảng thuật ngữ của lượt 0); mỗi dòng là một thuật ngữ người dùng đã sửa hoặc thêm.
  glossary-user.applied.json  ảnh chụp bảng người dùng ở lần chạy thành công gần nhất, để lần dựng lại sau biết thuật ngữ nào đã đổi.
"""

import csv
import json
from pathlib import Path

from .cjk import strip_cjk_spaces
from .contracts.glossary_user_applied import AppliedGlossaryFile
from .contracts.overrides import OverrideItem
from .contracts_io import dump, field_valid
from .glossary import norm
from .memory import atomic_write_text
from .review import override_problem  # noqa: F401 - chốt chặn bản sửa tay nằm ở review.py vì proxy cũng dùng

OVERRIDES_FILE = "overrides.json"
USER_GLOSSARY_FILE = "glossary-user.csv"
APPLIED_FILE = "glossary-user.applied.json"


def _override_usable(it: object) -> bool:
    """Mục có đủ hai trường lõi dùng (`source_key`, `translation`) đúng kiểu của schema. `src_text` chỉ để người đọc file nên không kiểm."""
    return isinstance(it, dict) and all(field_valid(OverrideItem, name, it.get(name)) for name in ("source_key", "translation"))


def load_overrides(out_dir: Path, sources: dict[str, str] | None = None) -> tuple[dict[str, str], list[dict]]:
    """(source_key -> bản dịch, các mục bị từ chối). `sources` (key -> chữ nguồn có placeholder, lấy từ bộ nhớ dịch) để kiểm chốt chặn;
    không có chữ nguồn thì mục được nhận mà chưa kiểm (app đã kiểm trước khi lưu). File thiếu hoặc hỏng thì không có ghi đè nào."""
    try:
        data = json.loads((out_dir / OVERRIDES_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}, []
    items = data.get("items") if isinstance(data, dict) else None
    if not isinstance(items, dict):
        return {}, []
    accepted: dict[str, str] = {}
    rejected: list[dict] = []
    for pid, it in items.items():
        if not _override_usable(it):
            rejected.append({"id": str(pid), "reason": "mục sai dạng"})
            continue
        key, text = it["source_key"], it["translation"].strip()
        reason = override_problem((sources or {}).get(key), text)
        if reason:
            rejected.append({"id": str(pid), "reason": reason})
        else:
            accepted[key] = text
    return accepted, rejected


def ids_by_key(out_dir: Path) -> dict[str, str]:
    """source_key -> mã đoạn trong overrides.json, để báo bản sửa bị từ chối theo mã đoạn mà người dùng thấy."""
    try:
        items = json.loads((out_dir / OVERRIDES_FILE).read_text(encoding="utf-8")).get("items", {})
        return {
            it["source_key"]: str(pid)
            for pid, it in items.items()
            if isinstance(it, dict) and field_valid(OverrideItem, "source_key", it.get("source_key"))
        }
    except (OSError, ValueError, AttributeError):
        return {}


def load_user_glossary(out_dir: Path) -> dict[str, tuple[str, str]]:
    """norm(source) -> (source, target) từ `glossary-user.csv`; thiếu hoặc hỏng thì rỗng."""
    path = out_dir / USER_GLOSSARY_FILE
    terms: dict[str, tuple[str, str]] = {}
    try:
        with open(path, encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                src, tgt = (row.get("source") or "").strip(), (row.get("target") or "").strip()
                if src and tgt:
                    terms[norm(src)] = (src, tgt)
    except (OSError, csv.Error, UnicodeDecodeError):
        return {}
    return terms


def merge_glossary(base_csv: Path, user: dict[str, tuple[str, str]], out_csv: Path) -> int:
    """Ghi bảng hiệu lực = bảng của lượt 0 (`base_csv`) với các dòng người dùng đè lên cùng thuật ngữ và thêm các thuật ngữ mới. Trả về số
    dòng."""
    rows: dict[str, tuple[str, str]] = {}
    try:
        with open(base_csv, encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                src, tgt = (row.get("source") or "").strip(), (row.get("target") or "").strip()
                if src and tgt:
                    rows[norm(src)] = (src, tgt)
    except OSError:
        pass
    rows.update(user)
    out_csv.parent.mkdir(parents=True, exist_ok=True)
    with open(out_csv, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["source", "target", "tgt_lng"])
        for src, tgt in rows.values():
            w.writerow([src, tgt, "vi"])
    return len(rows)


def changed_terms(current: dict[str, tuple[str, str]], applied: dict[str, tuple[str, str]]) -> list[str]:
    """Thuật ngữ nguồn đã đổi so với lần chạy trước: thêm mới, đổi bản dịch hoặc bị xóa khỏi bảng người dùng."""
    changed = [src for key, (src, tgt) in current.items() if key not in applied or applied[key][1] != tgt]
    removed = [src for key, (src, _) in applied.items() if key not in current]
    return changed + removed


def load_applied(out_dir: Path) -> dict[str, tuple[str, str]]:
    """Bảng người dùng của lần chạy thành công gần nhất: norm(source) -> (source, target).

    Đọc tay chứ không qua `AppliedTerm`: mục có đủ hai khóa là được nhận, giá trị không phải chuỗi được đổi bằng `str()` (model
    sinh ra đòi chuỗi, dùng nó thì bên đọc chặt hơn hiện nay)."""
    try:
        data = json.loads((out_dir / APPLIED_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    return {
        str(k): (str(v["source"]), str(v["target"])) for k, v in data.items() if isinstance(v, dict) and "source" in v and "target" in v
    }


def save_applied(out_dir: Path, current: dict[str, tuple[str, str]]) -> None:
    snapshot = AppliedGlossaryFile.model_validate({k: {"source": s, "target": t} for k, (s, t) in current.items()})
    atomic_write_text(out_dir / APPLIED_FILE, dump(snapshot, indent=1))


def pending_keys(out_dir: Path, records: list[dict], memory) -> set[str]:
    """`source_key` của các đoạn mà bản dịch trong PDF khác bản dịch đáng có, theo đúng quy tắc `pendingChanges` của app
    (apps/desktop/src/state/edits.ts):
    - đoạn có bản sửa tay hợp lệ mà `dst_raw` của bản đồ khác bản sửa (bản sửa đã áp rồi thì không tính);
    - đoạn không còn bản sửa (đã khôi phục bản máy dịch) mà `dst_raw` khác bộ nhớ dịch;
    - đoạn có chữ nguồn chứa một thuật ngữ đã đổi so với lần chạy thành công gần nhất (cùng cách so với `TranslationMemory.drop_matching`).
    Bản sửa bị chốt chặn từ chối thì không tính (dựng lại cũng không áp được)."""
    by_key: dict[str, list[dict]] = {}
    for r in records:
        by_key.setdefault(r["source_key"], []).append(r)
    accepted, _ = load_overrides(out_dir, memory.sources())
    overridden = set(ids_by_key(out_dir))
    keys: set[str] = set()
    for key, translation in accepted.items():
        # còn đoạn nào của chữ nguồn này chưa mang đúng bản sửa
        if any(translation.strip() != str(r["dst_raw"]).strip() for r in by_key.get(key, [])):
            keys.add(key)
    for key, rows in by_key.items():
        if key in overridden:
            continue
        machine = memory.get(key)
        # đã khôi phục: không đoạn nào còn mang bản máy dịch. Cùng chữ nguồn mà vài đoạn có bản máy dịch khác nhau (BabelDOC gửi hai request
        # trùng nhau cùng lúc) thì không phải thay đổi của người dùng: chỉ cần một đoạn khớp bộ nhớ là đủ.
        if machine is not None and all(machine.strip() != str(r["dst_raw"]).strip() for r in rows):
            keys.add(key)
    terms = [strip_cjk_spaces(t).lower() for t in changed_terms(load_user_glossary(out_dir), load_applied(out_dir)) if t.strip()]
    if terms:  # chữ nguồn tiếng Nhật còn dấu cách ở chỗ xuống dòng: bỏ ở cả hai phía để thuật ngữ vắt dòng vẫn bắt được
        keys.update(key for key, rows in by_key.items() if any(t in strip_cjk_spaces(str(rows[0]["src_raw"])).lower() for t in terms))
    return keys


def affected_pages(out_dir: Path, records: list[dict], memory) -> set[int]:
    """Các trang (từ 1) cần dựng lại: mọi trang có đoạn thuộc `pending_keys`. Chỗ sửa khóa theo chữ nguồn, nên các đoạn khác cùng
    `source_key` (tiêu đề chạy, chân trang) và trang của chúng cũng nằm trong đó."""
    keys = pending_keys(out_dir, records, memory)
    return {r["page"] for r in records if r["source_key"] in keys}

"""Spike: dịch PDF kỹ thuật tiếng Nhật qua BabelDOC `--lang-in ja` bằng pipeline thật của repo.

Dùng: uv run python spike/tieng-nhat/run-spike.py [--tag NAME] [--normalize] [--env-file FILE] [--pages SPEC] <pdf>...

- Tham số thêm sau `--` (`extra_args`) thắng tham số cứng `--lang-in en` của pipeline (argparse: giá trị cuối thắng).
- `ProxyState` được thay bằng lớp con (tiến trình chính chạy proxy) để: ghi `dump.jsonl` (pipeline không có dump_path),
  ghi nguyên văn mọi request vào `requests.jsonl` và (khi `--normalize`) xóa dấu cách lạc giữa hai chữ CJK trong phần đoạn nguồn.
- Mọi đầu ra nằm dưới spike/out/tieng-nhat/<tên pdf>-<tag>/. Không sửa mã trong src/.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "packages" / "core" / "src"))

from pdf_translate import pipeline  # noqa: E402
from pdf_translate.config import Settings, install_redaction  # noqa: E402
from pdf_translate.events import Progress  # noqa: E402
from pdf_translate.review import BATCH_MARKER, SINGLE_MARKER, ProxyState, split_batch  # noqa: E402

# Biến thể font (SPIKE_FONT_VARIANT=jp | jp-bold): thêm Source Han Sans JP vào bảng font đã cắt, đặt trước SourceHanSansCN-Regular
# ở danh sách "normal" (nơi FontMapper tìm đầu tiên cho chữ thường) và trước GoNotoKurrent ở danh sách "fallback".
# Tiến trình con của BabelDOC (spawn) nạp lại file này làm __mp_main__ nên bản vá chạy ở cả hai tiến trình.
_VARIANT = os.environ.get("SPIKE_FONT_VARIANT", "")
if _VARIANT:
    from pdf_translate import babeldoc_fonts as _bf  # noqa: E402

    _EXTRA = ["SourceHanSansJP-Regular.ttf"] + (["SourceHanSansJP-Bold.ttf"] if _VARIANT == "jp-bold" else [])
    _bf.KEEP_FONTS = _bf.KEEP_FONTS + tuple(_EXTRA)
    _orig_trim = _bf.trim_font_tables

    def _patched_trim(module) -> None:
        _orig_trim(module)
        for family in module.ALL_FONT_FAMILY.values():
            normal = family["normal"]
            normal[:] = [n for n in normal if n not in _EXTRA]
            at = normal.index("SourceHanSansCN-Regular.ttf") if "SourceHanSansCN-Regular.ttf" in normal else len(normal)
            normal[at:at] = _EXTRA
            family["fallback"][:] = _EXTRA + [n for n in family["fallback"] if n not in _EXTRA]

    _bf.trim_font_tables = _patched_trim

OUT_ROOT = ROOT / "spike" / "out" / "tieng-nhat"
DRAFT_PROMPT = Path(__file__).with_name("system-ja-draft.txt")

SHA256 = {  # kiểm khi lập plan, 2026-11-27
    "jxiv-932.pdf": "66fb49ca22e9171ef749a6b43f8c362bf8a7df06e9bf4b2155cdd9034f77a5d8",
    "jxiv-936.pdf": "9920821a203715890b870c1c1aedec38c02cdbbbc8992cdfe8f6f0ca8e54dda4",
    "jxiv-1746.pdf": "7a67a6d3783b2072596893bf2511068dd0b44a4057991982b54356ae9292fd14",
    "digital-guidebook.pdf": "4e374786cb30ac3b25cf0c476b2e5c81b21fba3c062fbdf9661a7bb2bd19a8a2",
}

CJK = "　-〿぀-ヿ㐀-䶿一-鿿豈-﫿＀-￯"
STRAY_SPACE = re.compile(rf"(?<=[{CJK}])[ \t]+(?=[{CJK}])")


def strip_stray(text: str) -> str:
    return STRAY_SPACE.sub("", text)


GLOSSARY_HEADER = "| Source Term | Target Term |\n|-------------|-------------|\n"
TABLE_SOURCE = re.compile(r"^\|\s*(.+?)\s*\|\s*.+?\s*\|\s*$", re.M)


def _inject_terms(content: str, terms: dict[str, str], source_text: str) -> str:
    """Thêm vào mục glossary của request những thuật ngữ khớp với nguồn đã chuẩn hóa mà BabelDOC bỏ sót (hoặc tạo mục mới)."""
    present = {m.group(1) for m in TABLE_SOURCE.finditer(content)}
    missing = {s: t for s, t in terms.items() if s in source_text and s not in present}
    if not missing:
        return content
    rows = "".join(f"| {s} | {t} |\n" for s, t in missing.items())
    if GLOSSARY_HEADER in content:
        return content.replace(GLOSSARY_HEADER, GLOSSARY_HEADER + rows, 1)
    if BATCH_MARKER in content:
        block = f"## Glossary Tables\n\n### Glossary: spike\n\n{GLOSSARY_HEADER}{rows}\n\n"
        return content.replace(BATCH_MARKER, block + BATCH_MARKER, 1)
    block = ("## Glossary\n\nAlways use the glossary's **Target Term** for any occurrence of its **Source Term** (including variants, inside tags, or broken across lines).\n\n"
             f"Unlisted terms are translated naturally.\n\n### Glossary: spike\n\n{GLOSSARY_HEADER}{rows}\n\n")
    for anchor in ("## Context / Hints", "## Output"):
        if anchor in content:
            return content.replace(anchor, block + anchor, 1)
    return content


def normalize_content(content: str, terms: dict[str, str] | None = None) -> str:
    """Chỉ sửa phần đoạn nguồn: giá trị `input` của mảng JSON (lô) hoặc phần sau SINGLE_MARKER (đơn); tùy chọn bổ sung glossary."""
    parts = split_batch(content)
    if parts is not None:
        head, items, tail = parts
        items = [{**it, "input": strip_stray(str(it["input"]))} if "input" in it else it for it in items]
        source_text = "\n".join(str(it.get("input", "")) for it in items)
        head = _inject_terms(head, terms, source_text) if terms else head
        return head + json.dumps(items, ensure_ascii=False, indent=2) + tail
    if SINGLE_MARKER in content:
        head, src = content.split(SINGLE_MARKER, 1)
        src = strip_stray(src)
        head = _inject_terms(head, terms, src) if terms else head
        return head + SINGLE_MARKER + src
    return content


class Config:
    out_dir: Path
    normalize: bool = False
    terms: dict[str, str] | None = None  # bảng thuật ngữ để bổ sung vào request (--inject)


class SpikeState(ProxyState):
    def __init__(self, *args, **kwargs):
        kwargs["dump_path"] = Config.out_dir / "dump.jsonl"
        super().__init__(*args, **kwargs)
        self._req_lock = threading.Lock()

    def handle(self, req: dict):
        messages = req.get("messages", [])
        text = "\n\n".join(str(m.get("content", "")) for m in messages)
        with self._req_lock, open(Config.out_dir / "requests.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps({"ts": time.time(), "messages": messages, "text": text}, ensure_ascii=False) + "\n")
        if Config.normalize:
            req = {**req, "messages": [{**m, "content": normalize_content(str(m.get("content", "")), Config.terms)} for m in messages]}
        return super().handle(req)


def main() -> None:
    os.environ["LITELLM_MODE"] = "PRODUCTION"
    install_redaction()
    ap = argparse.ArgumentParser()
    ap.add_argument("pdfs", nargs="+", type=Path)
    ap.add_argument("--tag", default="base")
    ap.add_argument("--normalize", action="store_true", help="xóa dấu cách lạc giữa hai chữ CJK trong đoạn nguồn gửi LLM")
    ap.add_argument("--env-file", type=Path, default=ROOT / ".env")
    ap.add_argument("--pages", default=None)
    ap.add_argument("--ignore-cache", action="store_true")
    ap.add_argument("--inject", action="store_true", help="(cần --normalize --glossary) bổ sung vào request thuật ngữ khớp nguồn mà BabelDOC bỏ sót")
    ap.add_argument("--glossary", action="store_true", help="dùng bảng thuật ngữ viết tay glossary-<tên pdf>.csv cạnh script, bỏ lượt 0")
    args = ap.parse_args()

    settings = Settings.from_env(args.env_file)
    pipeline.ProxyState = SpikeState
    Config.normalize = args.normalize
    for pdf in args.pdfs:
        digest = hashlib.sha256(pdf.read_bytes()).hexdigest()
        if SHA256.get(pdf.name) != digest:
            print(f"skip {pdf}: sha256 không khớp hoặc không có trong bảng", file=sys.stderr)
            continue
        if args.inject:
            rows = [l.split(",") for l in Path(__file__).with_name(f"glossary-{pdf.stem}.csv").read_text(encoding="utf-8").splitlines()[1:]]
            Config.terms = {r[0]: r[1] for r in rows if len(r) >= 2}
        Config.out_dir = OUT_ROOT / f"{pdf.stem}-{args.tag}"
        Config.out_dir.mkdir(parents=True, exist_ok=True)
        opts = pipeline.TranslateOptions(
            out_dir=Config.out_dir, pages=args.pages, ignore_cache=args.ignore_cache,
            glossary=(Path(__file__).with_name(f"glossary-{pdf.stem}.csv") if args.glossary else None),
            extra_args=["--lang-in", "ja", "--min-text-length", "1", "--custom-system-prompt", DRAFT_PROMPT.read_text(encoding="utf-8")],
        )
        start = time.monotonic()
        result = pipeline.translate(pdf.resolve(), settings, opts, Progress())
        print(json.dumps({"pdf": pdf.name, "tag": args.tag, "normalize": args.normalize, "elapsed_s": round(time.monotonic() - start),
                          "cost_usd": result.get("cost_usd"), "usage": result.get("usage"), "proxy_stats": result.get("proxy_stats"),
                          "outputs": result.get("outputs")}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

"""Kiểm đường dịch khối của trang ảnh (phase 3).

  uv run python tests/imagepage-translate-check.py            # ngoại tuyến, qua stub LLM: cấu trúc, đủ id, bộ nhớ đệm
  uv run python tests/imagepage-translate-check.py --live     # model thật theo file môi trường: in bảng nguồn → đích và chi phí

Chế độ --live chạy lượt 0 trên lớp chữ ẩn của Vision (như pipeline) rồi dịch 3 slide mẫu; chi phí phải ≤ 0,018 USD.
"""
import argparse
import importlib.util
import json
import os
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from pdf_translate import resource_path  # noqa: E402
from pdf_translate.config import Settings  # noqa: E402
from pdf_translate.imagepage.layout import analyze  # noqa: E402
from pdf_translate.imagepage.translate import PageTranslator  # noqa: E402
from pdf_translate.imagepage.vision import image_only_pages, read_page, vision_available, write_text_layer_pdf  # noqa: E402
from pdf_translate.llm import LLM  # noqa: E402
from pdf_translate.review import ProxyState  # noqa: E402

COST_LIMIT_USD = 0.018


def start_stub() -> tuple[ThreadingHTTPServer, str]:
    spec = importlib.util.spec_from_file_location("stub_llm", ROOT / "tests" / "support" / "stub_llm.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    server = ThreadingHTTPServer(("127.0.0.1", 0), module.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}/v1"


def make_state(settings: Settings, tmp: Path) -> tuple[ProxyState, LLM, LLM]:
    draft = LLM(settings.model, qps=0, api_base=settings.api_base)
    review = LLM(settings.review_model, qps=0, api_base=settings.api_base)
    return ProxyState(draft, review, review=True, log_path=tmp / "review.jsonl"), draft, review


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf", nargs="?", type=Path, default=ROOT / "samples/slides/opus-effort-levels.pdf")
    ap.add_argument("--live", action="store_true", help="dùng model thật theo file môi trường thay cho stub")
    ap.add_argument("--glossary", type=Path, help="CSV thuật ngữ có sẵn (bỏ qua lượt 0 khi --live)")
    ap.add_argument("--save-table", type=Path, help="ghi bảng nguồn → đích (JSON) khi --live")
    args = ap.parse_args()
    if not vision_available():
        print("Apple Vision không có trên máy này: bỏ qua")
        return 0

    failures: list[str] = []
    with tempfile.TemporaryDirectory() as tmp_name:
        tmp = Path(tmp_name)
        indexes = image_only_pages(args.pdf)
        scans = {i: read_page(args.pdf, i) for i in indexes}
        pages = {i: analyze(scans[i]).blocks for i in indexes}

        server = None
        if args.live:
            settings = Settings.from_env(ROOT / ".env")
            glossary = args.glossary
            if glossary is None:
                from pdf_translate.glossary import extract_glossary

                layer = tmp / "layer.pdf"
                write_text_layer_pdf(args.pdf, {i: sc.lines for i, sc in scans.items()}, layer)
                glossary = tmp / "glossary.csv"
                extract_glossary(layer, glossary, LLM(settings.glossary_model, qps=settings.qps, api_base=settings.api_base), core_csv=resource_path("data", "ai-vi.csv"), workers=settings.workers, log=lambda *_: None)
        else:
            os.environ.setdefault("OPENAI_API_KEY", "stub")
            server, base = start_stub()
            settings = Settings.from_env(None, model="openai/stub", api_base=base)
            glossary = ROOT / "src/pdf_translate/data/ai-vi.csv"

        state, draft, review = make_state(settings, tmp)
        cache = tmp / "imagepage-cache.json"
        translator = PageTranslator(state, glossary, cache_path=cache, parallel=3)
        results = translator.translate_pages(pages, len(scans))
        calls_first = state.stats["requests"]

        for i in indexes:
            blocks = [b for b in pages[i] if b.translate]
            r = results[i]
            if set(r.outputs) != {b.id for b in blocks}:
                failures.append(f"trang {i + 1}: thiếu id {sorted({b.id for b in blocks} - set(r.outputs))}")
            if any(not v.strip() for v in r.outputs.values()):
                failures.append(f"trang {i + 1}: có khối rỗng")
            if r.missing:
                failures.append(f"trang {i + 1}: mô hình bỏ sót khối {r.missing}")
            if not args.live and any(not r.outputs[b.id].startswith("[VI] ") for b in blocks):
                failures.append(f"trang {i + 1}: bản dịch không qua stub")
            print(f"== trang {i + 1}: {len(blocks)} khối dịch, {len(r.unchanged)} khối còn nguyên văn")
            if args.live:
                for b in blocks:
                    print(f"  [{b.label:10s}] {b.marked!r}\n             -> {r.outputs[b.id]!r}")
                if r.unchanged:
                    print("  còn nguyên tiếng Anh (xem có phải tên riêng không):", [next(b.text for b in blocks if b.id == k) for k in r.unchanged])

        # bộ nhớ đệm: dịch lại không gọi LLM; --ignore-cache bỏ qua nó
        again = PageTranslator(state, glossary, cache_path=cache, parallel=3)
        second = again.translate_pages(pages, len(scans))
        if state.stats["requests"] != calls_first or not all(r.cached for r in second.values()):
            failures.append("lần dịch lại không dùng bộ nhớ đệm")
        if {i: r.outputs for i, r in second.items()} != {i: r.outputs for i, r in results.items()}:
            failures.append("bộ nhớ đệm trả bản dịch khác lần đầu")
        if args.live:
            cost = sum(u["cost_usd"] or 0.0 for u in (draft.usage_report(), review.usage_report()))
        else:
            fresh = PageTranslator(state, glossary, cache_path=cache, ignore_cache=True, parallel=3)
            fresh.translate_page(indexes[0], len(scans), pages[indexes[0]])
            if state.stats["requests"] == calls_first:
                failures.append("--ignore-cache không bỏ qua bộ nhớ đệm")
            cost = 0.0

        print(f"requests={calls_first}, nháp={draft.usage_report()}, soát={review.usage_report()}, stats={state.stats}")
        if args.live:
            print(f"chi phí dịch 3 slide ≈ {cost:.4f} USD (trần {COST_LIMIT_USD})")
            if cost > COST_LIMIT_USD:
                failures.append(f"chi phí {cost:.4f} USD vượt {COST_LIMIT_USD}")
            if args.save_table:
                table = {str(i): {str(b.id): {"src": b.marked, "vi": results[i].outputs[b.id]} for b in pages[i] if b.translate} for i in indexes}
                args.save_table.write_text(json.dumps(table, ensure_ascii=False, indent=1), encoding="utf-8")
        if server:
            server.shutdown()
    for f in failures:
        print("LỖI:", f)
    print("ĐẠT" if not failures else "KHÔNG ĐẠT")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())

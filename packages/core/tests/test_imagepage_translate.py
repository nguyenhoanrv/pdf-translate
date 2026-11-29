"""Test the block translation route of image pages (phase 3).

  uv run pytest -q packages/core/tests/test_imagepage_translate.py
      # offline, through the LLM stub: structure, all ids present, cache
  IMAGEPAGE_TRANSLATE_LIVE=1 uv run pytest -q -s packages/core/tests/test_imagepage_translate.py -k live
      # real model from the .env file: prints a source → target table and the cost (COSTS MONEY, skipped by default)
      # IMAGEPAGE_TRANSLATE_GLOSSARY=CSV uses an existing glossary (skips pass 0),
      # IMAGEPAGE_TRANSLATE_SAVE_TABLE=JSON writes the source → target table

Live mode runs pass 0 on Vision's hidden text layer (like the pipeline), then translates the 3 sample slides; the cost must be ≤ 0.018 USD.
Needs samples/slides/opus-effort-levels.pdf and Apple Vision.
"""

import json
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest

from pdf_translate import resource_path
from pdf_translate.config import Settings, load_env_file
from pdf_translate.imagepage.layout import analyze
from pdf_translate.imagepage.translate import PageTranslator
from pdf_translate.imagepage.vision import image_only_pages, read_page, write_text_layer_pdf
from pdf_translate.llm import LLM
from pdf_translate.review import ProxyState
from support.image_ocr import SLIDES, require_vision
from support.paths import CORE, REPO

COST_LIMIT_USD = 0.018
LIVE_ENV = "IMAGEPAGE_TRANSLATE_LIVE"


@pytest.fixture
def stub_server(stub_module):
    """LLM stub running `Handler` in a thread of the test process; returns the URL ".../v1"."""
    server = ThreadingHTTPServer(("127.0.0.1", 0), stub_module().Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}/v1"
    server.shutdown()
    server.server_close()


def make_state(settings: Settings, tmp: Path) -> tuple[ProxyState, LLM, LLM]:
    draft = LLM(settings.model, qps=0, api_base=settings.api_base)
    review = LLM(settings.review_model, qps=0, api_base=settings.api_base)
    return ProxyState(draft, review, review=True, log_path=tmp / "review.jsonl"), draft, review


def slide_pages(pdf: Path):
    indexes = image_only_pages(pdf)
    scans = {i: read_page(pdf, i) for i in indexes}
    pages = {i: analyze(scans[i]).blocks for i in indexes}
    return indexes, scans, pages


def translate_and_check(check, settings: Settings, glossary: Path, indexes, scans, pages, tmp: Path, live: bool):
    """Translate the slides, check each page and the cache. Returns (first-run result, draft, review)."""
    state, draft, review = make_state(settings, tmp)
    cache = tmp / "imagepage-cache.json"
    translator = PageTranslator(state, glossary, cache_path=cache, parallel=3)
    results = translator.translate_pages(pages, len(scans))
    calls_first = state.stats["requests"]

    for i in indexes:
        blocks = [b for b in pages[i] if b.translate]
        r = results[i]
        check(set(r.outputs) == {b.id for b in blocks}, f"trang {i + 1}: đủ id (thiếu {sorted({b.id for b in blocks} - set(r.outputs))})")
        check(not any(not v.strip() for v in r.outputs.values()), f"trang {i + 1}: không có khối rỗng")
        check(not r.missing, f"trang {i + 1}: mô hình không bỏ sót khối ({r.missing})")
        if not live:
            check(all(r.outputs[b.id].startswith("[VI] ") for b in blocks), f"trang {i + 1}: bản dịch qua stub")
        print(f"== trang {i + 1}: {len(blocks)} khối dịch, {len(r.unchanged)} khối còn nguyên văn")
        if live:
            for b in blocks:
                print(f"  [{b.label:10s}] {b.marked!r}\n             -> {r.outputs[b.id]!r}")
            if r.unchanged:
                print(
                    "  còn nguyên tiếng Anh (xem có phải tên riêng không):",
                    [next(b.text for b in blocks if b.id == k) for k in r.unchanged],
                )

    # cache: translating again does not call the LLM; --ignore-cache bypasses it
    again = PageTranslator(state, glossary, cache_path=cache, parallel=3)
    second = again.translate_pages(pages, len(scans))
    check(state.stats["requests"] == calls_first and all(r.cached for r in second.values()), "lần dịch lại dùng bộ nhớ đệm")
    check({i: r.outputs for i, r in second.items()} == {i: r.outputs for i, r in results.items()}, "bộ nhớ đệm trả bản dịch giống lần đầu")
    if not live:
        fresh = PageTranslator(state, glossary, cache_path=cache, ignore_cache=True, parallel=3)
        fresh.translate_page(indexes[0], len(scans), pages[indexes[0]])
        check(state.stats["requests"] != calls_first, "--ignore-cache bỏ qua bộ nhớ đệm")
    print(f"requests={calls_first}, nháp={draft.usage_report()}, soát={review.usage_report()}, stats={state.stats}")
    return results, draft, review


@pytest.mark.samples
@pytest.mark.macos
def test_translate_offline(check, sample, stub_server, tmp_path, monkeypatch):
    pdf = sample(SLIDES)
    require_vision()
    indexes, scans, pages = slide_pages(pdf)
    monkeypatch.setenv("OPENAI_API_KEY", "stub")
    settings = Settings.from_env(None, model="openai/stub", api_base=stub_server)
    translate_and_check(check, settings, CORE / "src/pdf_translate/data/ai-vi.csv", indexes, scans, pages, tmp_path, live=False)


@pytest.mark.samples
@pytest.mark.macos
def test_translate_live(check, sample, tmp_path, monkeypatch):
    if os.environ.get(LIVE_ENV) != "1":
        pytest.skip(f"gọi model thật, tốn tiền: đặt {LIVE_ENV}=1 để chạy")
    pdf = sample(SLIDES)
    require_vision()
    # load_env_file writes straight into os.environ: move the variables just loaded into monkeypatch so they disappear when the test ends
    for key in load_env_file(REPO / ".env"):
        monkeypatch.setenv(key, os.environ.pop(key))
    settings = Settings.from_env(None)
    indexes, scans, pages = slide_pages(pdf)
    glossary = Path(os.environ["IMAGEPAGE_TRANSLATE_GLOSSARY"]) if os.environ.get("IMAGEPAGE_TRANSLATE_GLOSSARY") else None
    if glossary is None:
        from pdf_translate.glossary import extract_glossary

        layer = tmp_path / "layer.pdf"
        write_text_layer_pdf(pdf, {i: sc.lines for i, sc in scans.items()}, layer)
        glossary = tmp_path / "glossary.csv"
        extract_glossary(
            layer,
            glossary,
            LLM(settings.glossary_model, qps=settings.qps, api_base=settings.api_base),
            core_csv=resource_path("data", "ai-vi.csv"),
            workers=settings.workers,
            log=lambda *_: None,
        )
    results, draft, review = translate_and_check(check, settings, glossary, indexes, scans, pages, tmp_path, live=True)
    cost = sum(u["cost_usd"] or 0.0 for u in (draft.usage_report(), review.usage_report()))
    print(f"chi phí dịch 3 slide ≈ {cost:.4f} USD (trần {COST_LIMIT_USD})")
    check(cost <= COST_LIMIT_USD, f"chi phí {cost:.4f} USD ≤ {COST_LIMIT_USD}")
    if os.environ.get("IMAGEPAGE_TRANSLATE_SAVE_TABLE"):
        table = {str(i): {str(b.id): {"src": b.marked, "vi": results[i].outputs[b.id]} for b in pages[i] if b.translate} for i in indexes}
        Path(os.environ["IMAGEPAGE_TRANSLATE_SAVE_TABLE"]).write_text(json.dumps(table, ensure_ascii=False, indent=1), encoding="utf-8")

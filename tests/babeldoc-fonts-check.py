"""Kiểm bảng font của BabelDOC chỉ còn font giữ lại (src/pdf_translate/babeldoc_fonts.py), ký hiệu vẫn vào PDF, và lần dịch chạy khi chỉ có các font đó.

  uv run python tests/babeldoc-fonts-check.py

Kiểm: bảng metadata đúng các font giữ lại; mọi danh sách của mọi họ chỉ chứa font giữ lại và không rỗng; font ký hiệu nằm trong
danh sách fallback của "vi"; tám font Noto có glyph cho mọi chữ tiếng Việt dựng sẵn; các ký hiệu hay gặp (mũi tên, toán tử, dấu
tích, hình, số khoanh tròn) có trong font fallback; một PDF tiếng Anh có chữ Hán dịch xong bằng LLM giả (cổng 9973, `--tag-file`
chèn ký hiệu vào mọi bản dịch) trong môi trường chỉ có các font giữ lại, HOME rỗng và mạng bị chặn, và các ký hiệu đó có trong chữ
của PDF dịch. Tức tiến trình con của pdf2zh_next cũng nhận bảng đã cắt, không đòi tải font, và không bỏ ký hiệu.
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unicodedata
from pathlib import Path

import pymupdf

import pdf_translate  # noqa: F401  cài finder cắt bảng font trước khi BabelDOC nạp
from babeldoc.assets import assets
from babeldoc.assets.embedding_assets_metadata import ALL_FONT_FAMILY, EMBEDDING_FONT_METADATA, get_font_family
from pdf_translate.babeldoc_fonts import KEEP_FONTS, SYMBOL_FONT

ROOT = Path(__file__).resolve().parent.parent
PORT = 9973
# Ký hiệu hay gặp trong bài kỹ thuật và slide; ✔ ✗ ✘ ► không có trong font Source Han nào nên vốn đã thiếu trước khi cắt.
SYMBOLS = "→←↑↓↔⇒⇐⇔≤≥≠≈≡∈∉⊂⊆∪∩∑∏√∞±×÷∀∃∂∇∫✓●○■□▲△▶★☆①②③④⑤•…‰°℃™©®"
INJECTED = "→≤∈≈✓●"
FAILURES: list[str] = []


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILURES.append(what)


def vietnamese_letters() -> list[str]:
    bases = "aăâeêioôơuưy"
    tones = ["", "̀", "́", "̉", "̃", "̣"]
    letters = {unicodedata.normalize("NFC", b + t) for b in bases for t in tones} | {"đ"}
    return sorted(letters | {c.upper() for c in letters})


def make_cjk_pdf(path: Path) -> None:
    doc = pymupdf.open()
    page = doc.new_page()
    text = ("The method was first described by Tanaka and Suzuki, who evaluated it on a corpus of scientific articles. "
            "Their results show that attention over the whole sequence improves translation quality on long documents.")
    page.insert_textbox(pymupdf.Rect(72, 72, 520, 200), text, fontsize=11, fontname="helv")
    page.insert_text((72, 230), "Tanaka 田中太郎 and Suzuki 鈴木一郎 (2019), 東京大学.", fontsize=11, fontname="china-s")
    page.insert_textbox(pymupdf.Rect(72, 260, 520, 400), text, fontsize=11, fontname="helv")
    doc.save(path)


def port_open(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def main() -> None:
    print("== bảng font")
    check(set(EMBEDDING_FONT_METADATA) == set(KEEP_FONTS), f"metadata đúng {len(KEEP_FONTS)} font giữ lại (có {len(EMBEDDING_FONT_METADATA)})")
    stray = {n for family in ALL_FONT_FAMILY.values() for names in family.values() for n in names} - set(KEEP_FONTS)
    check(not stray, f"mọi họ font chỉ chứa font giữ lại (thừa: {sorted(stray)[:5]})")
    vi = get_font_family("vi")
    check(all(vi[k] for k in ("normal", "script", "fallback", "base")), f"họ cho vi đủ bốn loại: { {k: len(v) for k, v in vi.items()} }")
    empty = [(lang, kind) for lang, family in ALL_FONT_FAMILY.items() for kind, names in family.items() if not names]
    check(not empty, f"không họ nào có loại rỗng ({empty})")
    check(SYMBOL_FONT in vi["fallback"], f"{SYMBOL_FONT} nằm trong fallback của vi ({vi['fallback']})")

    print("== font tiếng Nhật (phương án C: SourceHanSansJP Regular và Bold)")
    jp = ("SourceHanSansJP-Regular.ttf", "SourceHanSansJP-Bold.ttf")
    check(all(n in KEEP_FONTS and n in EMBEDDING_FONT_METADATA for n in jp), "KEEP_FONTS và metadata có hai font JP")
    check(vi["fallback"][:2] == list(jp) and vi["fallback"].index("GoNotoKurrent-Regular.ttf") > 1, f"fallback của vi: JP đứng trước GoNotoKurrent ({vi['fallback']})")
    normal = vi["normal"]
    check(normal.index(jp[0]) < normal.index(SYMBOL_FONT) and normal.index("NotoSans-Regular.ttf") < normal.index(jp[0]), f"normal của vi: Noto trước JP, JP trước SourceHanSansCN ({normal})")
    from types import SimpleNamespace

    from babeldoc.format.pdf.document_il.utils.fontmap import FontMapper

    mapper = FontMapper(SimpleNamespace(primary_font_family=None, lang_out="vi"))
    regular, bold = pymupdf.Font("helv"), pymupdf.Font("hebo")
    chosen = lambda font, ch: (mapper.map(font, ch) or SimpleNamespace(font_id=None)).font_id  # noqa: E731
    check(chosen(regular, "直") == jp[0] and chosen(regular, "の") == jp[0], f"chữ Nhật thường (kanji, kana) vẽ bằng JP-Regular ({chosen(regular, '直')}, {chosen(regular, 'の')})")
    check(chosen(bold, "直") == jp[1] and chosen(bold, "の") == jp[1], f"chữ Nhật đậm vẽ bằng JP-Bold ({chosen(bold, '直')}, {chosen(bold, 'の')})")
    check(chosen(regular, "ạ") == "NotoSans-Regular.ttf" and chosen(bold, "ạ") == "NotoSans-Bold.ttf" and chosen(regular, "e") == "NotoSans-Regular.ttf", "chữ Việt và Latin vẫn vẽ bằng Noto (thường và đậm)")
    serif = pymupdf.Font("tiro")
    check(chosen(serif, "ạ") == "NotoSerif-Regular.ttf", "chữ Việt có chân vẫn Noto Serif")
    check(all(chosen(regular, c) in (jp[0], SYMBOL_FONT) for c in "→≤∈✓●"), "ký hiệu rơi xuống font Source Han (JP hoặc CN) như trước")
    with tempfile.TemporaryDirectory() as jtmp:
        jdoc = pymupdf.open()
        page = jdoc.new_page(width=300, height=200)
        for y, (name, fontfile, text) in enumerate((("reg", jp[0], "直海骨令のカタカナ"), ("bold", jp[1], "直海骨令のカタカナ"))):
            page.insert_font(fontname=name, fontfile=str(assets.get_font_and_metadata(fontfile)[0]))
            page.insert_text((20, 40 + 40 * y), text, fontname=name, fontsize=14)
        jpdf = Path(jtmp) / "jp.pdf"
        jdoc.save(jpdf)
        reread = pymupdf.open(jpdf)
        got = reread[0].get_text()
        check(unicodedata.normalize("NFKC", got).replace("\n", "") == "直海骨令のカタカナ" * 2, f"kanji và kana thường và đậm vẽ vào PDF, không mất ký tự ({got!r})")
        names = {f[3] for f in reread[0].get_fonts()}
        check(names == {"Source Han Sans JP Regular", "Source Han Sans JP Bold"}, f"PDF nhúng đúng hai font JP ({sorted(names)})")

    print("== ký hiệu")
    fallback = [pymupdf.Font(fontfile=str(assets.get_font_and_metadata(n)[0])) for n in vi["fallback"]]
    lost = [c for c in SYMBOLS if not any(f.has_glyph(ord(c)) for f in fallback)]
    check(not lost, f"font fallback có đủ {len(SYMBOLS)} ký hiệu hay gặp (thiếu: {''.join(lost)})")

    print("== glyph tiếng Việt")
    letters = vietnamese_letters()
    for name in [n for n in KEEP_FONTS if n.startswith("Noto")]:
        path, _ = assets.get_font_and_metadata(name)
        font = pymupdf.Font(fontfile=str(path))
        missing = [c for c in letters if not font.has_glyph(ord(c))]
        check(not missing, f"{name}: đủ {len(letters)} chữ (thiếu: {''.join(missing)})")

    print("== dịch PDF có chữ Hán khi chỉ có các font giữ lại, HOME rỗng, chặn mạng")
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        bundle = tmp / "babeldoc-assets"
        (bundle / "fonts").mkdir(parents=True)
        for name in KEEP_FONTS:
            path, _ = assets.get_font_and_metadata(name)
            (bundle / "fonts" / name).symlink_to(path)
        real_cache = Path.home() / ".cache" / "babeldoc"
        for sub in ("models", "cmap", "tiktoken"):
            (bundle / sub).symlink_to(real_cache / sub, target_is_directory=True)
        pdf = tmp / "cjk-names.pdf"
        make_cjk_pdf(pdf)
        tag = tmp / "tag.txt"
        stub = subprocess.Popen([sys.executable, str(ROOT / "tests" / "support" / "stub_llm.py"), "--port", str(PORT), "--tag-file", str(tag)],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(50):
                if port_open(PORT):
                    break
                time.sleep(0.2)
            closed = "http://127.0.0.1:9"
            env = {"PATH": os.environ["PATH"], "HOME": str(tmp / "home"), "OPENAI_API_KEY": "stub", "HF_HUB_OFFLINE": "1",
                   "NO_PROXY": "127.0.0.1,localhost", "HTTPS_PROXY": closed, "HTTP_PROXY": closed, "ALL_PROXY": closed,
                   "PDF_TRANSLATE_BABELDOC_ASSETS": str(bundle)}
            out = tmp / "out"
            tag.write_text(INJECTED, encoding="utf-8")
            proc = subprocess.run([sys.executable, "-m", "pdf_translate.cli", "translate", str(pdf), "--out", str(out), "--model", "openai/stub",
                                   "--api-base", f"http://127.0.0.1:{PORT}/v1"], env=env, capture_output=True, text=True, timeout=600)
            result = json.loads((out / "result.json").read_text(encoding="utf-8")) if (out / "result.json").is_file() else {}
            check(proc.returncode == 0 and result.get("status") == "ok", f"dịch xong (rc={proc.returncode}, status={result.get('status')})")
            log = proc.stdout + proc.stderr
            asked = [line for line in log.splitlines() if "not found or corrupted, downloading" in line or "Downloading fonts" in line]
            check(not asked, f"BabelDOC không đòi tải font ({asked[:2]})")
            mono = next(out.glob("*.vi.mono.pdf"), None)
            text = "".join(page.get_text() for page in pymupdf.open(mono)) if mono else ""
            dropped = [c for c in INJECTED if c not in text]
            check(mono is not None and not dropped, f"ký hiệu LLM chèn vào có trong PDF dịch (mất: {''.join(dropped)})")
            if proc.returncode:
                print(log[-2000:])
        finally:
            stub.terminate()
            stub.wait(timeout=10)

    if FAILURES:
        print(f"\n{len(FAILURES)} kiểm thất bại")
        sys.exit(1)
    print("\nmọi kiểm đạt")


if __name__ == "__main__":
    main()

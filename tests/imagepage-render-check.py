"""Kiểm đường vẽ lại trang ảnh (phase 4) trên 3 slide mẫu, không gọi LLM.

  uv run python tests/imagepage-render-check.py [pdf] [--compare DIR]

Dùng bản dịch đã lưu trong tests/fixtures/slides-opus-effort-vi.json (khóa theo số trang và chữ nguồn). Đạt khi:
  - không có cảnh báo vẽ nào (chữ không ra ngoài vật chứa, không đè khối khác, cỡ chữ ≥ 70% cỡ gốc);
  - mono có đúng số trang và khổ trang như bản gốc, dual rộng gấp đôi; mono không quá 1,5 lần dung lượng bản gốc;
  - `get_text()` của mono chứa chữ dịch;
  - chạy Vision lên ảnh mono không còn chữ gốc tiếng Anh lòi ra ở các khối đã dịch.
`--compare DIR` ghi ảnh gốc | bản dịch cạnh nhau cho từng trang để duyệt bằng mắt.
"""
import argparse
import json
import re
import sys
import tempfile
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from pdf_translate.imagepage.layout import analyze  # noqa: E402
from pdf_translate.imagepage.render import normalize, write_pdfs  # noqa: E402
from pdf_translate.imagepage.vision import image_only_pages, read_page, recognize, vision_available  # noqa: E402


def outputs_for(layout, table: dict[str, str]) -> dict[int, str]:
    outs = {}
    for b in layout.blocks:
        if not b.translate:
            continue
        value = table.get(re.sub(r"</?b>", "", b.marked))
        if value is None:
            # Apple Vision đổi cách đọc giữa các bản macOS (biểu tượng thành "00", "Pass rate" dính liền), nên khối có thể không có trong fixture.
            # Khối đó vẫn được vẽ lại bằng chính chữ đọc được: bài này kiểm hình dựng lại, không kiểm bản dịch.
            print(f"  không có bản dịch trong fixture cho {b.text!r}: vẽ lại bằng chữ gốc")
            value = re.sub(r"</?b>", "", b.marked)
        outs[b.id] = value if "<b>" in b.marked else re.sub(r"</?b>", "", value)
    return outs


def render_png(pdf: Path, index: int, dpi: int = 200) -> np.ndarray:
    import pymupdf

    with pymupdf.open(str(pdf)) as doc:
        pix = doc[index].get_pixmap(dpi=dpi)
        rgb = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, pix.n)[:, :, :3]
        return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf", nargs="?", type=Path, default=ROOT / "samples/slides/opus-effort-levels.pdf")
    ap.add_argument("--fixture", type=Path, default=ROOT / "tests/fixtures/slides-opus-effort-vi.json")
    ap.add_argument("--compare", type=Path, help="ghi ảnh so sánh gốc | dịch vào thư mục này")
    args = ap.parse_args()
    if not vision_available():
        print("Apple Vision không có trên máy này: bỏ qua")
        return 0
    import pymupdf

    table = json.loads(args.fixture.read_text(encoding="utf-8"))["pages"]
    failures: list[str] = []
    inputs = {}
    for i in image_only_pages(args.pdf):
        scan = read_page(args.pdf, i)
        layout = analyze(scan)
        inputs[i] = (scan, layout, outputs_for(layout, table[str(i + 1)]))

    with tempfile.TemporaryDirectory() as tmp:
        mono, dual = Path(tmp) / "mono.pdf", Path(tmp) / "dual.pdf"
        reports = write_pdfs(args.pdf, inputs, mono, dual)
        with pymupdf.open(str(args.pdf)) as src, pymupdf.open(str(mono)) as m, pymupdf.open(str(dual)) as d:
            if len(m) != len(src) or len(d) != len(src):
                failures.append(f"số trang: gốc {len(src)}, mono {len(m)}, dual {len(d)}")
            for i in range(len(src)):
                sw, sh = src[i].rect.width, src[i].rect.height
                if abs(m[i].rect.width - sw) > 0.01 or abs(m[i].rect.height - sh) > 0.01:
                    failures.append(f"trang {i + 1}: mono {m[i].rect} khác khổ gốc {src[i].rect}")
                if abs(d[i].rect.width - 2 * sw) > 0.01 or abs(d[i].rect.height - sh) > 0.01:
                    failures.append(f"trang {i + 1}: dual {d[i].rect} không phải hai trang cạnh nhau")
            mono_text = [normalize(p.get_text()) for p in m]
        ratio = mono.stat().st_size / args.pdf.stat().st_size
        print(f"dung lượng: gốc {args.pdf.stat().st_size / 1e3:.0f} KB, mono {mono.stat().st_size / 1e3:.0f} KB ({ratio:.2f}x), dual {dual.stat().st_size / 1e3:.0f} KB")
        if ratio > 1.5:
            failures.append(f"mono nặng {ratio:.2f} lần bản gốc")

        for i, (scan, layout, outs) in inputs.items():
            report = reports[i]
            print(f"trang {i + 1}: vẽ {len(report.drawn)} khối, xóa {report.erased} mảng, cỡ chữ nhỏ nhất {min(d.scale for d in report.drawn):.0%}, cảnh báo {len(report.warnings)}")
            for w in report.warnings:
                failures.append(f"cảnh báo vẽ {w}")
            for b in layout.blocks:
                if b.id in outs and normalize(outs[b.id]) != normalize(b.text):
                    for word in normalize(outs[b.id]).split()[:3]:
                        if word not in mono_text[i]:
                            failures.append(f"trang {i + 1}: get_text() của mono thiếu {word!r} trong {outs[b.id][:40]!r}")
                            break
            # chữ gốc không được lòi ra: Vision đọc ảnh mono, chữ nguồn của khối đã dịch không còn
            seen = normalize(" ".join(t for t, *_ in recognize(render_png(mono, i))))
            for b in layout.blocks:
                if b.id in outs and normalize(outs[b.id]) != normalize(b.text):
                    src_text = normalize(b.text)
                    if len(src_text) >= 6 and src_text in seen and src_text not in normalize(outs[b.id]):
                        failures.append(f"trang {i + 1}: chữ gốc còn lòi ra: {b.text!r}")
            if args.compare:
                args.compare.mkdir(parents=True, exist_ok=True)
                left, right = render_png(args.pdf, i, 100), render_png(mono, i, 100)
                cv2.imwrite(str(args.compare / f"trang-{i + 1}.png"), np.hstack([left, right]))

    for f in failures:
        print("LỖI:", f)
    print("ĐẠT" if not failures else "KHÔNG ĐẠT")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())

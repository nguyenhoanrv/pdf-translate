"""Spike ghép trang: chứng minh trang BabelDOC dịch cho một dải con ghép được vào PDF của cả cuốn.

  uv run python spike/ghep-trang/splice-spike.py <optimization.pdf> --work DIR [--port 9916]

`--work` chứa các lần dịch thử (mỗi lần là một thư mục như `pdf-translate translate --pages ... --out`); lần nào còn thiếu thì
script tự chạy bằng stub LLM (packages/core/tests/support/stub_llm.py ở `--port`, phải đang chạy). Các lần dịch:
  ch1 (21-42), ch2 (43-62), ch12 (21-62 một lượt), ch3 (63-80), ch4 (81-96), ch5 (97-114),
  p22_30 + p31_42 (ranh giới giữa hai dải gõ tay) và p30 (một trang đứng riêng).

In từng mục của Gate. Không import gì của pipeline ngoài thư mục `src` của repo.
"""
import argparse
import io
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pikepdf
import pymupdf

ROOT = Path(__file__).resolve().parents[2]
RUNS = {"ch1": "21-42", "ch2": "43-62", "ch12": "21-62", "ch3": "63-80", "ch4": "81-96", "ch5": "97-114", "p22_30": "22-30", "p31_42": "31-42", "p30": "30-30"}


def span(spec: str) -> list[int]:
    a, b = spec.split("-")
    return list(range(int(a) - 1, int(b)))


def run_translate(pdf: Path, out: Path, pages: str, port: int) -> float:
    start = time.monotonic()
    env = {**os.environ, "OPENAI_API_KEY": "stub"}
    subprocess.run([sys.executable, "-m", "pdf_translate.cli", "translate", str(pdf), "--out", str(out), "--pages", pages, "--no-review", "--model", "openai/stub",
                    "--api-base", f"http://127.0.0.1:{port}/v1", "--env-file", os.devnull, "--port", str(port + 1)], check=True, env=env, cwd=ROOT, capture_output=True)
    return time.monotonic() - start


def outputs(run: Path, stem: str) -> tuple[Path, Path]:
    return run / f"{stem}.vi.mono.pdf", run / f"{stem}.vi.dual.pdf"


def texts(path: Path) -> list[str]:
    with pymupdf.open(str(path)) as d:
        return [p.get_text() for p in d]


def links_per_page(path: Path) -> list[int]:
    with pymupdf.open(str(path)) as d:
        return [len(p.get_links()) for p in d]


# ---- cách a: delete_page + insert_pdf (tocpage/render.py), rồi dựng lại mục lục và link ----
def splice_a(base: Path, add: Path, pages: list[int], toc: list, out: Path) -> None:
    doc = pymupdf.open(str(base))
    src = pymupdf.open(str(add))
    saved_links = {i: [{k: v for k, v in l.items() if k not in ("xref", "id")} for l in doc[i].get_links()] for i in range(len(doc))}
    for i in pages:
        doc.delete_page(i)
        doc.insert_pdf(src, from_page=i, to_page=i, start_at=i, links=False)
    doc.set_toc(toc)
    for i, links in saved_links.items():  # link trỏ vào trang đã thay: các trang không thay thì link còn nếu đích còn
        if i in pages:
            continue
        have = len(doc[i].get_links())
        if have < len(links):
            for l in doc[i].get_links():
                doc[i].delete_link(l)
            for l in links:
                try:
                    doc[i].insert_link(l)
                except Exception:  # noqa: BLE001
                    pass
    doc.save(str(out), garbage=3, deflate=True)
    doc.close()
    src.close()


# ---- cách b: giữ đối tượng trang, chỉ thay /Contents và /Resources (pikepdf) ----
def splice_b(base: Path, adds: list[tuple[Path, list[int]]], out: Path) -> None:
    pdf = pikepdf.open(str(base))
    for add, pages in adds:
        other = pikepdf.open(str(add))
        for i in pages:
            dst, src = pdf.pages[i], other.pages[i]
            ind = lambda o: o if o.is_indirect else other.make_indirect(o)  # noqa: E731 - copy_foreign chỉ nhận đối tượng gián tiếp
            dst.obj["/Contents"] = pdf.copy_foreign(ind(src.obj["/Contents"]))
            dst.obj["/Resources"] = pdf.copy_foreign(ind(src.obj["/Resources"] if "/Resources" in src.obj else src.resources))
            for key in ("/MediaBox", "/CropBox", "/Rotate"):
                if key in src.obj:
                    dst.obj[key] = pikepdf.Array(list(src.obj[key])) if key != "/Rotate" else int(src.obj[key])
            # annotation của trang cũ trỏ vào chữ cũ: bỏ; trang mới mang annotation của chính nó
            if "/Annots" in dst.obj:
                del dst.obj["/Annots"]
            if "/Annots" in src.obj:
                dst.obj["/Annots"] = pdf.copy_foreign(ind(src.obj["/Annots"]))
        other.close()
    pdf.remove_unreferenced_resources()
    pdf.save(str(out), compress_streams=True, object_stream_mode=pikepdf.ObjectStreamMode.generate, linearize=False)
    pdf.close()


def post_subset(path: Path, out: Path) -> float:
    start = time.monotonic()
    doc = pymupdf.open(str(path))
    try:
        doc.subset_fonts()
    except Exception as e:  # noqa: BLE001
        print(f"   subset_fonts lỗi: {e}")
    doc.save(str(out), garbage=4, deflate=True)
    doc.close()
    return time.monotonic() - start


def mb(path: Path) -> float:
    return path.stat().st_size / 1e6


def check_splice(label: str, spliced: Path, base: Path, add: Path, joint: Path | None, ch1_pages: list[int], ch2_pages: list[int], src_toc: list, pre_links: list[int]) -> dict:
    """Số đo của Gate cho một file đã ghép."""
    res: dict = {}
    t_s, t_b, t_a = texts(spliced), texts(base), texts(add)
    with pymupdf.open(str(spliced)) as d, pymupdf.open(str(base)) as b:
        res["pages"] = len(d) == len(b)
        res["sizes_same"] = all(d[i].rect == b[i].rect for i in range(len(d)))
        res["toc_same"] = d.get_toc() == src_toc
    res["text_ch1_ok"] = all(t_s[i] == t_b[i] for i in ch1_pages)
    res["text_ch2_ok"] = all(t_s[i] == t_a[i] for i in ch2_pages)
    res["text_rest_ok"] = all(t_s[i] == t_b[i] for i in range(len(t_s)) if i not in ch2_pages)
    links = links_per_page(spliced)
    res["links_untouched_ok"] = all(links[i] == pre_links[i] for i in range(len(links)) if i not in ch2_pages)
    res["links_ch2"] = sum(links[i] for i in ch2_pages)
    if joint:
        t_j = texts(joint)
        diff = [i + 1 for i in ch1_pages + ch2_pages if t_s[i] != t_j[i]]
        res["pages_differ_from_joint"] = diff
    # mở được bằng PyMuPDF; render một trang đã thay
    with pymupdf.open(str(spliced)) as d:
        d[ch2_pages[0]].get_pixmap(dpi=40)
    print(f"  [{label}] " + ", ".join(f"{k}={v}" for k, v in res.items()))
    return res


def pdfjs_opens(path: Path) -> str:
    """Nạp file bằng pdfjs-dist của app (Node), trả "ok <số trang>" hoặc lỗi."""
    app = ROOT / "apps" / "desktop"
    script = ("const p=process.argv[1];(async()=>{const m=await import('pdfjs-dist/legacy/build/pdf.mjs');const fs=require('fs');"
              "const d=await m.getDocument({data:new Uint8Array(fs.readFileSync(p)),useSystemFonts:false}).promise;"
              "const pg=await d.getPage(30);await pg.getTextContent();const o=await d.getOutline();console.log('ok',d.numPages,o?o.length:0)})().catch(e=>{console.log('loi',e.message);process.exit(1)})")
    try:
        r = subprocess.run(["node", "-e", script, str(path)], cwd=app, capture_output=True, text=True, timeout=120)
        return (r.stdout or r.stderr).strip().splitlines()[-1]
    except Exception as e:  # noqa: BLE001
        return f"không chạy được: {e}"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf", type=Path)
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--port", type=int, default=9916)
    args = ap.parse_args()
    pdf, work = args.pdf.resolve(), args.work.resolve()
    stem = pdf.stem
    work.mkdir(parents=True, exist_ok=True)
    print("== 1. các lần dịch bằng stub")
    for name, pages in RUNS.items():
        run = work / name
        if not (run / "result.json").is_file():
            t = run_translate(pdf, run, pages, args.port)
            print(f"  {name} ({pages}): {t:.0f} s (chạy mới)")
        else:
            import json

            r = json.loads((run / "result.json").read_text(encoding="utf-8"))
            print(f"  {name} ({pages}): {r.get('elapsed_s')} s, {len(r.get('outputs', []))} file ra")
    with pymupdf.open(str(pdf)) as d:
        src_toc = d.get_toc()
        src_links = sum(len(p.get_links()) for p in d)
    ch1, ch2, ch12 = (span(RUNS[k]) for k in ("ch1", "ch2", "ch12"))
    gate_ok: dict[str, bool] = {}
    for kind, idx in (("mono", 0), ("dual", 1)):
        print(f"== 2-3. ghép {kind}")
        f_ch1, f_ch2, f_ch12 = (outputs(work / k, stem)[idx] for k in ("ch1", "ch2", "ch12"))
        print(f"  gốc: {len(src_toc)} mục lục, {src_links} link; ch1: toc {len(pymupdf.open(str(f_ch1)).get_toc())}, link {sum(links_per_page(f_ch1))}; ch12: toc {len(pymupdf.open(str(f_ch12)).get_toc())}, link {sum(links_per_page(f_ch12))}")
        pre_links = links_per_page(f_ch1)
        out_a, out_b = work / f"spliced-a-{kind}.pdf", work / f"spliced-b-{kind}.pdf"
        t = time.monotonic()
        splice_a(f_ch1, f_ch2, ch2, src_toc, out_a)
        ta = time.monotonic() - t
        t = time.monotonic()
        splice_b(f_ch1, [(f_ch2, ch2)], out_b)
        tb = time.monotonic() - t
        print(f"  thời gian ghép: a={ta:.1f}s b={tb:.1f}s; kích thước: ch1={mb(f_ch1):.1f}MB ch2={mb(f_ch2):.1f}MB ch12={mb(f_ch12):.1f}MB a={mb(out_a):.1f}MB b={mb(out_b):.1f}MB")
        ra = check_splice("a", out_a, f_ch1, f_ch2, f_ch12, ch1, ch2, src_toc, pre_links)
        rb = check_splice("b", out_b, f_ch1, f_ch2, f_ch12, ch1, ch2, src_toc, pre_links)
        print(f"  pdf.js: a={pdfjs_opens(out_a)} b={pdfjs_opens(out_b)}")
        gate_ok[f"{kind}-a"] = all(v is True for k, v in ra.items() if k.endswith("_ok") or k in ("pages", "sizes_same", "toc_same"))
        gate_ok[f"{kind}-b"] = all(v is True for k, v in rb.items() if k.endswith("_ok") or k in ("pages", "sizes_same", "toc_same"))
    print("== 3. kích thước sau nhiều lần ghép (cách b), mono")
    names = ["ch1", "ch2", "ch3", "ch4", "ch5"]
    for kind, idx in (("mono", 0), ("dual", 1)):
        base = outputs(work / "ch1", stem)[idx]
        for n in range(1, len(names) + 1):
            adds = [(outputs(work / k, stem)[idx], span(RUNS[k])) for k in names[1:n]]
            out = work / f"grow-{kind}-{n}.pdf"
            t = time.monotonic()
            splice_b(base, adds, out)
            dt = time.monotonic() - t
            sub = work / f"grow-{kind}-{n}-sub.pdf"
            ds = post_subset(out, sub)
            joint_pages = sum(len(span(RUNS[k])) for k in names[:n])
            print(f"  {kind} {n} lần: {mb(out):.1f}MB (ghép {dt:.1f}s); sau subset+garbage4: {mb(sub):.1f}MB ({ds:.1f}s); {joint_pages} trang đã dịch")
    print("== 4. gộp paragraphs.json (parmap.merge_records)")
    sys.path.insert(0, str(ROOT / "packages" / "core" / "src"))
    from pdf_translate import parmap
    from pdf_translate.memory import TranslationMemory

    m1, m2 = parmap.read_map(work / "ch1"), parmap.read_map(work / "ch2")
    merged = parmap.merge_records(m1["paragraphs"], m2["paragraphs"], set(range(43, 63)))
    # merge_records bỏ đoạn body của trang thay thế khỏi cái đầu, rồi cộng cái thứ hai; ở đây cái đầu không có đoạn trang 43-62 nên đủ
    mem = {}
    for k in ("ch1", "ch2"):
        t = TranslationMemory(work / k / "translations.json")
        t.load()
        mem.update(t.sources())
    missing = [r["id"] for r in merged if r["source_key"] not in mem]
    print(f"  {len(merged)} đoạn gộp (ch1 {len(m1['paragraphs'])}, ch2 {len(m2['paragraphs'])}); thiếu source_key trong bộ nhớ gộp: {len(missing)}")
    print("== 5. ranh giới")
    tj = texts(outputs(work / "ch12", stem)[0])
    for label, a, b in (("ch1/ch2 (42|43)", "ch1", "ch2"), ("hai dải gõ tay (30|31)", "p22_30", "p31_42")):
        ta_, tb_ = texts(outputs(work / a, stem)[0]), texts(outputs(work / b, stem)[0])
        pages = span(RUNS[a]) + span(RUNS[b])
        joint = outputs(work / ("ch12" if a == "ch1" else "ch1"), stem)[0]
        tj_ = texts(joint)
        diff = [i + 1 for i in pages if (ta_[i] if i in span(RUNS[a]) else tb_[i]) != tj_[i]]
        print(f"  {label}: trang khác lần dịch liền: {diff}")
    ta_, tp_ = texts(outputs(work / "ch1", stem)[0]), texts(outputs(work / "p30", stem)[0])
    print(f"  trang 30 dịch riêng khác trang 30 trong ch1: {ta_[29] != tp_[29]}")
    print("== Gate:", gate_ok)
    return 0


if __name__ == "__main__":
    sys.exit(main())

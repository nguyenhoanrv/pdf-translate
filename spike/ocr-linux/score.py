"""Chấm kết quả OCR so với đáp án của bộ mẫu.

  uv run python spike/ocr-linux/score.py [--preds spike/out/ocr-linux/preds] [--corpus spike/out/ocr-linux/corpus] [--json out.json]

Chỉ số (theo nhóm ảnh `syn`, `doc`, `old-slide`, `old-scan`):
  - bow_recall / bow_prec: túi từ (không kể thứ tự) giữa đáp án và kết quả, so chính xác từng ký tự sau khi chuẩn hoá ngoặc kép.
  - bow_loose: túi từ không phân biệt hoa thường và bỏ dấu câu ở hai đầu từ.
  - cer: tỉ lệ lỗi ký tự theo từng dòng đáp án (gom các từ OCR có tâm nằm trong khung dòng, xếp trái sang phải). Chỉ ảnh có khung.
  - found: tỉ lệ từ đáp án có tâm nằm trong khung một dòng OCR (đo phần phát hiện chữ, không kể đọc đúng hay sai).
  - word_iou: IoU trung bình giữa khung từ đáp án và khung từ OCR đọc đúng gần nhất (chất lượng vị trí cho phần vẽ lại).
  - line_hit: tỉ lệ dòng đáp án có một dòng OCR trùng IoU ≥ 0,5.
  - merge: số dòng OCR gộp chữ của hai dòng đáp án nằm ngang nhau (ô bảng, hai cột) trên 100 dòng đáp án.
  - s/img: giây trung bình mỗi ảnh (không kể nạp model).
"""
import argparse
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

from rapidfuzz.distance import Levenshtein

ROOT = Path(__file__).resolve().parents[2]
QUOTES = str.maketrans({"“": '"', "”": '"', "‘": "'", "’": "'", "—": "-", "–": "-", "ﬁ": "fi", "ﬂ": "fl", "ﬀ": "ff", "ﬃ": "ffi"})
SYMBOLS = "•·-–—|/\\>»*●▪■◆○"
PUNCT = "\"'.,;:!?()[]{}<>«»*·•"


def norm(t: str) -> str:
    return unicodedata.normalize("NFKC", t).translate(QUOTES)


def toks(text: str, loose: bool = False) -> Counter:
    out = Counter()
    for w in norm(text).split():
        if loose:
            w = w.strip(PUNCT).lower()
            if not w:
                continue
        if not w.strip(SYMBOLS):  # dấu đầu dòng, gạch nối, chấm giữa: lớp chữ của PDF thường không có
            continue
        out[w] += 1
    return out


def iou(a, b) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def center(b):
    return ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)


def inside(pt, b, pad=0.0) -> bool:
    h = (b[3] - b[1]) * pad
    return b[0] - h <= pt[0] <= b[2] + h and b[1] - h <= pt[1] <= b[3] + h


def score_image(gt: dict, pred: dict) -> dict:
    lines = pred["lines"]
    pred_text = " ".join(l["text"] for l in lines)
    want, got = toks(gt["text"]), toks(pred_text)
    want_l, got_l = toks(gt["text"], True), toks(pred_text, True)
    r = {"bow_hit": sum((want & got).values()), "bow_want": sum(want.values()), "bow_got": sum(got.values()),
         "loose_hit": sum((want_l & got_l).values()), "loose_want": sum(want_l.values()), "seconds": pred["seconds"]}
    if not gt["has_boxes"]:
        return r
    pwords = [w for l in lines for w in l["words"]]
    # phát hiện: tâm từ đáp án nằm trong khung một dòng OCR
    r["found"] = sum(any(inside(center(w["box"]), l["box"], 0.15) for l in lines) for w in gt["words"])
    r["words"] = len(gt["words"])
    # vị trí từ: với mỗi từ đáp án, từ OCR cùng chữ (chuẩn hoá lỏng) gần nhất có IoU > 0
    ious = []
    for w in gt["words"]:
        key = norm(w["text"]).strip(PUNCT).lower()
        best = 0.0
        for p in pwords:
            if norm(p["text"]).strip(PUNCT).lower() == key:
                best = max(best, iou(w["box"], p["box"]))
        if best > 0:
            ious.append(best)
    r["iou_sum"], r["iou_n"] = sum(ious), len(ious)
    # CER theo dòng đáp án
    dist = total = 0
    for gl in gt["lines"]:
        cand = [p for p in pwords if inside(center(p["box"]), gl["box"], 0.25)]
        cand.sort(key=lambda p: p["box"][0])
        hyp = norm(" ".join(p["text"] for p in cand))
        ref = norm(gl["text"])
        dist += Levenshtein.distance(ref, hyp)
        total += len(ref)
    r["cer_dist"], r["cer_len"] = dist, total
    # dòng
    r["line_hit"] = sum(any(iou(gl["box"], l["box"]) >= 0.5 for l in lines) for gl in gt["lines"])
    r["lines"] = len(gt["lines"])
    # gộp ngang: một dòng OCR chứa tâm từ của ≥ 2 dòng đáp án khác nhau mà hai dòng đó cùng hàng (chồng nhau theo chiều dọc)
    by_line = defaultdict(list)
    for w in gt["words"]:
        by_line[w["line"]].append(w)
    gl_box = {k: [min(w["box"][0] for w in v), min(w["box"][1] for w in v), max(w["box"][2] for w in v), max(w["box"][3] for w in v)] for k, v in by_line.items()}
    merges = 0
    for l in lines:
        ids = {w["line"] for w in gt["words"] if inside(center(w["box"]), l["box"])}
        ids = sorted(ids)
        found = False
        for i in range(len(ids)):
            for j in range(i + 1, len(ids)):
                a, b = gl_box[ids[i]], gl_box[ids[j]]
                overlap = min(a[3], b[3]) - max(a[1], b[1])
                if overlap > 0.5 * min(a[3] - a[1], b[3] - b[1]):
                    found = True
        merges += found
    r["merges"] = merges
    return r


def aggregate(rows: list[dict]) -> dict:
    s = defaultdict(float)
    for r in rows:
        for k, v in r.items():
            s[k] += v
    out = {"n": len(rows),
           "bow_recall": s["bow_hit"] / s["bow_want"] if s["bow_want"] else None,
           "bow_prec": s["bow_hit"] / s["bow_got"] if s["bow_got"] else None,
           "bow_loose": s["loose_hit"] / s["loose_want"] if s["loose_want"] else None,
           "s_per_img": s["seconds"] / len(rows) if rows else None}
    if s["words"]:
        out.update(cer=s["cer_dist"] / s["cer_len"], found=s["found"] / s["words"], word_iou=s["iou_sum"] / max(1, s["iou_n"]),
                   line_hit=s["line_hit"] / s["lines"], merge_per100=100 * s["merges"] / s["lines"])
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preds", type=Path, default=ROOT / "spike/out/ocr-linux/preds")
    ap.add_argument("--corpus", type=Path, default=ROOT / "spike/out/ocr-linux/corpus")
    ap.add_argument("--json", type=Path)
    ap.add_argument("--by-tag", action="store_true", help="tách thêm nhóm syn theo nhãn nền (light, dark, photo...)")
    ap.add_argument("--gate", help="BASE:CAND, chốt chặn hồi quy theo từng nhóm; mã thoát 1 nếu có nhóm xấu đi")
    ap.add_argument("--tol", type=float, default=1.0, help="hệ số nhân ngưỡng tụt cho phép của chốt chặn")
    args = ap.parse_args()
    args.by_tag = args.by_tag or bool(args.gate)
    manifest = json.loads((args.corpus / "manifest.json").read_text())
    gts = {m["id"]: json.loads((args.corpus / f"{m['id']}.json").read_text()) for m in manifest}
    report = {}
    for eng_dir in sorted(p for p in args.preds.iterdir() if p.is_dir()):
        rows = defaultdict(list)
        missing = 0
        for sid, gt in gts.items():
            f = eng_dir / f"{sid}.json"
            if not f.exists():
                missing += 1
                continue
            r = score_image(gt, json.loads(f.read_text()))
            rows[gt["group"]].append(r)
            rows["ALL"].append(r)
            if args.by_tag and gt["group"] == "syn":
                rows[f"syn:{gt['tags'][0]}"].append(r)
        run = json.loads((eng_dir / "_run.json").read_text()) if (eng_dir / "_run.json").exists() else {}
        report[eng_dir.name] = {"groups": {g: aggregate(v) for g, v in rows.items()}, "missing": missing,
                                "load_s": run.get("load_s"), "peak_rss_mb": run.get("peak_rss_mb"), "threads": run.get("threads")}
    groups = ["syn", "doc", "old-slide", "old-scan", "ALL"]
    if args.by_tag:
        groups += sorted({g for r in report.values() for g in r["groups"] if g.startswith("syn:")})
    fmt = lambda v, p=1: "-" if v is None else (f"{100 * v:.{p}f}" if isinstance(v, float) and v <= 1.5 else f"{v:.2f}")
    for g in groups:
        print(f"\n## {g}")
        print(f"{'engine':<14}{'n':>4}{'bow_rec':>9}{'bow_prec':>9}{'loose':>8}{'cer':>7}{'found':>7}{'w_iou':>7}{'line':>7}{'merge':>7}{'s/img':>7}")
        for eng, r in report.items():
            a = r["groups"].get(g)
            if not a:
                continue
            print(f"{eng:<14}{a['n']:>4}{fmt(a['bow_recall']):>9}{fmt(a['bow_prec']):>9}{fmt(a['bow_loose']):>8}{fmt(a.get('cer'), 2):>7}"
                  f"{fmt(a.get('found')):>7}{fmt(a.get('word_iou')):>7}{fmt(a.get('line_hit')):>7}"
                  f"{'-' if a.get('merge_per100') is None else format(a['merge_per100'], '.1f'):>7}{a['s_per_img']:>7.2f}")
    print("\nnạp model (s) / RSS đỉnh (MB):", {k: (round(v["load_s"] or 0, 1), round(v["peak_rss_mb"] or 0)) for k, v in report.items()})
    if args.json:
        args.json.write_text(json.dumps(report, indent=1))
    if args.gate:
        return gate(report, *args.gate.split(":"), args.tol)
    return 0


# chỉ số, hướng tốt (+1 cao là tốt, -1 thấp là tốt), ngưỡng tụt cho phép (điểm phần trăm)
GATE_METRICS = [("bow_recall", +1, 1.0), ("bow_prec", +1, 1.0), ("cer", -1, 1.0), ("found", +1, 1.0),
                ("line_hit", +1, 1.0), ("merge_per100", -1, 1.0)]


def gate(report: dict, base: str, cand: str, tol_scale: float) -> int:
    """Chốt chặn hồi quy: so `cand` với `base` theo TỪNG nhóm ảnh (kể cả từng loại nền), không theo trung bình chung.

    Một chỉ số của một nhóm xấu đi quá ngưỡng (× `tol_scale`) là hồi quy; có hồi quy thì trả mã 1."""
    b, c = report[base]["groups"], report[cand]["groups"]
    bad, rows = [], []
    for g in sorted(set(b) & set(c)):
        if b[g]["n"] != c[g]["n"]:
            continue
        for k, sign, tol in GATE_METRICS:
            vb, vc = b[g].get(k), c[g].get(k)
            if vb is None or vc is None:
                continue
            scale = 1 if k == "merge_per100" else 100
            delta = (vc - vb) * scale * sign
            mark = "XẤU ĐI" if delta < -tol * tol_scale else ("tốt lên" if delta > tol * tol_scale else "")
            if mark:
                rows.append(f"  {g:<14} {k:<13} {vb * scale:7.2f} -> {vc * scale:7.2f}  {mark}  (n={c[g]['n']})")
            if mark == "XẤU ĐI":
                bad.append((g, k))
    print(f"\n## Chốt chặn: {cand} so với {base} (ngưỡng {tol_scale:g} × mặc định)")
    print("\n".join(rows) or "  không nhóm nào đổi quá ngưỡng")
    print(f"KẾT QUẢ: {'KHÔNG ĐẠT, ' + str(len(bad)) + ' chỉ số xấu đi' if bad else 'ĐẠT'}")
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main())

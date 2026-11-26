"""Dựng ảnh cho trang tổng hợp: ảnh soi lỗi OCR (từ đúng xanh, sai đỏ, sót cam) và ảnh dịch đầu-cuối gốc | Vision | OCR khác.

  uv run python spike/ocr-linux/make-gallery.py --engines vision,rapid-pad,paddle-v6,tess-sparse --e2e rapid-pad

Ghi vào spike/out/ocr-linux/gallery/img/ và gallery/data.json (điểm số, danh sách ảnh) để trang HTML đọc.
"""
import argparse
import importlib.util
import json
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "spike/out/ocr-linux"
spec = importlib.util.spec_from_file_location("score", Path(__file__).with_name("score.py"))
S = importlib.util.module_from_spec(spec)
spec.loader.exec_module(S)

GREEN, RED, ORANGE = (60, 170, 40), (40, 40, 220), (0, 140, 255)


def key(t: str) -> str:
    return S.norm(t).strip(S.PUNCT).lower()


def annotate(img: np.ndarray, gt: dict, pred: dict) -> tuple[np.ndarray, dict]:
    out = img.copy()
    overlay = img.copy()
    pwords = [w for l in pred["lines"] for w in l["words"]]
    matched_gt = set()
    right = wrong = 0
    for p in pwords:
        b = p["box"]
        c = S.center(b)
        hit = [i for i, g in enumerate(gt["words"]) if key(g["text"]) == key(p["text"]) and S.inside(c, g["box"], 0.6)]
        if not key(p["text"]):
            continue
        color = GREEN if hit else RED
        right, wrong = right + bool(hit), wrong + (not hit)
        matched_gt.update(hit[:1])
        cv2.rectangle(overlay, (int(b[0]), int(b[1])), (int(b[2]), int(b[3])), color, -1)
        cv2.rectangle(out, (int(b[0]), int(b[1])), (int(b[2]), int(b[3])), color, 2)
    missed = 0
    for i, g in enumerate(gt["words"]):
        if i in matched_gt or not key(g["text"]):
            continue
        b = g["box"]
        missed += 1
        cv2.rectangle(out, (int(b[0]) - 2, int(b[1]) - 2), (int(b[2]) + 2, int(b[3]) + 2), ORANGE, 3)
    out = cv2.addWeighted(overlay, 0.28, out, 0.72, 0)
    return out, {"right": right, "wrong": wrong, "missed": missed}


def save(img: np.ndarray, path: Path, width: int = 1100) -> None:
    s = width / img.shape[1]
    if s < 1:
        img = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(path), img, [cv2.IMWRITE_JPEG_QUALITY, 82])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--engines", default="vision,rapid-pad,paddle-v6,onnxtr-fast,easy,tess-sparse")
    ap.add_argument("--e2e", default="rapid-pad,rapid-v6med", help="các OCR đặt cạnh Vision ở phần ảnh dịch")
    ap.add_argument("--picks", default="", help="id slide để soi, ngăn bởi dấu phẩy (mặc định: 4 khó nhất + 4 theo nền)")
    args = ap.parse_args()
    engines = args.engines.split(",")
    out = BASE / "gallery"
    (out / "img").mkdir(parents=True, exist_ok=True)
    corpus = BASE / "corpus"
    manifest = json.loads((corpus / "manifest.json").read_text())

    # chọn slide để soi
    syn = [m for m in manifest if m["group"] == "syn"]
    if args.picks:
        picks = args.picks.split(",")
    else:
        hard = []
        for m in syn:
            gt = json.loads((corpus / f"{m['id']}.json").read_text())
            rec = []
            for e in engines:
                f = BASE / "preds" / e / f"{m['id']}.json"
                if f.exists():
                    r = S.score_image(gt, json.loads(f.read_text()))
                    rec.append(r["bow_hit"] / max(1, r["bow_want"]))
            hard.append((float(np.mean(rec)) if rec else 1.0, m["id"]))
        hard.sort()
        picks = [sid for _, sid in hard[:4]]
        for kind in ("photo", "dark", "gradient", "light", "pastel"):
            for m in syn:
                if m["tags"][0] == kind and m["id"] not in picks:
                    picks.append(m["id"])
                    break
    ocr_items = []
    for sid in picks:
        gt = json.loads((corpus / f"{sid}.json").read_text())
        img = cv2.imread(str(corpus / f"{sid}.jpg"))
        item = {"id": sid, "tags": gt["tags"], "words": len(gt["words"]), "engines": []}
        save(img, out / "img" / f"{sid}-src.jpg")
        for e in engines:
            f = BASE / "preds" / e / f"{sid}.json"
            if not f.exists():
                continue
            ann, st = annotate(img, gt, json.loads(f.read_text()))
            save(ann, out / "img" / f"{sid}-{e}.jpg")
            item["engines"].append({"engine": e, **st})
        ocr_items.append(item)
        print(sid, [(x["engine"], x["right"], x["wrong"], x["missed"]) for x in item["engines"]])

    # ảnh dịch đầu-cuối
    import pymupdf

    e2e_items = []
    E = BASE / "e2e"
    for deck in ("opus-effort-levels", "dark-deck", "gradient-deck"):
        src = pymupdf.open(str(ROOT / f"samples/slides/{deck}.pdf"))
        docs = {"src": src}
        e2e_engines = ["vision", *args.e2e.split(",")]
        for e in e2e_engines:
            mono = next((E / f"{deck}-{e}").glob("*.vi.mono.pdf"), None)
            if mono:
                docs[e] = pymupdf.open(str(mono))
        for i in range(len(src)):
            row = {"deck": deck, "page": i + 1, "imgs": {}}
            for name, d in docs.items():
                pix = d[i].get_pixmap(dpi=120)
                a = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, pix.n)[:, :, :3]
                p = f"e2e-{deck}-p{i + 1}-{name}.jpg"
                save(cv2.cvtColor(a, cv2.COLOR_RGB2BGR), out / "img" / p, 1300)
                row["imgs"][name] = p
            e2e_items.append(row)
        for e in e2e_engines:
            log = (E / f"{deck}-{e}.log").read_text(encoding="utf-8") if (E / f"{deck}-{e}.log").exists() else ""
            for row in e2e_items:
                if row["deck"] == deck:
                    row.setdefault("warnings", {})[e] = log.count("cảnh báo bố cục")
    (out / "data.json").write_text(json.dumps({"ocr": ocr_items, "e2e": e2e_items, "e2e_engines": ["vision", *args.e2e.split(",")]}, ensure_ascii=False, indent=1))
    print(f"{len(ocr_items)} slide soi, {len(e2e_items)} trang đầu-cuối -> {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

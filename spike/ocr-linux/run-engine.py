"""Chạy một OCR trên cả bộ mẫu và ghi kết quả theo cùng dạng với Apple Vision (`imagepage/vision.py::recognize`).

  python run-engine.py <engine> <corpus_dir> <out_dir> [--only syn-001,doc-] [--threads N]

Mỗi ảnh ra `<out_dir>/<engine>/<id>.json`: {"lines": [{"text", "conf", "box": [x0,y0,x1,y1], "words": [{"text", "box"}],
"word_boxes": "native"|"split"}], "seconds"}; cộng `_run.json` với thời gian nạp model và RSS đỉnh.
Engine: vision (chỉ macOS), prod-rapid (mã sản phẩm, chạy bằng `uv run`), tess, tess-sparse, tess-dual, rapid, rapid-v5srv, paddle-v6, paddle-v5srv, onnxtr-fast, onnxtr-db, easy.
"""
import argparse
import json
import os
import re
import resource
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import cv2
import numpy as np

_WORD = re.compile(r"\S+")


def split_words(text: str, box) -> list[dict]:
    """Chia khung dòng theo tỉ lệ số ký tự (giống cách vision.py bù khi Vision không cho khung từ)."""
    x0, y0, x1, y1 = box
    span = (x1 - x0) / max(1, len(text))
    return [{"text": m.group(0), "box": [x0 + m.start() * span, y0, x0 + m.end() * span, y1]} for m in _WORD.finditer(text)]


def poly_box(poly) -> list[float]:
    p = np.asarray(poly, dtype=float).reshape(-1, 2)
    return [float(p[:, 0].min()), float(p[:, 1].min()), float(p[:, 0].max()), float(p[:, 1].max())]


def line(text: str, conf: float, box, words: list[dict] | None) -> dict:
    return {"text": text, "conf": float(conf), "box": [float(v) for v in box],
            "words": words if words else split_words(text, box), "word_boxes": "native" if words else "split"}


# ------------------------------------------------------------------------------------------------ engines
def make_vision(args):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "packages" / "core" / "src"))
    from pdf_translate.imagepage.vision import recognize

    def run(img):
        return [line(t, c, b, [{"text": w.text, "box": list(w.bbox_px)} for w in ws]) for t, c, b, ws in recognize(img)]
    return run


def _tess_tsv(img: np.ndarray, psm: int) -> list[dict]:
    with tempfile.NamedTemporaryFile(suffix=".png") as f:
        cv2.imwrite(f.name, img)
        out = subprocess.run(["tesseract", f.name, "stdout", "--psm", str(psm), "-l", "eng", "tsv"],
                             capture_output=True, text=True, check=True, env={**os.environ, "OMP_THREAD_LIMIT": "1"}).stdout
    groups: dict[tuple, list] = {}
    for row in out.splitlines()[1:]:
        c = row.split("\t")
        if len(c) < 12 or c[0] != "5" or not c[11].strip():
            continue
        x, y, w, h, conf = int(c[6]), int(c[7]), int(c[8]), int(c[9]), float(c[10])
        groups.setdefault((c[2], c[3], c[4]), []).append((c[11], conf, [x, y, x + w, y + h]))
    lines = []
    for ws in groups.values():
        box = [min(w[2][0] for w in ws), min(w[2][1] for w in ws), max(w[2][2] for w in ws), max(w[2][3] for w in ws)]
        lines.append(line(" ".join(w[0] for w in ws), np.mean([w[1] for w in ws]) / 100, box,
                          [{"text": w[0], "box": w[2], "conf": w[1]} for w in ws]))
    return lines


def _iou(a, b) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def make_tess(args, psm=3, dual=False):
    def run(img):
        lines = _tess_tsv(img, psm)
        if not dual:
            return lines
        # chữ sáng trên nền tối: chạy thêm trên ảnh đảo màu, giữ dòng nào tin hơn ở chỗ chồng nhau
        inv = _tess_tsv(255 - img, psm)
        out = list(lines)
        for l in inv:
            clash = [o for o in out if _iou(o["box"], l["box"]) > 0.3]
            if not clash:
                out.append(l)
            elif all(l["conf"] > o["conf"] for o in clash):
                out = [o for o in out if o not in clash] + [l]
        return out
    return run


def make_rapid(args, server=False, medium=False):
    from rapidocr import RapidOCR

    # tắt bộ phân loại góc (PP-OCRv4 cls): nó lật nhầm 180° các dòng dài mảnh (dòng ghi nguồn 39:1) thành chữ rác; trang ảnh luôn đặt thẳng
    params = {"Global.log_level": "error", "Global.use_cls": False, "EngineConfig.onnxruntime.intra_op_num_threads": args.threads}
    if server:
        from rapidocr import EngineType, LangDet, LangRec, ModelType, OCRVersion  # noqa: F401
        params.update({"Det.ocr_version": OCRVersion.PPOCRV5, "Rec.ocr_version": OCRVersion.PPOCRV5,
                       "Det.model_type": ModelType.SERVER, "Rec.model_type": ModelType.SERVER})
    if medium:
        from rapidocr import ModelType, OCRVersion
        params.update({"Det.ocr_version": OCRVersion.PPOCRV6, "Rec.ocr_version": OCRVersion.PPOCRV6,
                       "Det.model_type": ModelType.MEDIUM, "Rec.model_type": ModelType.MEDIUM})
    params.update(json.loads(os.environ.get("RAPID_PARAMS", "{}")))
    eng = RapidOCR(params=params)

    def run(img):
        r = eng(img, return_word_box=True)
        if r.boxes is None:
            return []
        out = []
        for i, (poly, txt, score) in enumerate(zip(r.boxes, r.txts, r.scores)):
            words = None
            if r.word_results and i < len(r.word_results) and r.word_results[i]:
                words = [{"text": t, "box": poly_box(b)} for t, _, b in r.word_results[i] if t.strip()]
            out.append(line(txt, score, poly_box(poly), words))
        return out
    return run


def make_prod_rapid(args):
    """Mã sản phẩm (`imagepage/rapid.py`), để chốt chặn so với Vision đo đúng cái app dùng; chạy bằng `uv run` trong repo."""
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "packages" / "core" / "src"))
    from pdf_translate.imagepage.rapid import recognize

    if os.environ.get("RAPID_PARAMS"):  # thử tham số khác của RapidOCR mà không sửa mã sản phẩm
        import rapidocr

        base, extra = rapidocr.RapidOCR, json.loads(os.environ["RAPID_PARAMS"])

        class Patched(base):
            def __init__(self, params=None, **kw):
                super().__init__(params={**(params or {}), **extra}, **kw)

        rapidocr.RapidOCR = Patched
    return lambda img: [line(t, c, b, [{"text": w.text, "box": list(w.bbox_px)} for w in words]) for t, c, b, words in recognize(img)]


def drop_cjk(lines: list[dict]) -> list[dict]:
    """Bỏ dòng có chữ Hán, kana hay Hangul (hệ chữ Unicode, gồm cả các khối mở rộng): model PP-OCR đa ngôn ngữ có lúc
    đọc biểu tượng thành chữ Hán ("品"); nguồn là tiếng Anh."""
    import regex

    cjk = regex.compile(r"[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]")
    return [l for l in lines if not cjk.search(l["text"])]


def shrink_lines(img: np.ndarray, lines: list[dict], margin: float = 0.06) -> list[dict]:
    """Thu khung dòng (và chiều dọc khung từ) về phần mực chữ thật trong khung, chừa `margin` × chiều cao mực.

    Dò với khung nới rộng (unclip lớn) giúp bộ nhận dạng đọc đúng hơn nhưng khung dòng to hơn chữ; phần vẽ lại và
    việc gộp dòng cần khung sát chữ. Mực lấy bằng Otsu trong khung, lớp ít điểm hơn là mực."""
    for l in lines:
        x0, y0, x1, y1 = (int(round(v)) for v in l["box"])
        x0, y0 = max(0, x0), max(0, y0)
        crop = img[y0:y1, x0:x1]
        if crop.size == 0:
            continue
        _, bw = cv2.threshold(cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY), 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        ink = bw > 0
        if ink.mean() > 0.5:
            ink = ~ink
        pts = cv2.findNonZero(ink.astype(np.uint8))
        if pts is None:
            continue
        bx, by, bw_, bh = cv2.boundingRect(pts)
        if bw_ < 3 or bh < 3:
            continue
        m = margin * bh
        nb = [x0 + bx - m, y0 + by - m, x0 + bx + bw_ + m, y0 + by + bh + m]
        nb = [max(nb[0], l["box"][0]), max(nb[1], l["box"][1]), min(nb[2], l["box"][2]), min(nb[3], l["box"][3])]
        if os.environ.get("RAPID_SHRINK") == "v":  # chỉ thu chiều dọc, giữ bề ngang của bộ dò
            nb[0], nb[2] = l["box"][0], l["box"][2]
        l["box"] = [float(v) for v in nb]
        for w in l["words"]:
            w["box"] = [w["box"][0], max(w["box"][1], nb[1]), w["box"][2], min(w["box"][3], nb[3])]
    return lines


def shrink_lines_ink(img: np.ndarray, lines: list[dict], margin: float = 0.06, vertical_only: bool = False) -> list[dict]:
    """Như `shrink_lines` nhưng đo mực bằng chính hàm của phần vẽ lại (`imagepage/layout.py`: `_ring` lấy màu nền quanh dòng,
    `_ink` tách mực theo khoảng cách màu tới nền), chịu được nền ảnh chụp và gradient tốt hơn Otsu."""
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "packages" / "core" / "src"))
    from pdf_translate.imagepage.layout import _ink, _ring
    from pdf_translate.imagepage.vision import Word

    for l in lines:
        box = tuple(l["box"])
        ring = _ring(img, box, 4)
        bg = tuple(int(v) for v in np.median(ring, axis=0)[::-1]) if len(ring) else (255, 255, 255)
        ink = _ink(img, box, bg, [Word(w["text"], tuple(w["box"])) for w in l["words"]] or None)
        if ink is None:
            continue
        x0, y0, x1, y1 = ink[1]
        m = margin * (y1 - y0)
        nb = [max(x0 - m, l["box"][0]), max(y0 - m, l["box"][1]), min(x1 + m, l["box"][2]), min(y1 + m, l["box"][3])]
        if vertical_only:  # chữ mờ gần màu nền không thành mực: thu ngang dễ cắt mất từ, nên giữ bề ngang của bộ dò
            nb[0], nb[2] = l["box"][0], l["box"][2]
        l["box"] = [float(v) for v in nb]
        for w in l["words"]:
            w["box"] = [w["box"][0], max(w["box"][1], nb[1]), w["box"][2], min(w["box"][3], nb[3])]
    return lines


def pad_words(lines: list[dict], pad: float = 0.16) -> list[dict]:
    """Nới mỗi khung từ `pad` × chiều cao dòng về hai bên (không lấn sang từ kế bên, không ra ngoài khung dòng).

    Khung từ của PP-OCR suy từ vị trí ký tự của bộ nhận dạng nên hụt ở mép trái (trung vị +0,06 chiều cao dòng so với khung
    font, Vision là -0,10); phần vẽ lại dùng khung từ để tìm mực chữ cần xoá, hụt thì sót vệt chữ gốc. Không kéo từ đầu ra
    tận mép khung dòng vì khung dòng có khi trùm cả biểu tượng đứng trước chữ."""
    for l in lines:
        ws = l["words"]
        if not ws or l["word_boxes"] != "native":
            continue
        h = l["box"][3] - l["box"][1]
        boxes = [list(w["box"]) for w in ws]
        for i, b in enumerate(boxes):
            left = ws[i - 1]["box"][2] if i else l["box"][0]
            right = ws[i + 1]["box"][0] if i + 1 < len(ws) else l["box"][2]
            b[0] = min(b[0], max(b[0] - pad * h, left))
            b[2] = max(b[2], min(b[2] + pad * h, right))
            b[1], b[3] = min(b[1], l["box"][1]), max(b[3], l["box"][3])
        for w, b in zip(ws, boxes):
            w["box"] = b
    return lines


def make_paddle(args, version="PP-OCRv6"):
    os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
    from paddleocr import PaddleOCR

    kw = dict(use_doc_orientation_classify=False, use_doc_unwarping=False, use_textline_orientation=False,
              cpu_threads=args.threads, enable_mkldnn=False)
    if version == "PP-OCRv5-server":
        kw.update(text_detection_model_name="PP-OCRv5_server_det", text_recognition_model_name="PP-OCRv5_server_rec")
    else:
        kw.update(ocr_version=version)
    eng = PaddleOCR(**kw)

    def run(img):
        res = eng.predict(img, return_word_box=True)[0]
        j = res.json["res"] if "res" in res.json else res.json
        out = []
        texts, scores, polys = j.get("rec_texts", []), j.get("rec_scores", []), j.get("rec_polys", [])
        tw, twb = j.get("text_word"), j.get("text_word_boxes")
        for i, (t, s, p) in enumerate(zip(texts, scores, polys)):
            words = None
            if tw and twb and i < len(tw):
                # text_word là danh sách mảnh (ký tự hoặc từ) theo từng dòng; gộp các mảnh thành từ theo khoảng trắng
                words, cur, cur_box = [], "", None
                for piece, b in zip(tw[i], twb[i]):
                    b = poly_box(b)
                    if not piece.strip():
                        if cur:
                            words.append({"text": cur, "box": cur_box})
                        cur, cur_box = "", None
                        continue
                    cur += piece
                    cur_box = b if cur_box is None else [min(cur_box[0], b[0]), min(cur_box[1], b[1]), max(cur_box[2], b[2]), max(cur_box[3], b[3])]
                if cur:
                    words.append({"text": cur, "box": cur_box})
                # mảnh của Paddle có khi chứa sẵn khoảng trắng ("lists, tables, and"): chia khung mảnh đó theo tỉ lệ ký tự
                words = [x for w in words for x in (split_words(w["text"], w["box"]) if " " in w["text"].strip() else [w])]
                if " ".join(w["text"] for w in words).split() != t.split():
                    words = None
            out.append(line(t, s, poly_box(p), words))
        return out
    return run


def make_onnxtr(args, det="fast_base", reco="crnn_vgg16_bn"):
    from onnxtr.models import EngineConfig, ocr_predictor
    import onnxruntime as ort

    so = ort.SessionOptions()
    so.intra_op_num_threads = args.threads
    cfg = EngineConfig(providers=["CPUExecutionProvider"], session_options=so)
    model = ocr_predictor(det, reco, det_engine_cfg=cfg, reco_engine_cfg=cfg, clf_engine_cfg=cfg, resolve_blocks=False)

    def run(img):
        h, w = img.shape[:2]
        page = model([cv2.cvtColor(img, cv2.COLOR_BGR2RGB)]).export()["pages"][0]
        out = []
        for block in page["blocks"]:
            for ln in block["lines"]:
                words = [{"text": wd["value"], "box": [wd["geometry"][0][0] * w, wd["geometry"][0][1] * h, wd["geometry"][1][0] * w, wd["geometry"][1][1] * h],
                          "conf": wd["confidence"]} for wd in ln["words"] if wd["value"].strip()]
                if not words:
                    continue
                (gx0, gy0), (gx1, gy1) = ln["geometry"]
                out.append(line(" ".join(x["text"] for x in words), np.mean([x["conf"] for x in words]), [gx0 * w, gy0 * h, gx1 * w, gy1 * h], words))
        return out
    return run


def make_easy(args):
    import torch
    import easyocr

    torch.set_num_threads(args.threads)
    reader = easyocr.Reader(["en"], gpu=False, verbose=False)

    def run(img):
        return [line(t, c, poly_box(b), None) for b, t, c in reader.readtext(img, paragraph=False) if t.strip()]
    return run


_BLOCK = re.compile(r"<BLOCK>([a-z_]+)(?:<LEVEL\d+>)?\[(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\]<FORK>(.*?)(?=<BLOCK>|<PAGE>|$)", re.S)


def make_uocr(args, crop_mode=False):
    """Unlimited-OCR 2 trên CPU: chỉ có khung theo khối (toạ độ 0..1000), nên mỗi khối là một "dòng", từ chia đều theo ký tự."""
    import torch
    from PIL import Image
    from transformers import AutoModel, AutoTokenizer

    torch.set_num_threads(args.threads)
    torch.Tensor.cuda = lambda self, *a, **k: self  # mã của model gọi .cuda() cứng ở hai chỗ
    name = "baidu/Unlimited-OCR-2"
    tok = AutoTokenizer.from_pretrained(name, trust_remote_code=True)
    model = AutoModel.from_pretrained(name, trust_remote_code=True, use_safetensors=True, torch_dtype=torch.bfloat16).eval()

    def run(img):
        h, w = img.shape[:2]
        pil = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
        with torch.inference_mode():
            raw = model.infer(tok, image_file=pil, crop_mode=crop_mode, eval_mode=True, max_new_tokens=args.max_tokens,
                              no_repeat_ngram_size=35, ngram_window=128)
        run.last_raw = raw
        out = []
        for kind, x0, y0, x1, y1, body in _BLOCK.findall(raw):
            if kind in ("image", "figure", "chart", "seal"):
                continue
            text = re.sub(r"<[^>]+>", " ", body)  # bảng HTML, thẻ đặc biệt
            box = [int(x0) / 1000 * w, int(y0) / 1000 * h, int(x1) / 1000 * w, int(y1) / 1000 * h]
            for i, part in enumerate(t for t in text.split("\n") if t.strip()):
                out.append(line(" ".join(part.split()), 1.0, box, None))
        return out
    run.last_raw = ""
    return run


ENGINES = {
    "vision": make_vision,
    "tess": lambda a: make_tess(a, 3),
    "tess-sparse": lambda a: make_tess(a, 11),
    "tess-dual": lambda a: make_tess(a, 11, dual=True),
    "rapid": make_rapid,
    "prod-rapid": make_prod_rapid,
    "rapid-v5srv": lambda a: make_rapid(a, server=True),
    "rapid-v6med": lambda a: (lambda run: (lambda img: pad_words(run(img))))(make_rapid(a, medium=True)),
    "rapid-pad": lambda a: (lambda run: (lambda img: pad_words(drop_cjk({"1": shrink_lines, "v": shrink_lines, "ink": shrink_lines_ink, "ink-v": lambda i, ls: shrink_lines_ink(i, ls, vertical_only=True)}.get(os.environ.get("RAPID_SHRINK", ""), lambda _i, ls: ls)(img, run(img))))))(make_rapid(a)),
    "paddle-v6": lambda a: make_paddle(a, "PP-OCRv6"),
    "paddle-v5srv": lambda a: make_paddle(a, "PP-OCRv5-server"),
    "onnxtr-fast": lambda a: make_onnxtr(a, "fast_base", "crnn_vgg16_bn"),
    "onnxtr-db": lambda a: make_onnxtr(a, "db_resnet50", "parseq"),
    "easy": make_easy,
    "uocr": make_uocr,
    "uocr-gundam": lambda a: make_uocr(a, crop_mode=True),
}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("engine", choices=sorted(ENGINES))
    ap.add_argument("corpus", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("--only", default="", help="chỉ các id bắt đầu bằng một trong các tiền tố này, ngăn bởi dấu phẩy")
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--max-tokens", type=int, default=3000)
    ap.add_argument("--tag", default="", help="tên thư mục kết quả (mặc định là tên engine), để thử nhiều cấu hình")
    args = ap.parse_args()
    manifest = json.loads((args.corpus / "manifest.json").read_text())
    prefixes = [p for p in args.only.split(",") if p]
    items = [m for m in manifest if not prefixes or any(m["id"].startswith(p) for p in prefixes)]
    out = args.out / (args.tag or args.engine)
    out.mkdir(parents=True, exist_ok=True)
    t0 = time.perf_counter()
    run = ENGINES[args.engine](args)
    load_s = time.perf_counter() - t0
    total = 0.0
    errors = {}
    for m in items:
        img = cv2.imread(str(args.corpus / f"{m['id']}.jpg"))
        t = time.perf_counter()
        try:
            lines = run(img)
        except Exception as e:  # noqa: BLE001 - ghi lỗi từng ảnh, chạy tiếp
            errors[m["id"]] = repr(e)[:500]
            print(f"{m['id']}: LỖI {e!r}", flush=True)
            continue
        dt = time.perf_counter() - t
        total += dt
        rec = {"lines": lines, "seconds": dt}
        if getattr(run, "last_raw", None):
            rec["raw"] = run.last_raw
        (out / f"{m['id']}.json").write_text(json.dumps(rec, ensure_ascii=False))
        print(f"{m['id']}: {len(lines)} dòng, {dt:.2f}s", flush=True)
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    rss_mb = rss / 1024 / 1024 if sys.platform == "darwin" else rss / 1024
    (out / "_run.json").write_text(json.dumps({"engine": args.engine, "images": len(items), "load_s": load_s, "total_s": total,
                                               "peak_rss_mb": rss_mb, "threads": args.threads, "errors": errors}, indent=1))
    print(f"{args.engine}: {len(items)} ảnh, nạp {load_s:.1f}s, chạy {total:.1f}s, RSS đỉnh {rss_mb:.0f} MB, lỗi {len(errors)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

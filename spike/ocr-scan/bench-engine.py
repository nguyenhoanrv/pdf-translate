"""Đo thời gian CPU (không phải giây đồng hồ: máy hay bận việc khác) của engine RapidOCR trên vài trang, theo từng cấu hình.

  uv run python spike/ocr-scan/bench-engine.py [--pages doc-bert-p2,doc-attn-p4,doc-bert-p4] [--reps 2]

Mỗi cấu hình đọc cùng các ảnh; in giây CPU và đồng hồ cho bước dò (`use_rec=False`) và bước đọc đủ, cùng số dòng và số ký tự để thấy
cấu hình có làm mất chữ không (đo chữ thật ở `scan-ab.py gate`). Cấu hình = dict các tham số `params` của RapidOCR.
"""
import argparse
import sys
import time
from pathlib import Path

import cv2
from rapidocr import ModelType

ROOT = Path(__file__).resolve().parents[2]
CORPUS = ROOT / "spike/out/ocr-linux/corpus"
BASE = {"Global.log_level": "error", "Global.use_cls": False, "EngineConfig.onnxruntime.intra_op_num_threads": 1}
CONFIGS = {
    "nền": {},
    "rec_batch1": {"Rec.rec_batch_num": 1},
    "rec_tiny+batch1": {"Rec.model_type": ModelType.TINY, "Rec.rec_batch_num": 1},
    "rec_tiny+batch2": {"Rec.model_type": ModelType.TINY, "Rec.rec_batch_num": 2},
    "batch1+det1024": {"Rec.rec_batch_num": 1, "Det.limit_type": "max", "Det.limit_side_len": 1024},
    "batch1+arena": {"Rec.rec_batch_num": 1, "EngineConfig.onnxruntime.enable_cpu_mem_arena": True},
}


def run(params: dict, images, reps: int, det_only: bool):
    from rapidocr import RapidOCR

    engine = RapidOCR(params={**BASE, "Global.use_rec": not det_only, **params})
    engine(images[0])  # khởi động
    best = None
    for _ in range(reps):
        cpu0, wall0 = time.process_time(), time.monotonic()
        lines = chars = 0
        for img in images:
            r = engine(img, use_det=True, use_cls=False, use_rec=not det_only)
            n = 0 if r.boxes is None else len(r.boxes)
            lines += n
            chars += 0 if det_only or r.txts is None else sum(len(t) for t in r.txts)
        cpu, wall = time.process_time() - cpu0, time.monotonic() - wall0
        if best is None or cpu < best[0]:
            best = (cpu, wall, lines, chars)
    return best


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pages", default="doc-bert-p2,doc-attn-p4,doc-bert-p4")
    ap.add_argument("--reps", type=int, default=2)
    ap.add_argument("--only")
    args = ap.parse_args()
    images = [cv2.imread(str(CORPUS / f"{p}.jpg"), cv2.IMREAD_COLOR) for p in args.pages.split(",")]
    print(f"{len(images)} trang, ảnh {images[0].shape[1]}x{images[0].shape[0]}")
    for name, params in CONFIGS.items():
        if args.only and name not in args.only.split(","):
            continue
        det = run(params, images, args.reps, True)
        full = run(params, images, args.reps, False)
        print(f"{name:<16} dò: cpu {det[0]:5.1f}s đồng hồ {det[1]:5.1f}s {det[2]:4d} dòng | đủ: cpu {full[0]:5.1f}s đồng hồ {full[1]:5.1f}s {full[2]:4d} dòng {full[3]:5d} ký tự")
    return 0


if __name__ == "__main__":
    sys.exit(main())

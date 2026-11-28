"""Chạy `pdf-translate` với một OCR khác thay Apple Vision ở đường vẽ lại trang ảnh, để so ảnh dịch cuối cùng.

  uv run --with rapidocr==3.10.0 --with onnxruntime python spike/ocr-linux/translate-with-ocr.py rapid -- translate deck.pdf --image-mode overlay --out DIR

Thay `imagepage.vision.recognize` bằng engine của `run-engine.py` (cùng dạng kết quả), giữ nguyên mọi bước còn lại của pipeline.
"""
import argparse
import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "packages" / "core" / "src"))


def main() -> int:
    argv = sys.argv[1:]
    split = argv.index("--") if "--" in argv else len(argv)
    ap = argparse.ArgumentParser()
    ap.add_argument("engine")
    ap.add_argument("--threads", type=int, default=4)
    args = ap.parse_args(argv[:split])
    spec = importlib.util.spec_from_file_location("run_engine", Path(__file__).with_name("run-engine.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    run = mod.ENGINES[args.engine](args)

    from pdf_translate.imagepage import vision

    def recognize(image, languages=("en-US",)):
        return [(l["text"], l["conf"], tuple(l["box"]), [vision.Word(w["text"], tuple(w["box"])) for w in l["words"]]) for l in run(image)]

    vision.recognize = recognize
    vision.vision_available = lambda: True
    import pdf_translate.imagepage as ip

    ip.vision_available = lambda: True
    from pdf_translate.cli import main as cli_main

    sys.argv = ["pdf-translate", *argv[split + 1:]]
    return cli_main() or 0


if __name__ == "__main__":
    raise SystemExit(main())

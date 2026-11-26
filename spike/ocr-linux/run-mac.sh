#!/bin/sh
# Đo độ đúng của các OCR nặng ngay trên Mac (cùng trọng số với bản Linux), song song, cache model trong spike/out.
#   sh spike/ocr-linux/run-mac.sh engine ...
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT"
C=$ROOT/spike/out/ocr-linux/cache-mac; L=$ROOT/spike/out/ocr-linux/logs; mkdir -p "$C" "$L"
COMMON="--with numpy<2.3 --with opencv-python-headless==4.11.0.86 --with pillow"
for e in "$@"; do
  case $e in
    paddle*) EXTRA="--with paddlepaddle==3.2.2 --with paddleocr==3.7.0";;
    easy) EXTRA="--with torch --with torchvision --with easyocr==1.7.2";;
    onnxtr*) EXTRA="--with onnxtr[cpu]==0.10.0";;
    rapid*) EXTRA="--with rapidocr==3.10.0 --with onnxruntime==1.32.0 --with regex";;
  esac
  PADDLE_PDX_CACHE_HOME=$C/paddlex PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True EASYOCR_MODULE_PATH=$C/easyocr ONNXTR_CACHE_DIR=$C/onnxtr \
    uv run --no-project --python 3.12 $COMMON $EXTRA python spike/ocr-linux/run-engine.py "$e" spike/out/ocr-linux/corpus spike/out/ocr-linux/preds --threads 3 >| "$L/$e.log" 2>&1 &
done
wait
for e in "$@"; do tail -1 "$L/$e.log"; done

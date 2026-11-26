#!/bin/sh
# Dựng bộ scan thử rồi OCR bằng cả ba cách; Tesseract bị giấu khỏi PATH ở hai cách RapidOCR để chắc không dùng tới nó.
#   sh spike/ocr-scan/run-ocr.sh
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT"
O=spike/out/ocr-scan
mkdir -p "$O"
R="uv run --with rapidocr==3.10.0 --with onnxruntime==1.32.0 --with regex nice python spike/ocr-scan/scan-ab.py"
$R corpus "$O"
for v in tess plugin pymupdf; do
  hide=""
  [ "$v" != tess ] && hide=--hide-tesseract
  for d in synth-scan real-scan; do
    $R ocr "$v" "$O/$d.pdf" "$O/$d.$v.pdf" $hide >| "$O/$d.$v.log" 2>&1 || { echo "$d $v HỎNG"; tail -5 "$O/$d.$v.log"; continue; }
    echo "$d $(tail -1 "$O/$d.$v.log")"
  done
done
for d in synth-scan real-scan; do
  $R score "$O/$d.truth.json" "$O/$d.tess.pdf" "$O/$d.plugin.pdf" "$O/$d.pymupdf.pdf" 2>/dev/null || true
done

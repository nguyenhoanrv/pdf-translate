#!/bin/sh
# Chạy lần lượt các OCR trong container (4 luồng mỗi OCR), cache model ở spike/out/ocr-linux/cache.
#   sh spike/ocr-linux/run-all.sh [engine ...]
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT=$ROOT/spike/out/ocr-linux
mkdir -p "$OUT/cache" "$OUT/logs"
ENGINES=${*:-"tess tess-sparse tess-dual rapid rapid-v5srv onnxtr-fast onnxtr-db paddle-v6 paddle-v5srv easy"}
for e in $ENGINES; do
  case $e in
    tess*) venv=tess;; rapid*) venv=rapid;; paddle*) venv=paddle;; onnxtr*) venv=onnxtr;; easy) venv=easy;;
  esac
  echo "== $e"
  docker run --rm -v "$ROOT/spike/ocr-linux:/work:ro" -v "$OUT/corpus:/corpus:ro" -v "$OUT/preds:/preds" \
    -v "$OUT/cache:/root/.cache" -v "$OUT/cache/paddlex:/root/.paddlex" -e HOME=/root \
    pdft-ocr-bench /opt/v/$venv/bin/python /work/run-engine.py "$e" /corpus /preds --threads 4 >| "$OUT/logs/$e.log" 2>&1
  tail -1 "$OUT/logs/$e.log"
done

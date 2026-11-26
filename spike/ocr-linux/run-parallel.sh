#!/bin/sh
# Chạy song song nhiều OCR, mỗi container 1 luồng (đo độ đúng; tốc độ đo riêng bằng run-all.sh).
#   sh spike/ocr-linux/run-parallel.sh "engine[:tiền tố,...]" ...
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT=$ROOT/spike/out/ocr-linux
for spec in "$@"; do
  e=${spec%%:*}; only=""; [ "$spec" != "$e" ] && only=${spec#*:}
  case $e in tess*) v=tess;; rapid*) v=rapid;; paddle*) v=paddle;; onnxtr*) v=onnxtr;; easy) v=easy;; esac
  docker run --rm -v "$ROOT/spike/ocr-linux:/work:ro" -v "$OUT/corpus:/corpus:ro" -v "$OUT/preds:/preds" \
    -v "$OUT/cache:/root/.cache" -v "$OUT/cache/paddlex:/root/.paddlex" pdft-ocr-bench \
    /opt/v/$v/bin/python /work/run-engine.py "$e" /corpus /preds --threads 1 --only "$only" >| "$OUT/logs/$e.log" 2>&1 &
done
wait
for spec in "$@"; do tail -1 "$OUT/logs/${spec%%:*}.log"; done

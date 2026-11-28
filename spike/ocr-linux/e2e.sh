#!/bin/sh
# Chạy đường vẽ lại trang ảnh trên 3 bộ slide với Apple Vision và một OCR khác, bằng LLM giả (packages/core/tests/support/stub_llm.py, không tốn tiền).
# LLM giả trả "[VI] <chữ nguồn>", nên chữ vẽ lại chính là chữ OCR đọc được: so ảnh là so OCR cộng phần vẽ lại.
#   sh spike/ocr-linux/e2e.sh <engine> [cổng stub, mặc định 9931]
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
ENGINE=$1
PORT=${2:-9931}
OUT=$ROOT/spike/out/ocr-linux/e2e
mkdir -p "$OUT"
cd "$ROOT"
CFG=$OUT/stub.cfg
printf 'OPENAI_API_KEY=stub\n' >| "$CFG"
uv run python packages/core/tests/support/stub_llm.py --port "$PORT" --log "$OUT/stub-requests.log" >/dev/null 2>&1 &
STUB=$!
trap 'kill $STUB 2>/dev/null' EXIT
sleep 2
LLM="--env-file $CFG --model openai/stub --review-model openai/stub --glossary-model openai/stub --api-base http://127.0.0.1:$PORT/v1"
for deck in opus-effort-levels dark-deck gradient-deck; do
  pdf=samples/slides/$deck.pdf
  if [ ! -f "$OUT/$deck-vision/result.json" ]; then
    uv run pdf-translate translate "$pdf" --image-mode overlay $LLM --out "$OUT/$deck-vision" >| "$OUT/$deck-vision.log" 2>&1
  fi
  uv run --with rapidocr==3.10.0 --with onnxruntime==1.32.0 --with regex python spike/ocr-linux/translate-with-ocr.py "$ENGINE" -- \
    translate "$pdf" --image-mode overlay $LLM --out "$OUT/$deck-$ENGINE" >| "$OUT/$deck-$ENGINE.log" 2>&1
  echo "$deck xong"
done

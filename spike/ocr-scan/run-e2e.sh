#!/bin/sh
# Dịch bộ scan thử qua toàn pipeline (--ocr force) với ba cách OCR, bằng LLM giả (packages/core/tests/support/stub_llm.py, không tốn tiền).
# LLM giả trả "[VI] <chữ nguồn>", nên chữ trong bản mono là chữ BabelDOC nhận từ lớp OCR: chấm nó với đáp án là chấm cả đường.
#   sh spike/ocr-scan/run-e2e.sh [cổng stub, mặc định 9941]; VARIANTS="tess plugin" để chạy một phần (lượt đã có result.json được bỏ qua)
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PORT=${1:-9941}
O=$ROOT/spike/out/ocr-scan
cd "$ROOT"
CFG=$O/stub.cfg
printf 'OPENAI_API_KEY=stub\n' >| "$CFG"
uv run python packages/core/tests/support/stub_llm.py --port "$PORT" --log "$O/stub-requests.log" >/dev/null 2>&1 &
STUB=$!
trap 'kill $STUB 2>/dev/null' EXIT
sleep 2
LLM="--env-file $CFG --model openai/stub --review-model openai/stub --glossary-model openai/stub --api-base http://127.0.0.1:$PORT/v1"
R="uv run nice python spike/ocr-scan/scan-ab.py"
for d in real-scan synth-scan extra-scan; do
  for v in ${VARIANTS:-tess-deskew prod}; do
    out=$O/e2e/$d-$v
    [ -f "$out/result.json" ] && continue
    start=$(date +%s)
    $R translate "$v" -- translate "$O/$d.pdf" --ocr force $LLM --out "$out" >| "$out.log" 2>&1 || { echo "$d $v HỎNG"; tail -5 "$out.log"; continue; }
    echo "$d $v xong sau $(( $(date +%s) - start )) giây"
  done
  $R score "$O/$d.truth.json" --pages "$O"/e2e/$d-*/$d.vi.mono.pdf >| "$O/e2e/$d.score.jsonl" || true
done

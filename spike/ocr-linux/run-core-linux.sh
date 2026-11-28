#!/bin/sh
# Chạy lõi dòng lệnh trong container Linux (Debian, không Tesseract, không Apple Vision) để chứng minh trang ảnh và scan chạy bằng RapidOCR.
#   sh spike/ocr-linux/run-core-linux.sh   (cần Docker; lần đầu cài thư viện từ uv.lock, vài phút)
# Kết quả ở spike/out/ocr-linux/core-linux/ (log từng bước).
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT=$ROOT/spike/out/ocr-linux/core-linux
mkdir -p "$OUT"
docker run --rm -v "$ROOT":/repo:ro -v "$OUT":/out -v pdft-linux-uv-cache:/root/.cache/uv -v pdft-linux-models:/root/.cache -e UV_LINK_MODE=copy python:3.12-slim-bookworm sh -c '
set -eu
apt-get update -qq && apt-get install -y -qq --no-install-recommends libgl1 libglib2.0-0 libgomp1 >/dev/null
pip install -q uv
mkdir /work && tar -C /repo --exclude=./.venv --exclude=./app --exclude=./spike --exclude=./plans --exclude=./.git --exclude=./.claude -cf - . | tar -C /work -xf -
cd /work
uv sync --frozen >/out/sync.log 2>&1
echo "== môi trường: $(uname -m), tesseract: $(command -v tesseract || echo không có), Vision: $(uv run python -c "from pdf_translate.imagepage.vision import vision_available, image_backend; print(vision_available(), image_backend())")"
for t in imagepage-rapid-check ocr-rapid-check deskew-box-check; do
  echo "== tests/$t.py"; uv run python tests/$t.py >/out/$t.log 2>&1 && echo "đạt" || { echo "KHÔNG ĐẠT"; tail -15 /out/$t.log; }
done
uv run python packages/core/tests/support/stub_llm.py --port 9961 >/dev/null 2>&1 &
sleep 3
export OPENAI_API_KEY=stub
for f in samples/slides/opus-effort-levels.pdf samples/slides/dark-deck.pdf samples/scan/attention-scanned.pdf; do
  n=$(basename $f .pdf)
  uv run pdf-translate translate $f --out /out/$n --model openai/stub --api-base http://127.0.0.1:9961/v1 --pages 1-3 >/out/$n.log 2>&1 && rc=0 || rc=$?
  echo "== translate $n rc=$rc: $(python -c "import json;r=json.load(open(\"/out/$n/result.json\"));print(r[\"status\"], \"image_pages\", r.get(\"image_pages\"), \"ocr\", bool(r.get(\"ocr\")), \"paragraphs\", r.get(\"paragraph_count\"), \"warnings\", len(r.get(\"layout_warnings\", [])))")"
done
'

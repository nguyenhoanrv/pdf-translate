#!/bin/zsh
# Chạy lõi đóng gói (apps/desktop/src-tauri/resources/core) trong môi trường sạch: PATH tối thiểu, HOME rỗng (không cache nào), mạng bị chặn
# (proxy trỏ vào cổng đóng; chỉ LLM giả cục bộ nối được). Bằng chứng lõi tự chứa: không uv, không repo, không tải gì.
#   zsh spike/ocr-scan/run-bundled-core.sh [thư mục làm việc]
set -u
ROOT=${0:A:h:h:h}
CORE=${CORE:-$ROOT/app/src-tauri/resources/core}  # CORE=…/PDF\ Translate.app/Contents/Resources/core để thử bản đã vào gói app
T=${1:-$ROOT/spike/out/bundled-core}
mkdir -p $T/home
(cd $ROOT && uv run python packages/core/tests/support/stub_llm.py --port 9963 >/dev/null 2>&1 &)
sleep 3
runclean() { env -i PATH=/usr/bin:/bin HOME=$T/home OPENAI_API_KEY=stub HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 ALL_PROXY=http://127.0.0.1:9 NO_PROXY=127.0.0.1,localhost HF_HUB_OFFLINE=1 "$@"; }
runclean $CORE/bin/pdf-translate translate --help 2>&1 | grep -q -- --progress-json && echo "ok  --help nhắc --progress-json" || echo "LỖI --help"
while IFS='|' read -r pdf args; do
  n=$(basename $pdf .pdf); s=$(date +%s)
  runclean $CORE/bin/pdf-translate translate $ROOT/$pdf --out $T/out-$n --model openai/stub --api-base http://127.0.0.1:9963/v1 ${=args} >| $T/out-$n.log 2>&1
  rc=$?
  echo "$n rc=$rc $(( $(date +%s) - s ))s $(python3 -c "import json;r=json.load(open('$T/out-$n/result.json'));print(r['status'], 'image_pages', r.get('image_pages'), 'ocr', bool(r.get('ocr')), 'paragraphs', r.get('paragraph_count'))" 2>&1 | tail -1)"
done <<'LIST'
samples/bert/bert.pdf|--pages 1
samples/scan/attention-scanned.pdf|--pages 1 --ocr force
samples/slides/dark-deck.pdf|--pages 1-2
LIST
pkill -f "stub_llm.py --port 9963"

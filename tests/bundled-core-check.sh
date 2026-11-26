#!/bin/zsh
# Kiểm lõi đóng gói của app chạy đủ mọi đường lệnh trong môi trường sạch (PATH tối thiểu, HOME rỗng, mạng bị chặn trừ LLM giả
# cục bộ) và in kích thước của lõi. Bằng chứng lõi tự chứa: không uv, không repo, không tải gì lúc chạy.
#
#   zsh tests/bundled-core-check.sh
#   CORE=".../PDF Translate.app/Contents/Resources/core" zsh tests/bundled-core-check.sh   # lõi đã nằm trong app
#   TRACE=1 zsh tests/bundled-core-check.sh    # thêm: ghi module mọi tiến trình đã nạp, liệt kê gói không đường nào dùng
#
# Các đường: translate (PDF có chữ, PDF scan --ocr force, slide ảnh), glossary, ocr, annotate, assist (explain và chat), check.
# Chạy lại sau mỗi lần đổi build-core.sh hay nâng pdf2zh_next, BabelDOC, litellm-core: danh sách gói bị cắt dựa vào bài này.
set -u
ROOT=${0:A:h:h}
CORE=${CORE:-$ROOT/app/src-tauri/resources/core}
CORE=${CORE:A}
PORT=${PORT:-9971}
WORK=$(mktemp -d "${TMPDIR:-/tmp}/bundled-core-check.XXXXXX")

[[ -x $CORE/bin/pdf-translate ]] || { echo "Lỗi: không thấy $CORE/bin/pdf-translate; chạy app/scripts/build-core.sh trước." >&2; exit 2; }

# Cổng đã có người nghe (một lần chạy khác của bài này?) thì dừng: lõi sẽ nói chuyện với stub của người khác.
nc -z 127.0.0.1 $PORT 2>/dev/null && { echo "Lỗi: cổng $PORT đang bận; đặt PORT=<cổng trống>." >&2; exit 2; }
# Chạy thẳng python của môi trường repo (không qua uv run) để $! là đúng PID của stub, và chỉ dừng đúng tiến trình đó.
REPO_PY=$(cd $ROOT && uv run python -c 'import sys; print(sys.executable)') || { echo "Lỗi: không chạy được uv run trong $ROOT." >&2; exit 2; }
(cd $ROOT && exec $REPO_PY tests/stub-llm.py --port $PORT >$WORK/stub-llm.log 2>&1) &
STUB=$!
trap 'kill $STUB 2>/dev/null' EXIT
for _ in {1..50}; do nc -z 127.0.0.1 $PORT 2>/dev/null && break; sleep 0.2; done
nc -z 127.0.0.1 $PORT 2>/dev/null || { echo "Lỗi: LLM giả không lên ở cổng $PORT (xem $WORK/stub-llm.log)." >&2; exit 2; }

ARGS=($CORE $WORK http://127.0.0.1:$PORT/v1)
[[ ${TRACE:-0} == 1 ]] && { mkdir -p $WORK/mods; ARGS+=(--trace $WORK/mods); }
$CORE/python/bin/python3 -I -B $ROOT/tests/bundled-core-paths.py $ARGS  # -B: bài kiểm không được ghi bytecode vào lõi
rc=$?

echo "== kích thước"
echo "  $(du -sm $CORE | cut -f1) MB thô"
echo "  $(tar cf - -C ${CORE:h} ${CORE:t} | gzip -6 | wc -c | awk '{printf "%d", $1/1048576}') MB nén gzip -6"
[[ ${TRACE:-0} == 1 ]] && $CORE/python/bin/python3 -I -B $ROOT/tests/bundled-unused-report.py $CORE $WORK/mods
# Lõi không mang bytecode và lệnh khởi chạy ghi bytecode vào ~/Library/Caches: một .pyc trong lõi là bundle app bị ghi lúc chạy.
pyc=$(find $CORE -type f -name '*.pyc' | wc -l | tr -d ' ')
if [[ $pyc != 0 ]]; then echo "  LỖI lõi có $pyc file .pyc (bytecode gói sẵn hoặc bị ghi lúc chạy)"; rc=1; else echo "  ok   lõi không có file .pyc"; fi
echo "== log trong $WORK"
exit $rc

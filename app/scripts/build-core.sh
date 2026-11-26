#!/usr/bin/env bash
# Dựng lõi Python tự chứa cho app: Python di động + thư viện đã khoá + model OCR + font/model BabelDOC, để app chạy
# trên máy không có uv, không có repo và không cần mạng (trừ lời gọi LLM).
#
# Dùng: app/scripts/build-core.sh [thư-mục-ra]    (mặc định app/src-tauri/resources/core)
# Cần mạng ở lúc build (tải thư viện và model); chạy lại thì dựng lại từ đầu, phần đã tải được giữ trong app/.build-cache.
# Chỉ Apple Silicon (không ký, không universal): thư viện nhị phân là bản của máy build.
#
# Kết quả:
#   bin/pdf-translate      lệnh khởi chạy (đặt PYTHONPATH và đường tới model theo vị trí của chính nó)
#   python/                CPython di động của uv (python-build-standalone)
#   site-packages/         thư viện của uv.lock (không dev) và pdf_translate, đã cắt gói không dùng, đã biên dịch sẵn
#   models/rapidocr/       hai file onnx của RapidOCR
#   models/babeldoc/       font, model bố cục, cmap, tiktoken của BabelDOC
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="${1:-$ROOT/app/src-tauri/resources/core}"
CACHE="$ROOT/app/.build-cache"
PYVER="3.12"

die() {
  echo "Lỗi: $*" >&2
  exit 1
}

[[ "$(uname -s)" == "Darwin" && "$(uname -m)" == "arm64" ]] || die "chỉ dựng được trên macOS Apple Silicon."
command -v uv >/dev/null || die "không thấy uv. Cài từ https://docs.astral.sh/uv/."
[[ -n "$OUT" && "$OUT" != "/" ]] || die "thư mục ra không hợp lệ."

# Không xoá *.pyi: lazy_loader của skimage nạp module qua file stub, thiếu là lỗi ngay lúc import.
# Gói không dùng: không có đường nào của lõi nạp chúng (đã thử dịch PDF có chữ, PDF scan và trang ảnh khi bỏ từng gói). gradio kéo theo
# giao diện web của pdf2zh_next, pandas và sklearn là phụ thuộc kéo theo, boto3 chỉ litellm nạp khi gọi Bedrock, PyObjCTest là dữ liệu thử.
PRUNE_PACKAGES=(gradio gradio_client pandas sklearn PyObjCTest boto3 botocore s3transfer language_data bin)

echo "== Python di động $PYVER"
uv python install "$PYVER" >/dev/null
# Thư mục CPython của uv, không phải python của .venv trong repo (`uv python find` có thể trả về cái sau)
PY_HOME="$(ls -d "$(uv python dir)"/cpython-"$PYVER".*-macos-aarch64-none 2>/dev/null | sort -V | tail -1)"
[[ -x "$PY_HOME/bin/python3" ]] || die "không thấy CPython của uv tại $PY_HOME."

echo "== Dựng lại $OUT"
rm -rf "${OUT:?}"
mkdir -p "$OUT/bin" "$OUT/models" "$CACHE"
touch "$OUT/.gitkeep"  # Tauri đòi thư mục resources có mặt ngay cả khi chưa dựng lõi; file này được commit
cp -R "$PY_HOME" "$OUT/python"
PYTHON="$OUT/python/bin/python3"

echo "== Cài thư viện theo uv.lock"
REQ="$CACHE/requirements.txt"
(cd "$ROOT" && uv export --frozen --no-dev --no-editable --no-emit-project --no-hashes -o "$REQ" >/dev/null)
uv pip install --python "$PYTHON" --target "$OUT/site-packages" --no-deps -r "$REQ" -q
uv pip install --python "$PYTHON" --target "$OUT/site-packages" --no-deps "$ROOT" -q

echo "== Cắt gói không dùng"
for pkg in "${PRUNE_PACKAGES[@]}"; do
  rm -rf "${OUT:?}/site-packages/${pkg:?}"
done
find "$OUT/site-packages" -type d \( -name tests -o -name test \) -prune -exec rm -rf {} +

echo "== Model OCR và font BabelDOC (tải một lần vào $CACHE/home)"
STAGE="$CACHE/home"
mkdir -p "$STAGE"
HOME="$STAGE" PYTHONPATH="$OUT/site-packages" "$PYTHON" - <<'PY'
from pdf_translate import rapid_engine
from babeldoc.assets.assets import warmup

rapid_engine.get_engine()  # tải hai model onnx vào ~/.cache/pdf-translate/rapidocr
warmup()  # font, model bố cục, cmap, tiktoken vào ~/.cache/babeldoc
PY
mkdir -p "$OUT/models/rapidocr"
cp "$STAGE"/.cache/pdf-translate/rapidocr/*.onnx "$OUT/models/rapidocr/"
cp -R "$STAGE/.cache/babeldoc" "$OUT/models/babeldoc"
rm -rf "${OUT:?}/models/babeldoc/working" "${OUT:?}/models/babeldoc/cache.v1.db"

echo "== Biên dịch sẵn (lõi không ghi vào bundle lúc chạy)"
"$PYTHON" -m compileall -q -j 0 "$OUT/site-packages" "$OUT/python/lib" >/dev/null 2>&1 || true

cat >"$OUT/bin/pdf-translate" <<'SH'
#!/bin/sh
# Lệnh khởi chạy của lõi đóng gói: mọi đường dẫn tính từ vị trí của chính file này, nên dời cả thư mục core đi đâu cũng chạy.
here=$(cd "$(dirname "$0")/.." && pwd -P)
export PYTHONPATH="$here/site-packages"
export PYTHONNOUSERSITE=1
export PYTHONDONTWRITEBYTECODE=1
export PDF_TRANSLATE_RAPIDOCR_MODELS="$here/models/rapidocr"
export PDF_TRANSLATE_BABELDOC_ASSETS="$here/models/babeldoc"
exec "$here/python/bin/python3" -m pdf_translate.cli "$@"
SH
chmod +x "$OUT/bin/pdf-translate"
cp "$ROOT/.env.example" "$OUT/.env.example"  # app lấy file mẫu cấu hình ở đây khi máy không có repo

echo "== Kích thước"
du -sm "$OUT/python" "$OUT/site-packages" "$OUT/models/rapidocr" "$OUT/models/babeldoc" | awk '{printf "  %6d MB  %s\n", $1, $2}'
du -sm "$OUT" | awk '{printf "  %6d MB  tổng\n", $1}'

#!/usr/bin/env bash
# Dựng lõi Python tự chứa cho app: Python di động + thư viện đã khoá + model OCR + font/model BabelDOC, để app chạy
# trên máy không có uv, không có repo và không cần mạng (trừ lời gọi LLM).
#
# Dùng: app/scripts/build-core.sh [thư-mục-ra]    (mặc định app/src-tauri/resources/core)
# Cần mạng ở lúc build (tải thư viện và model); chạy lại thì dựng lại từ đầu, phần đã tải được giữ trong app/.build-cache.
# Chỉ Apple Silicon (không ký, không universal): thư viện nhị phân là bản của máy build.
#
# Kết quả (khoảng 670 MB, nén gzip khoảng 290 MB; tests/bundled-core-check.sh kiểm mọi đường lệnh và in kích thước):
#   bin/pdf-translate      lệnh khởi chạy (đặt PYTHONPATH, đường tới model và thư mục bytecode theo vị trí của chính nó)
#   python/                CPython di động của uv (python-build-standalone), bỏ pip, Tk, idle
#   site-packages/         thư viện của uv.lock (không dev) và pdf_translate, đã cắt gói không dùng, thêm core-shims/ (skimage rút
#                          gọn); không có bytecode (biên dịch vào ~/Library/Caches ở lần chạy đầu); thư viện nhị phân đã strip và ký ad-hoc
#   models/rapidocr/       hai file onnx của RapidOCR
#   models/babeldoc/       font họ tiếng Anh và một font ký hiệu, model bố cục, cmap, tiktoken của BabelDOC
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

# Gói không dùng: không đường nào của lõi nạp chúng (TRACE=1 zsh tests/bundled-core-check.sh ghi module của mọi tiến trình qua mọi
# lệnh; chạy lại bài đó sau mỗi lần nâng pdf2zh_next, BabelDOC hay litellm-core). Theo nhóm:
# - giao diện web gradio của pdf2zh_next và các phụ thuộc kéo theo của nó và của pandas, sklearn: gradio gradio_client gradio_pdf
#   gradio_i18n langcodes language_data marisa_trie pandas pytz narwhals sklearn rapidfuzz Levenshtein rtree typer pydub
# - nhà dịch khác của pdf2zh_next (lõi luôn gọi kiểu OpenAI-compatible qua proxy soát): deepl ollama xinference_client tencentcloud
# - Hugging Face Hub: chỉ litellm nạp khi đếm token cho một model Bedrock; BabelDOC khai phụ thuộc nhưng không import
# - joblib: pdf2zh_next chỉ dùng trên Windows; PyObjCTest: dữ liệu thử của PyObjC; bin: lệnh của các gói, lõi không gọi
# Giữ azure, fastapi, starlette, websockets, opentelemetry: litellm nạp chúng theo cấu hình người dùng (model azure/, lỗi guardrail).
PRUNE_PACKAGES=(gradio gradio_client gradio_pdf gradio_i18n langcodes language_data marisa_trie pandas pytz narwhals sklearn rapidfuzz
  Levenshtein rtree typer pydub deepl ollama xinference_client tencentcloud huggingface_hub hf_xet fsspec joblib PyObjCTest bin)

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
# --link-mode copy: bước strip và ký bên dưới sửa file tại chỗ, không được lan vào cache của uv nếu người dựng đặt UV_LINK_MODE=hardlink
uv pip install --python "$PYTHON" --target "$OUT/site-packages" --no-deps --link-mode copy -r "$REQ" -q
uv pip install --python "$PYTHON" --target "$OUT/site-packages" --no-deps --link-mode copy "$ROOT" -q

echo "== Cắt gói không dùng"
for pkg in "${PRUNE_PACKAGES[@]}"; do
  rm -rf "${OUT:?}/site-packages/${pkg:?}" "${OUT:?}/site-packages/${pkg:?}".cpython-*.so  # vài gói chỉ là một file .so
done
find "$OUT/site-packages" -type d \( -name tests -o -name test \) -prune -exec rm -rf {} +

echo "== Cắt phần thừa"
SP="$OUT/site-packages"
PY_LIB="$OUT/python/lib"
# Wheel của rapidocr mang sẵn model, trùng hệt models/rapidocr bên dưới; rapid_engine luôn trỏ Global.model_root_dir vào đó.
rm -f "$SP"/rapidocr/models/*.onnx
# Python di động: trình cài gói, giao diện Tk và các công cụ dòng lệnh đi kèm; lõi không dùng cái nào.
rm -rf "$PY_LIB"/python3.12/site-packages/pip* "$PY_LIB"/python3.12/{idlelib,ensurepip,tkinter,turtledemo} \
  "$PY_LIB"/python3.12/lib-dynload/_tkinter* "$PY_LIB"/{tcl9,tcl9.0,tk9.0,thread*,itcl*} "$PY_LIB"/libtcl9* "$PY_LIB"/pkgconfig \
  "$OUT"/python/{include,share} "$OUT"/python/bin/{pip,pip3,pip3.12,idle3,idle3.12,2to3,2to3-3.12,pydoc3,pydoc3.12}
# Công cụ dev của onnxruntime (chuyển đổi, lượng tử hoá model), giao diện web quản trị của proxy litellm, mã nguồn C chỉ cần lúc biên dịch.
rm -rf "$SP"/onnxruntime/{transformers,tools,quantization} "$SP"/litellm/proxy/_experimental/out
find "$SP" -type f \( -name '*.c' -o -name '*.h' -o -name '*.pyx' -o -name '*.pxd' \) -delete
# BabelDOC chỉ dùng skimage.metrics.structural_similarity (rust_scan_service.py); scikit-image kéo theo scipy, networkx, imageio,
# tifffile. Thay bằng bản rút gọn trong core-shims (tests/ssim-shim-check.py so với bản thật).
rm -rf "$SP"/{skimage,scipy,scipy.libs,networkx,imageio,tifffile,lazy_loader}
cp -R "$ROOT/app/scripts/core-shims/." "$SP/"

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
# Chỉ các font trong KEEP_FONTS: họ tiếng Anh và một font ký hiệu (pdf_translate/babeldoc_fonts.py giải thích vì sao); cache của các
# lần build cũ có thể còn cả bộ font CJK.
KEEP_FONTS="$(PYTHONPATH="$OUT/site-packages" "$PYTHON" -c 'from pdf_translate.babeldoc_fonts import KEEP_FONTS; print("\n".join(KEEP_FONTS))')"
for font in "$OUT"/models/babeldoc/fonts/*; do
  grep -qxF "$(basename "$font")" <<<"$KEEP_FONTS" || rm -f "$font"
done
[[ "$(ls "$OUT/models/babeldoc/fonts" | wc -l | tr -d ' ')" == "$(wc -l <<<"$KEEP_FONTS" | tr -d ' ')" ]] || die "thiếu font của KEEP_FONTS trong models/babeldoc/fonts."

# Không gói bytecode (khoảng 160 MB, nằm cạnh chính các file .py): lệnh khởi chạy để Python biên dịch vào cache của người dùng ở lần
# chạy đầu (chậm thêm khoảng 3 giây một lần). Bước tải model ở trên đã ghi __pycache__ vào cây này, nên xoá sau nó.
echo "== Bỏ bytecode"
find "$OUT" -type d -name __pycache__ -prune -exec rm -rf {} +

cat >"$OUT/bin/pdf-translate" <<'SH'
#!/bin/sh
# Lệnh khởi chạy của lõi đóng gói: mọi đường dẫn tính từ vị trí của chính file này, nên dời cả thư mục core đi đâu cũng chạy.
here=$(cd "$(dirname "$0")/.." && pwd -P)
export PYTHONPATH="$here/site-packages"
export PYTHONNOUSERSITE=1
# Bundle app chỉ đọc: bytecode vào cache của người dùng; không có HOME hay không ghi được thì chạy không ghi bytecode.
if [ -n "${HOME:-}" ] && mkdir -p "$HOME/Library/Caches/pdf-translate/pycache" 2>/dev/null; then
  export PYTHONPYCACHEPREFIX="$HOME/Library/Caches/pdf-translate/pycache"
else
  export PYTHONDONTWRITEBYTECODE=1
fi
export PDF_TRANSLATE_RAPIDOCR_MODELS="$here/models/rapidocr"
export PDF_TRANSLATE_BABELDOC_ASSETS="$here/models/babeldoc"
exec "$here/python/bin/python3" -m pdf_translate.cli "$@"
SH
chmod +x "$OUT/bin/pdf-translate"
cp "$ROOT/.env.example" "$OUT/.env.example"  # app lấy file mẫu cấu hình ở đây khi máy không có repo

# Ký hiệu cục bộ chiếm khoảng 15% thư viện nhị phân. strip làm hỏng chữ ký, và macOS giết ngay tiến trình nạp thư viện có chữ ký hỏng
# (thử: import cv2 chết), nên ký ad-hoc lại từng file rồi kiểm; một file không ký được là build lỗi.
echo "== Strip và ký lại thư viện nhị phân"
while IFS= read -r -d '' lib; do
  strip -x "$lib" 2>/dev/null || true  # vài file không có gì để strip; chữ ký bên dưới mới là bắt buộc
  codesign --force --sign - "$lib" 2>/dev/null || die "không ký được $lib."
  codesign --verify "$lib" 2>/dev/null || die "chữ ký hỏng sau khi ký: $lib."
done < <(find "$OUT" -type f \( -name '*.so' -o -name '*.dylib' -o -path "$OUT/python/bin/python3.12" \) -print0)

echo "== Kích thước"
du -sm "$OUT/python" "$OUT/site-packages" "$OUT/models/rapidocr" "$OUT/models/babeldoc" | awk '{printf "  %6d MB  %s\n", $1, $2}'
du -sm "$OUT" | awk '{printf "  %6d MB  tổng\n", $1}'

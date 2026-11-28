#!/usr/bin/env bash
# Build bản release của trình đọc rồi cài vào /Applications/PDF Translate.app trên máy này.
# Không ký, không .dmg, chỉ Apple Silicon. Gói app mang theo lõi Python tự chứa (Python di động, thư viện, model OCR, font BabelDOC) do
# `build-core.py` dựng, nên app chạy được khi không có uv, không có repo và không có mạng (trừ lời gọi LLM); repo có thể dời hay xóa sau khi cài.
# Muốn app chạy mã repo thay cho lõi trong gói, đặt đường dẫn lõi trong Cài đặt.
#
# Dùng: apps/desktop/scripts/install-local.sh            (dựng lõi, build rồi cài)
#       apps/desktop/scripts/install-local.sh --no-build (chỉ chép bundle đã build)
# Sau khi cài, bundle trong thư mục build bị xóa: Spotlight và Launchpad coi mỗi bản `.app` là một app riêng, nên để lại thì Launchpad hiện
# nhiều biểu tượng "PDF Translate". Muốn cài lại thì build lại (không dùng --no-build).
set -euo pipefail

APP_NAME="PDF Translate.app"
DEST="/Applications/$APP_NAME"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Đường dẫn bundle ghép ở đây; tôn trọng CARGO_TARGET_DIR nếu người dùng đặt.
BUILD_DIR="${CARGO_TARGET_DIR:-$APP_DIR/src-tauri/target}"
BUNDLE="$BUILD_DIR/release/bundle/macos/$APP_NAME"

export PATH="$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

die() {
  echo "Lỗi: $*" >&2
  exit 1
}

build=1
case "${1:-}" in
  "") ;;
  --no-build) build=0 ;;
  *) die "tham số lạ: $1 (chỉ nhận --no-build)" ;;
esac

[[ "$(uname -s)" == "Darwin" ]] || die "script này chỉ dành cho macOS."

if [[ $build -eq 1 ]]; then
  command -v npm >/dev/null || die "không thấy npm. Cài Node 22.13 trở lên."
  command -v cargo >/dev/null || die "không thấy cargo. Cài Rust qua rustup."
  command -v uv >/dev/null || die "không thấy uv (cần ở lúc dựng lõi, không cần ở máy chạy app). Cài từ https://docs.astral.sh/uv/."
  cd "$APP_DIR"
  [[ -d "$APP_DIR/../../node_modules" ]] || npm install  # npm workspaces: gói cài ở gốc repo
  (cd "$APP_DIR/../.." && uv run python tools/build-core/build-core.py)  # gốc repo
  echo "Đang build bản release (vài phút)..."
  npm run tauri build -- --bundles app
fi

[[ -d "$BUNDLE" ]] || die "không thấy bundle tại $BUNDLE. Chạy lại không có --no-build."

# Bản cũ đang mở thì chép đè sẽ hỏng chữ ký mã ad-hoc và app đang chạy; yêu cầu thoát trước.
if pgrep -f "$DEST/Contents/MacOS/" >/dev/null; then
  die "PDF Translate đang mở từ /Applications. Thoát app (Cmd+Q) rồi chạy lại."
fi

echo "Cài vào $DEST"
rm -rf "$DEST"
ditto "$BUNDLE" "$DEST"
rm -rf "$BUNDLE"
echo "Xong. Mở PDF Translate từ Launchpad hoặc Finder > Applications."

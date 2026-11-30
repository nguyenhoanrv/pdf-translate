#!/usr/bin/env bash
# Builds the reader's release version and installs it to /Applications/Twinlex PDF.app on this machine.
# No signing, no .dmg, Apple Silicon only. The app bundle carries a self-contained Python core (portable Python, libraries, OCR models,
# BabelDOC fonts) built by `build-core.py`, so the app runs without uv, without the repo and without network (except LLM calls); the repo
# can be moved or deleted after installing. To make the app run the repo code instead of the bundled core, set the core path in Settings.
#
# Usage: apps/desktop/scripts/install-local.sh            (build the core, build, then install)
#        apps/desktop/scripts/install-local.sh --no-build (only copy the already built bundle)
# After installing, the bundle in the build directory is deleted: Spotlight and Launchpad treat every `.app` copy as a separate app, so
# leaving it would make Launchpad show several "Twinlex PDF" icons. To reinstall, build again (do not use --no-build).
set -euo pipefail

APP_NAME="Twinlex PDF.app"
DEST="/Applications/$APP_NAME"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# The bundle path is assembled here; honors CARGO_TARGET_DIR if the user set it.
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
  [[ -d "$APP_DIR/../../node_modules" ]] || npm install  # npm workspaces: packages are installed at the repo root
  (cd "$APP_DIR/../.." && uv run python tools/build-core/build-core.py)  # repo root
  echo "Đang build bản release (vài phút)..."
  # The updater artifacts need the private signing key (only on the release machine/CI); a local install does not.
  if [[ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]]; then
    npm run tauri build -- --bundles app --config '{"bundle":{"createUpdaterArtifacts":false}}'
  else
    npm run tauri build -- --bundles app
  fi
fi

[[ -d "$BUNDLE" ]] || die "không thấy bundle tại $BUNDLE. Chạy lại không có --no-build."

# Copying over an old copy that is still open breaks the ad-hoc code signature and the running app; require quitting first.
if pgrep -f "$DEST/Contents/MacOS/" >/dev/null; then
  die "Twinlex PDF đang mở từ /Applications. Thoát app (Cmd+Q) rồi chạy lại."
fi

# The app used to be called "PDF Translate": remove the copy this script installed under that name, or Launchpad would show both.
LEGACY="/Applications/PDF Translate.app"
if [[ -d "$LEGACY" ]]; then
  pgrep -f "$LEGACY/Contents/MacOS/" >/dev/null && die "PDF Translate (bản cũ) đang mở. Thoát app (Cmd+Q) rồi chạy lại."
  rm -rf "$LEGACY"
fi

echo "Cài vào $DEST"
rm -rf "$DEST"
ditto "$BUNDLE" "$DEST"
rm -rf "$BUNDLE"
echo "Xong. Mở Twinlex PDF từ Launchpad hoặc Finder > Applications."

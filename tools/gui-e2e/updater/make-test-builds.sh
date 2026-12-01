#!/usr/bin/env bash
# Build the two signed test versions the updater checks run on, from the working tree, without touching the release key.
#
#   tools/gui-e2e/updater/make-test-builds.sh OUT_DIR [PORT]
#
# Needs what a Linux package build needs: apps/desktop/src-tauri/resources/core filled (tools/build-core), the desktop UI packages
# installed and the UI built (npm run build in apps/desktop). Produces in OUT_DIR:
#   keys/trusted.key(.pub)   the throw-away key the test builds trust (generated fresh on every run, never stored as a secret)
#   keys/other.key(.pub)     a second key the test builds do NOT trust
#   t1/ t2/                  the AppImage and its .sig of version 0.0.1-t1 and 0.0.2-t2; t1/ also has the .deb
#   t2/*.AppImage.other.sig  the t2 AppImage signed by the untrusted key
#
# The official tauri.conf.json is only overridden through --config: the test builds trust the test key, ask
# http://127.0.0.1:PORT/latest.json and allow plain HTTP; none of that reaches the file the release is built from.
set -euo pipefail

out=$(mkdir -p "${1:?usage: make-test-builds.sh OUT_DIR [PORT]}" && cd "$1" && pwd)
port=${2:-8765}
root=$(cd "$(dirname "$0")/../../.." && pwd)
desktop="$root/apps/desktop"
export APPIMAGE_EXTRACT_AND_RUN=1 # the AppImage tools need FUSE

mkdir -p "$out/keys"
for name in trusted other; do
  rm -f "$out/keys/$name.key" "$out/keys/$name.key.pub"
  (cd "$desktop" && npm run --silent tauri -- signer generate --ci -w "$out/keys/$name.key" >/dev/null)
done

# linuxdeploy scans every ELF in the bundle but does not follow the $ORIGIN rpath of the libraries wheels vendor: tell it where they are.
LD_LIBRARY_PATH=$(find "$desktop/src-tauri/resources/core/site-packages" -name '*.so*' -printf '%h\n' | sort -u | paste -sd: -)
export LD_LIBRARY_PATH

build() { # version bundles
  local version=$1 bundles=$2
  local config
  config=$(PUBKEY=$(cat "$out/keys/trusted.key.pub") VERSION=$version ENDPOINT="http://127.0.0.1:$port/latest.json" python3 -c '
import json, os
e = os.environ
print(json.dumps({
    "version": e["VERSION"],
    "bundle": {"createUpdaterArtifacts": True},
    "plugins": {"updater": {"pubkey": e["PUBKEY"], "endpoints": [e["ENDPOINT"]], "dangerousInsecureTransportProtocol": True}},
}))')
  rm -rf "$desktop/src-tauri/target/release/bundle"
  (
    cd "$desktop"
    TAURI_SIGNING_PRIVATE_KEY="$(cat "$out/keys/trusted.key")" TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" \
      npm run --silent tauri -- build --bundles "$bundles" --config "$config"
  )
  local tag=${version##*-}
  rm -rf "$out/$tag" && mkdir -p "$out/$tag"
  cp "$desktop"/src-tauri/target/release/bundle/appimage/*.AppImage* "$out/$tag/"
  if [[ $bundles == *deb* ]]; then cp "$desktop"/src-tauri/target/release/bundle/deb/*.deb "$out/$tag/"; fi
}

build 0.0.1-t1 appimage,deb
build 0.0.2-t2 appimage

# The same t2 file signed by a key the test builds do not trust (`signer sign` writes next to the file: keep the trusted signature aside).
t2=$(ls "$out"/t2/*.AppImage)
cp "$t2.sig" "$t2.trusted.sig"
(cd "$desktop" && TAURI_SIGNING_PRIVATE_KEY="$(cat "$out/keys/other.key")" TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" \
  npm run --silent tauri -- signer sign "$t2" >/dev/null)
mv "$t2.sig" "$t2.other.sig"
mv "$t2.trusted.sig" "$t2.sig"

ls -l "$out"/t1 "$out"/t2

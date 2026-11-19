#!/usr/bin/env bash
# Dịch một PDF Anh→Việt với lớp tiếng Việt: lượt 0 (rút + soát glossary) rồi pdf2zh_next.
# Dùng: vilayer/translate-pdf.sh <file.pdf> [--core <csv ngành>] [--glossary <csv đã có, bỏ qua lượt 0>] [--out <thư mục>] [tham số pdf2zh_next thêm...]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IN="$1"; shift
CORE="$ROOT/eval/glossary/ai-vi.csv"
GLOSSARY=""
OUT=""
EXTRA=()
while [ $# -gt 0 ]; do
  case "$1" in
    --core) CORE="$2"; shift 2 ;;
    --glossary) GLOSSARY="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    *) EXTRA+=("$1"); shift ;;
  esac
done
NAME="$(basename "${IN%.pdf}")"
OUT="${OUT:-$ROOT/spike/out/$NAME-vi}"
mkdir -p "$OUT"

if [ -z "$GLOSSARY" ]; then
  GLOSSARY="$OUT/$NAME.glossary.csv"
  echo "== Lượt 0: rút và soát glossary -> $GLOSSARY"
  "$ROOT/spike/with-env.sh" uv run --python 3.12 --with openai --with pypdfium2 python -I -u \
    "$ROOT/vilayer/extract-glossary.py" "$IN" --core "$CORE" --out "$GLOSSARY"
fi

echo "== Dịch với pdf2zh_next, auto-extract tắt, glossary đã soát"
"$ROOT/spike/run.sh" "$IN" --output "$OUT" --no-auto-extract-glossary --glossaries "$GLOSSARY" \
  --custom-system-prompt "$(cat "$ROOT/eval/prompts/pdf-system-vi.txt")" "${EXTRA[@]+"${EXTRA[@]}"}"

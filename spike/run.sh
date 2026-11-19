#!/usr/bin/env bash
# Dịch một PDF Anh→Việt bằng pdf2zh_next qua endpoint OpenAI-compatible (OpenRouter).
# Dùng: spike/run.sh <file.pdf> [tham số pdf2zh_next thêm...]
# Key và model đọc từ spike/.env (tạo từ spike/.env.example). Chỉ cần điền key một lần.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ ! -f "$ROOT/spike/.env" ]; then
  echo "Thiếu spike/.env. Chạy: cp spike/.env.example spike/.env rồi điền key." >&2
  exit 1
fi
set -a; source "$ROOT/spike/.env"; set +a

# Lấy key thật từ bất kỳ biến nào, bỏ qua chỗ giữ chỗ của file mẫu.
pick_key() { local v="${1:-}"; if [ -n "$v" ] && [[ "$v" != *DIEN-KEY* ]]; then printf '%s' "$v"; fi; }
KEY="$(pick_key "${OPENROUTER_API_KEY:-}")"
[ -z "$KEY" ] && KEY="$(pick_key "${PDF2ZH_OPENAI_COMPATIBLE_API_KEY:-}")"
[ -z "$KEY" ] && KEY="$(pick_key "${PDF2ZH_TERM_OPENAI_COMPATIBLE_API_KEY:-}")"
if [ -z "$KEY" ]; then
  echo "Không tìm thấy key thật trong spike/.env (mọi dòng key vẫn là chỗ giữ chỗ)." >&2
  exit 1
fi
export PDF2ZH_OPENAI_COMPATIBLE_API_KEY="$KEY"
export PDF2ZH_TERM_OPENAI_COMPATIBLE_API_KEY="$KEY"
export PDF2ZH_OPENAI_COMPATIBLE_BASE_URL="${PDF2ZH_OPENAI_COMPATIBLE_BASE_URL:-https://openrouter.ai/api/v1}"
export PDF2ZH_TERM_OPENAI_COMPATIBLE_BASE_URL="${PDF2ZH_TERM_OPENAI_COMPATIBLE_BASE_URL:-$PDF2ZH_OPENAI_COMPATIBLE_BASE_URL}"
export PDF2ZH_OPENAI_COMPATIBLE_MODEL="${PDF2ZH_OPENAI_COMPATIBLE_MODEL:-deepseek/deepseek-chat}"
export PDF2ZH_TERM_OPENAI_COMPATIBLE_MODEL="${PDF2ZH_TERM_OPENAI_COMPATIBLE_MODEL:-$PDF2ZH_OPENAI_COMPATIBLE_MODEL}"

IN="$1"; shift
NAME="$(basename "${IN%.pdf}")"
OUT="$ROOT/spike/out/$NAME"
mkdir -p "$OUT"
START=$(date +%s)
pdf2zh_next --openaicompatible --term-openaicompatible \
  --lang-in en --lang-out vi \
  --output "$OUT" \
  --qps "${PDF2ZH_QPS:-4}" \
  --save-auto-extracted-glossary \
  "$@" "$IN" 2>&1 | tee "$OUT/run.log"
echo "elapsed: $(( $(date +%s) - START ))s" | tee -a "$OUT/run.log"
ls -la "$OUT"

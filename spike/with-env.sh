#!/usr/bin/env bash
# Chạy một lệnh bất kỳ với biến môi trường từ spike/.env đã nạp.
# Dùng: spike/with-env.sh <lệnh> [tham số...]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ ! -f "$ROOT/spike/.env" ]; then
  echo "Thiếu spike/.env. Chạy: cp spike/.env.example spike/.env rồi điền key." >&2
  exit 1
fi
set -a; source "$ROOT/spike/.env"; set +a
# Chấp nhận key ở bất kỳ biến nào, bỏ qua chỗ giữ chỗ của file mẫu.
pick_key() { local v="${1:-}"; if [ -n "$v" ] && [[ "$v" != *DIEN-KEY* ]]; then printf '%s' "$v"; fi; }
KEY="$(pick_key "${OPENROUTER_API_KEY:-}")"
[ -z "$KEY" ] && KEY="$(pick_key "${PDF2ZH_OPENAI_COMPATIBLE_API_KEY:-}")"
[ -z "$KEY" ] && KEY="$(pick_key "${PDF2ZH_TERM_OPENAI_COMPATIBLE_API_KEY:-}")"
[ -z "$KEY" ] && { echo "Không tìm thấy key thật trong spike/.env" >&2; exit 1; }
export OPENROUTER_API_KEY="$KEY"
export LLM_BASE_URL="${PDF2ZH_OPENAI_COMPATIBLE_BASE_URL:-https://openrouter.ai/api/v1}"
export LLM_MODEL="${PDF2ZH_OPENAI_COMPATIBLE_MODEL:-deepseek/deepseek-chat}"
exec "$@"

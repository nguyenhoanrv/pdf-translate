#!/usr/bin/env bash
# Kiểm tra spike/.env nạp được không. Chỉ in độ dài và tiền tố của từng biến, không bao giờ in giá trị.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
set -a; source "$ROOT/spike/.env"; set +a
for v in PDF2ZH_OPENAI_COMPATIBLE_BASE_URL PDF2ZH_OPENAI_COMPATIBLE_MODEL PDF2ZH_OPENAI_COMPATIBLE_API_KEY \
         PDF2ZH_TERM_OPENAI_COMPATIBLE_BASE_URL PDF2ZH_TERM_OPENAI_COMPATIBLE_MODEL PDF2ZH_TERM_OPENAI_COMPATIBLE_API_KEY PDF2ZH_QPS; do
  val="${!v:-}"
  case "$v" in
    *API_KEY) printf "%-42s len=%-4s prefix=%s\n" "$v" "${#val}" "${val:0:6}" ;;
    *)        printf "%-42s %s\n" "$v" "$val" ;;
  esac
done

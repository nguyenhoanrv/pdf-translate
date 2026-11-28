"""Đọc và ghi các file trung gian qua kiểu sinh từ schema (`pdf_translate.contracts`, sinh từ `packages/contracts/schema/`).

Mã sinh chỉ mô tả hình dạng; cách xử lý dữ liệu hỏng vẫn là của từng bên đọc. Module này là chỗ duy nhất nối hai phần đó:

  dump(model, indent)          chuỗi JSON của một model đã kiểm, cho các file lõi ghi qua model (xem dưới)
  valid(tp, value)             `value` có đúng kiểu `tp` (model, RootModel hay kiểu bất kỳ) không, không ném lỗi
  field_valid(model, name, v)  `v` có đúng kiểu và ràng buộc của trường `name` trong `model` không

Bên đọc kiểm từng mục (hay từng trường nó dùng) chứ không kiểm cả file bằng một model: mục hỏng bị bỏ với lý do như trước,
và trường lõi không dùng không làm mục bị bỏ (ví dụ `src_text` của `overrides.json`). Trường vắng được kiểm như `None`, nên
trường "có thể vắng" (kiểu `X | None`) qua, còn trường bắt buộc thì trượt.

`dump` chỉ giữ đúng byte khi model giữ được dữ liệu: thứ tự khóa là thứ tự khai báo trong schema (khóa lạ ra cuối), khóa vắng
vẫn vắng (`exclude_unset`), null vẫn là null, nhưng số nguyên ở trường số thực thành `x.0`, và dữ liệu sai hình dạng làm
`model_validate` ném lỗi. Vì vậy chỉ `translations.json` và `glossary-user.applied.json` ghi qua đây. Các file còn lại dựng dict
tay như trước, và test kiểm hình dạng của chúng bằng chính các model này:
  - `runs.jsonl`, luồng `--progress-json`: `cost_usd` là số nguyên `0` khi chưa có lời gọi LLM nào;
  - sự kiện stdout của `assist`: `cost_usd` là số nhà cung cấp báo (`usage.cost`), có thể là số nguyên;
  - `review.jsonl`: lệnh `proxy` ghi `run_id` null;
  - `paragraphs.json`: dịch thêm chuyển nguyên các đoạn của bản đồ cũ, kiểm khi ghi thì bản đồ cũ có đoạn lạ làm hỏng lần dịch thêm;
  - `result.json` (phase sau): thứ tự khóa theo từng đường chạy.
"""

from __future__ import annotations

import functools
import json
from typing import Any

from pydantic import BaseModel, TypeAdapter, ValidationError


def dump(model: BaseModel, indent: int | None = None) -> str:
    """JSON của `model` như `json.dumps(..., ensure_ascii=False, indent=indent)` của dict gốc: khóa theo thứ tự khai báo,
    khóa không được gán thì vắng."""
    return json.dumps(
        model.model_dump(mode="json", exclude_unset=True),
        ensure_ascii=False,
        indent=indent,
    )


@functools.cache
def _adapter(tp: Any) -> TypeAdapter:
    return TypeAdapter(tp)


@functools.cache
def _field_adapter(model: type[BaseModel], name: str) -> TypeAdapter:
    return TypeAdapter(
        model.model_fields[name].rebuild_annotation()
    )  # giữ ràng buộc của trường (Strict, ge, max_length...)


def valid(tp: Any, value: object) -> bool:
    try:
        _adapter(tp).validate_python(value)
    except ValidationError:
        return False
    return True


def field_valid(model: type[BaseModel], name: str, value: object) -> bool:
    try:
        _field_adapter(model, name).validate_python(value)
    except ValidationError:
        return False
    return True

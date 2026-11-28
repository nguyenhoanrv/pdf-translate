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
  - `paragraphs.json`: dịch thêm chuyển nguyên các đoạn của bản đồ cũ, kiểm khi ghi thì bản đồ cũ có đoạn lạ làm hỏng lần dịch thêm.

`result.json` và `done.result` của luồng `--progress-json` đi qua `RunResult` (model `contracts.result.TranslateResult`) và
`result_data`/`dump_result` dưới đây, không qua `dump`: thứ tự khóa của file theo từng đường chạy, không theo schema.
"""

from __future__ import annotations

import functools
import json
from collections.abc import Mapping
from typing import Any

from pydantic import BaseModel, PrivateAttr, TypeAdapter, ValidationError

from .contracts.result import TranslateResult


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
    return TypeAdapter(model.model_fields[name].rebuild_annotation())  # giữ ràng buộc của trường (Strict, ge, max_length...)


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


class RunResult(TranslateResult):
    """`result.json` của một lần chạy, khi lõi đang dựng nó: các bước ghi từng trường theo tên của schema.

    Model không kiểm và không đổi giá trị nào (dựng bằng `model_construct`, gán thuộc tính không qua validate), để file và sự kiện
    `done` giữ đúng byte như khi `result` còn là dict:
      - thứ tự khóa là thứ tự gán lần đầu (`_order`), như dict: gán lại giữ chỗ cũ, `discard` rồi gán lại thì ra cuối;
      - khóa chưa gán thì vắng, gán `None` thì là null;
      - số giữ kiểu của bên ghi: `cost_usd` là số nguyên `0` khi không có lời gọi LLM nào, model sẽ đổi thành `0.0`;
      - giá trị lồng nhau (bộ đếm của proxy, báo cáo mục lục và chữ trong hình, usage, segments, first_run...) là dict và list do bên
        ghi dựng, giữ nguyên đối tượng: `timing` là chính `RunContext.timing`, các bước còn ghi thêm vào sau khi gán; `first_run`,
        `segments` có thể chép từ result.json cũ với thứ tự khóa của file đó. Vì vậy kiểu của các trường này khai lại dưới đây là
        dict/list (model sinh ra khai là model lồng nhau, sẽ xếp lại khóa và ép kiểu số).
    Hình dạng vẫn là của schema: test kiểm đầu ra bằng `TranslateResult`. Kết quả đọc lại từ đĩa (`old`) vẫn là dict.
    """

    # Kiểu thật của giá trị đang giữ (xem docstring), hẹp hơn model lồng nhau của lớp cha theo cách pyright không nhận nên mỗi dòng
    # có ignore riêng
    timing: dict[str, float] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    image_pages: list[int] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    glossary_usage: dict[str, Any] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    override_rejected: list[dict[str, Any]] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    proxy_stats: dict[str, int] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    toc: dict[str, Any] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    figures: dict[str, Any] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    layout_warnings: list[dict[str, Any]] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    image_untranslated: list[dict[str, Any]] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    image_unchanged: list[dict[str, Any]] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    usage: dict[str, dict[str, Any]] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    segments: list[dict[str, Any]] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    first_run: dict[str, Any] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]

    _order: list[str] = PrivateAttr(default_factory=list)

    @classmethod
    def from_data(cls, data: Mapping[str, Any]) -> RunResult:
        """RunResult mang đúng các khóa, thứ tự và giá trị của `data` (dict mới dựng, hoặc result.json đọc từ đĩa); khóa ngoài schema
        thành trường thêm (`extra='allow'`)."""
        result = cls.model_construct(**data)
        result._order = list(data)
        return result

    def __setattr__(self, name: str, value: Any) -> None:
        super().__setattr__(name, value)
        if not name.startswith("_") and name not in self._order:
            self._order.append(name)

    def __contains__(self, name: object) -> bool:
        """Khóa `name` có trong file không (đã gán, kể cả gán `None`)."""
        return name in self._order

    def discard(self, name: str) -> None:
        """Bỏ khóa `name` khỏi file (như `dict.pop(name, None)`): đọc lại thì là giá trị mặc định (None với trường bắt buộc), nhưng
        file không có khóa đó."""
        if name not in self._order:
            return
        self._order.remove(name)
        field = type(self).model_fields.get(name)
        if field is None:
            (self.__pydantic_extra__ or {}).pop(name, None)
            return
        self.__pydantic_fields_set__.discard(name)
        vars(self)[name] = None if field.is_required() else field.get_default(call_default_factory=True)

    def value(self, name: str) -> Any:
        """Giá trị của khóa `name` đang có trong file (khóa thêm ngoài schema cũng được)."""
        if name in type(self).model_fields:
            return self.__dict__[name]
        return (self.__pydantic_extra__ or {})[name]


def result_data(result: RunResult) -> dict[str, Any]:
    """Nội dung của result.json dưới dạng dict, đúng thứ tự khóa và đúng các đối tượng bên ghi đã gán (không chép)."""
    return {name: result.value(name) for name in result._order}


def dump_result(result: RunResult, indent: int | None = None) -> str:
    """Chuỗi JSON của `result`: chỗ duy nhất biến RunResult thành chữ (result.json, last-run.json, `done.result`)."""
    return json.dumps(result_data(result), ensure_ascii=False, indent=indent)

"""Ghi tên mọi module tiến trình này nạp, để biết gói nào của lõi đóng gói không đường nào dùng.

Chỉ dùng trong tools/build-core/checks/bundled-core-check.py (chế độ --trace): thư mục này đứng trước site-packages của lõi trên PYTHONPATH, nên
mọi tiến trình Python của lõi (kể cả tiến trình con multiprocessing và `python -m ocrmypdf`) đều nạp file này. Mỗi tiến trình ghi
`mods-<pid>.txt` trong thư mục IMPORT_TRACE_OUT, mỗi dòng một tên module.

Ghi ngay lúc import (audit hook "import", file ghi theo dòng) chứ không đợi lúc thoát: tiến trình con của BabelDOC có khi bị
terminate hay thoát bằng os._exit, khi đó atexit không chạy và các gói nó dùng sẽ bị coi nhầm là không ai nạp. Một lần import thất
bại (gói tuỳ chọn không có) cũng được ghi, nên bản ghi nghiêng về phía giữ gói, không phía cắt nhầm.
"""
import os
import sys

_state = {"pid": None, "file": None, "seen": set()}


def _out():
    if _state["pid"] != os.getpid():  # tiến trình con fork: mở file riêng
        directory = os.environ.get("IMPORT_TRACE_OUT")
        _state.update(pid=os.getpid(), seen=set(),
                      file=open(os.path.join(directory, f"mods-{os.getpid()}.txt"), "a", buffering=1, encoding="utf-8") if directory else None)
        if _state["file"] is not None:
            for name in list(sys.modules):
                _record(name)
    return _state["file"]


def _record(name: str) -> None:
    if name not in _state["seen"]:
        _state["seen"].add(name)
        _state["file"].write(name + "\n")


def _hook(event, args):
    if event == "import" and _out() is not None:
        _record(args[0])


if os.environ.get("IMPORT_TRACE_OUT"):
    _out()
    sys.addaudithook(_hook)

"""Records the name of every module this process loads, to find out which packages of the bundled core no route uses.

Only used by tools/build-core/checks/bundled-core-check.py (--trace mode): this directory comes before the core's site-packages on
PYTHONPATH, so every Python process of the core (including multiprocessing children and `python -m ocrmypdf`) loads this file.
Each process writes `mods-<pid>.txt` in the IMPORT_TRACE_OUT directory, one module name per line.

It records at import time (the "import" audit hook, a line-buffered file) rather than waiting for exit: BabelDOC's child processes
are sometimes terminated or exit through os._exit, in which case atexit does not run and the packages they used would be mistaken
for unused. A failed import (an optional package that is missing) is recorded too, so the log errs on the side of keeping a
package, not of pruning one by mistake.
"""
import os
import sys

_state = {"pid": None, "file": None, "seen": set()}


def _out():
    if _state["pid"] != os.getpid():  # forked child process: open a file of its own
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

"""Run the real launcher of the bundled core with tools/build-core/checks/bundled-trace placed before site-packages; only the core test
calls it (--trace mode).

  <core python> -B -s tools/build-core/checks/bundled-trace-launch.py <core>/launch.py <command> ...

Every environment variable is still set by the core's `launch.py`; this file only adds the module log directory to the front of
PYTHONPATH, so every Python process of the core (child processes included) loads tools/build-core/checks/bundled-trace/sitecustomize.py.
"""
import importlib.util
import os
import sys

launch_py = sys.argv.pop(1)
spec = importlib.util.spec_from_file_location("core_launch", launch_py)
launch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(launch)
launch.main(extra_paths=(os.path.join(os.path.dirname(os.path.abspath(__file__)), "bundled-trace"),))

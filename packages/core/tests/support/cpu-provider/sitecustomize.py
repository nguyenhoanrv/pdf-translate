"""Test-only: hide CoreML from onnxruntime so the layout model runs on the CPU provider, as on Linux CI.

The pytest plugin puts this directory on PYTHONPATH of the CLI processes the tests spawn (macOS only, see `_clean_env`
in support/pytest_plugin.py). CoreML compiles the layout model on every BabelDOC pass (about 4.6 s each, mostly waiting
on an OS service that queues when several runs overlap); the CPU provider gives the same paragraphs and the darwin
golden baseline still runs CoreML. The hook is lazy on purpose: onnxruntime starts threads when imported, and
interpreters that must stay single-threaded (test_cancel_deferred's SIGTERM scenario) never import it.
"""

import importlib.abc
import importlib.util
import sys


class _HideCoreML(importlib.abc.MetaPathFinder):
    def find_spec(self, name, path, target=None):
        if name != "onnxruntime":
            return None
        sys.meta_path.remove(self)  # one shot: the real finders resolve the module below
        spec = importlib.util.find_spec(name)
        if spec is None or spec.loader is None:
            return spec
        exec_module = spec.loader.exec_module

        def exec_and_patch(module):
            exec_module(module)
            available = module.get_available_providers
            module.get_available_providers = lambda: [p for p in available() if p != "CoreMLExecutionProvider"]

        spec.loader.exec_module = exec_and_patch
        return spec


sys.meta_path.insert(0, _HideCoreML())

"""The bundled-core checks use the core suite's fixtures (check, sample); see packages/core/tests/support/pytest_plugin.py.

The `support` package is importable through `pythonpath` in the root pyproject.toml.
"""
pytest_plugins = ["support.pytest_plugin"]

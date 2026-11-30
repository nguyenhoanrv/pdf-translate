"""The AppImage bytecode-cache path of core-launch.py: the same build reached through different mount directories gets the same stable path.

  uv run pytest -q tools/build-core/checks/test_core_launch.py
"""
import importlib.util
import os
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("core_launch", HERE.parent / "core-launch.py")
launch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(launch)


def fake_mount(base: Path, name: str, mtime_ns: int) -> str:
    core = base / name
    core.mkdir()
    (core / "launch.py").write_text("x")
    os.utime(core / "launch.py", ns=(mtime_ns, mtime_ns))
    return str(core)


def test_same_build_on_different_mounts_gets_one_stable_path(tmp_path):
    cache = tmp_path / "twinlex" / "pycache"
    cache.mkdir(parents=True)
    a = launch.stable_core_path(fake_mount(tmp_path, ".mount_aaa", 5), str(cache))
    b = launch.stable_core_path(fake_mount(tmp_path, ".mount_bbb", 5), str(cache))
    assert a == b and os.path.islink(a)
    assert os.path.realpath(a) == str(tmp_path / ".mount_bbb")  # re-pointed at the newest mount


def test_other_builds_are_removed_with_their_bytecode(tmp_path):
    cache = tmp_path / "twinlex" / "pycache"
    cache.mkdir(parents=True)
    old = launch.stable_core_path(fake_mount(tmp_path, ".mount_old", 1), str(cache))
    stale = cache / os.path.abspath(old).lstrip(os.sep) / "site-packages"
    stale.mkdir(parents=True)
    (stale / "m.pyc").write_text("x")
    new = launch.stable_core_path(fake_mount(tmp_path, ".mount_new", 2), str(cache))
    assert new != old and not os.path.lexists(old) and not (cache / os.path.abspath(old).lstrip(os.sep)).exists()


def test_unwritable_cache_falls_back_to_the_real_path(tmp_path):
    here = fake_mount(tmp_path, ".mount_x", 3)
    assert launch.stable_core_path(here, str(tmp_path / "no" / "such" / "pycache")) == here

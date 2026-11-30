"""Unit tests of the parsers in glibc-baseline.py and shared-libs-check.py with captured `objdump -T` / `ldd` output; no ELF files needed.

  uv run pytest -q tools/build-core/checks/test_linux_checks.py
"""
import importlib.util
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load(name: str):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), HERE / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


glibc = load("glibc-baseline")
libs = load("shared-libs-check")

OBJDUMP = """
libfoo.so:     file format elf64-x86-64

DYNAMIC SYMBOL TABLE:
0000000000000000      DF *UND*  0000000000000000 (GLIBC_2.2.5) memcpy
0000000000000000      DF *UND*  0000000000000000 (GLIBC_2.34)  __libc_start_main
0000000000000000      DF *UND*  0000000000000000 (GLIBC_2.38)  __isoc23_strtol
0000000000001130 g    DF .text  0000000000000010 (GLIBC_2.40) my_own_export
"""


def test_highest_glibc_among_undefined_symbols_only():
    assert glibc.needed_glibc(OBJDUMP) == (2, 38)  # the 2.40 symbol is defined by the file itself, not required
    assert glibc.needed_glibc("") == ()


def test_three_part_version_and_ordering():
    line = "0 DF *UND* 0 (GLIBC_2.3.4) a\n0 DF *UND* 0 (GLIBC_2.17) b\n"
    assert glibc.needed_glibc(line) == (2, 17)
    assert glibc.parse_version("2.35") == (2, 35) and (2, 38) > glibc.parse_version("2.35")


LDD = """
\tlinux-vdso.so.1 (0x00007ffd)
\tlibGL.so.1 => not found
\tlibm.so.6 => /lib/x86_64-linux-gnu/libm.so.6 (0x00007f)
\tlibglib-2.0.so.0 => not found
"""


def test_not_found_libraries_are_listed():
    assert libs.missing_libraries(LDD) == ["libGL.so.1", "libglib-2.0.so.0"]
    assert libs.missing_libraries("\tlibm.so.6 => /lib/libm.so.6 (0x1)\n") == []


def test_elf_detection(tmp_path):
    elf, text = tmp_path / "a.so", tmp_path / "b.txt"
    elf.write_bytes(b"\x7fELF" + b"\0" * 8)
    text.write_text("hello")
    assert glibc.is_elf(elf) and libs.is_elf(elf)
    assert not glibc.is_elf(text) and not libs.is_elf(text) and not libs.is_elf(tmp_path / "missing")

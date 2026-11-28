"""Run the Python test suite as the shards declared in packages/core/tests/shards.toml.

  uv run python tools/run-test-shards.py                    # dev layout: every shard at once, then the summary
  uv run python tools/run-test-shards.py ci                 # the CI layout, all at once
  uv run python tools/run-test-shards.py ci --shard edits -- -v --durations=20   # one shard, output streamed (a CI job)
  python3 tools/run-test-shards.py ci --list                # shard names as JSON (the CI job matrix)

Arguments after `--` go to every pytest shard. Before running `rest` (alone or with the others) the script collects
the full suite and every pytest shard, and stops unless each test is in exactly one shard. Running all shards prints
each shard's result as it finishes, then the per-file check totals summed over the shards; logs stay in a temporary
directory. Exit status is non-zero if any shard fails. Stdlib only, so `--list` runs without the project environment.
"""
from __future__ import annotations

import argparse
import collections
import json
import re
import subprocess
import sys
import tempfile
import time
import tomllib
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SHARDS_FILE = REPO / "packages" / "core" / "tests" / "shards.toml"
PYTEST = ["-m", "pytest"]
CHECK_LINE = re.compile(r"^(\S+\.py)\s+(\d+) ok /\s+(\d+)$")  # a row of the plugin's "lượt kiểm (check)" section
RESULT_LINE = re.compile(r"\d+ (passed|failed|errors?|skipped|deselected)\b")


def load(layout: str) -> tuple[list[str], dict[str, list[str]]]:
    """(pytest args of the layout, shard name -> arguments for the core's Python); `rest` deselects every listed test."""
    config = tomllib.loads(SHARDS_FILE.read_text(encoding="utf-8")).get(layout)
    if config is None:
        sys.exit(f"{SHARDS_FILE.name} has no layout [{layout}]")
    base = [*PYTEST, *config.get("pytest-args", [])]
    shards: dict[str, list[str]] = {}
    for shard in config.get("shards", []):
        if "command" in shard:
            shards[shard["name"]] = [arg.replace("{platform}", sys.platform) for arg in shard["command"]]
        else:
            shards[shard["name"]] = [*base, *shard["tests"]]
    listed = [test for shard in config.get("shards", []) for test in shard.get("tests", [])]
    shards["rest"] = [*base, *(f"--deselect={test}" for test in listed)]
    return base, shards


def is_pytest(argv: list[str]) -> bool:
    return argv[:2] == PYTEST


def verify(base: list[str], shards: dict[str, list[str]]) -> None:
    """Every test of the full collection is in exactly one shard; also catches a listed node id that no longer exists."""
    jobs = {name: argv for name, argv in shards.items() if is_pytest(argv)} | {"(full suite)": base}
    procs = {name: subprocess.Popen([sys.executable, *argv, "--collect-only", "-q", "-p", "no:cacheprovider"], cwd=REPO, text=True,
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT) for name, argv in jobs.items()}
    ids = {}
    for name, proc in procs.items():
        out = proc.communicate()[0]
        if proc.returncode != 0:
            sys.exit(f"collecting {name} failed:\n{out[-3000:]}")
        ids[name] = [line for line in out.splitlines() if "::" in line]
    full = set(ids.pop("(full suite)"))
    runs = collections.Counter(test for tests in ids.values() for test in tests)
    missing, twice, unknown = sorted(full - set(runs)), sorted(t for t, n in runs.items() if n > 1), sorted(set(runs) - full)
    if missing or twice or unknown:
        sys.exit(f"shards do not cover the suite exactly once: missing {missing}, more than once {twice}, not in the suite {unknown}")
    print(f"shards cover the suite: {sum(runs.values())} tests in {len(ids)} pytest shards, {len(full)} collected", flush=True)


def run_all(shards: dict[str, list[str]]) -> int:
    logs = Path(tempfile.mkdtemp(prefix="pdf-translate-shards-"))
    start = time.monotonic()
    procs: dict[str, subprocess.Popen] = {}
    failed: list[str] = []
    try:
        for name, argv in shards.items():
            with open(logs / f"{name}.log", "w", encoding="utf-8") as log:
                procs[name] = subprocess.Popen([sys.executable, *argv], cwd=REPO, stdout=log, stderr=subprocess.STDOUT)
        pending = dict(procs)
        while pending:
            time.sleep(1)
            for name, proc in [(n, p) for n, p in pending.items() if p.poll() is not None]:
                del pending[name]
                lines = (logs / f"{name}.log").read_text(encoding="utf-8", errors="replace").splitlines()
                result = next((line.strip(" =") for line in reversed(lines) if RESULT_LINE.search(line)), (lines or [""])[-1])
                print(f"{'ok  ' if proc.returncode == 0 else 'FAIL'} {name:<24} {time.monotonic() - start:5.0f} s  {result}", flush=True)
                if proc.returncode != 0:
                    failed.append(name)
    finally:
        for proc in procs.values():  # interrupted: leave no shard running
            if proc.poll() is None:
                proc.terminate()
                proc.wait()
    totals: dict[str, list[int]] = {}
    for name in shards:
        for m in filter(None, map(CHECK_LINE.match, (logs / f"{name}.log").read_text(encoding="utf-8", errors="replace").splitlines())):
            row = totals.setdefault(m[1], [0, 0])
            row[0], row[1] = row[0] + int(m[2]), row[1] + int(m[3])
    width = max([len(name) for name in totals] + [4])
    print("\nchecks per file, all shards:")
    for name, (ok, run) in sorted(totals.items()):
        print(f"  {name:<{width}}  {ok:>5} ok / {run:>5}")
    print(f"  {'tổng':<{width}}  {sum(r[0] for r in totals.values()):>5} ok / {sum(r[1] for r in totals.values()):>5}")
    print(f"\n{len(shards) - len(failed)}/{len(shards)} shards ok in {time.monotonic() - start:.0f} s; logs in {logs}")
    for name in failed:
        tail = (logs / f"{name}.log").read_text(encoding="utf-8", errors="replace").splitlines()[-40:]
        print(f"\n--- {name}: last lines of {logs / f'{name}.log'} ---", *tail, sep="\n")
    return 1 if failed else 0


def main() -> int:
    argv = sys.argv[1:]
    cut = argv.index("--") if "--" in argv else len(argv)
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("layout", nargs="?", default="dev", help="layout in shards.toml (default: dev)")
    parser.add_argument("--shard", help="run only this shard, its output streamed")
    parser.add_argument("--list", action="store_true", help="print the shard names as a JSON list and exit")
    args, extra = parser.parse_args(argv[:cut]), argv[cut + 1:]
    base, shards = load(args.layout)
    if args.list:
        print(json.dumps(list(shards)))
        return 0
    if args.shard and args.shard not in shards:
        sys.exit(f"no shard {args.shard!r} in layout {args.layout}: {', '.join(shards)}")
    if args.shard in (None, "rest"):
        verify(base, shards)
    if args.shard:
        command = shards[args.shard] + (extra if is_pytest(shards[args.shard]) else [])
        return subprocess.run([sys.executable, *command], cwd=REPO).returncode
    # Concurrent pytest sessions must not race on .pytest_cache.
    return run_all({name: [*argv, "-p", "no:cacheprovider", *extra] if is_pytest(argv) else argv for name, argv in shards.items()})


if __name__ == "__main__":
    sys.exit(main())

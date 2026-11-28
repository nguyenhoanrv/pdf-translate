"""Chạy lệnh khởi chạy thật của lõi đóng gói với tools/build-core/checks/bundled-trace đứng trước site-packages; chỉ bài kiểm lõi gọi (chế độ --trace).

  <python của lõi> -B -s tools/build-core/checks/bundled-trace-launch.py <core>/launch.py <lệnh> ...

Mọi biến môi trường vẫn do `launch.py` của lõi đặt; file này chỉ thêm thư mục ghi module vào đầu PYTHONPATH, nên mọi tiến trình
Python của lõi (kể cả tiến trình con) nạp tools/build-core/checks/bundled-trace/sitecustomize.py.
"""
import importlib.util
import os
import sys

launch_py = sys.argv.pop(1)
spec = importlib.util.spec_from_file_location("core_launch", launch_py)
launch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(launch)
launch.main(extra_paths=(os.path.join(os.path.dirname(os.path.abspath(__file__)), "bundled-trace"),))

"""Bản rút gọn của scikit-image chỉ cho lõi đóng gói: BabelDOC chỉ dùng `skimage.metrics.structural_similarity`.

scikit-image kéo theo scipy, networkx, imageio, tifffile (khoảng 105 MB trong lõi) chỉ cho một hàm đó; tools/build-core/build-core.py
cắt các gói thật và chép thư mục này vào site-packages. Khi chạy từ repo, BabelDOC vẫn dùng scikit-image thật.
"""

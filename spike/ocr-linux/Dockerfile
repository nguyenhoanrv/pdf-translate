# Môi trường Linux để đo các OCR thay Apple Vision. Mỗi OCR một venv riêng để thư viện không đè nhau.
#   docker build -t pdft-ocr-bench spike/ocr-linux
FROM python:3.12-slim-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends \
        tesseract-ocr tesseract-ocr-eng libgl1 libglib2.0-0 libgomp1 time \
    && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir uv==0.9.*

ENV UV_LINK_MODE=copy
ARG COMMON="numpy<2.3 opencv-python-headless==4.11.0.86 pillow"

RUN uv venv /opt/v/tess && uv pip install --python /opt/v/tess $COMMON
RUN uv venv /opt/v/rapid && uv pip install --python /opt/v/rapid $COMMON rapidocr==3.10.0 onnxruntime==1.32.0 regex
RUN uv venv /opt/v/paddle && uv pip install --python /opt/v/paddle $COMMON paddlepaddle==3.2.2 "paddleocr==3.7.0"
RUN uv venv /opt/v/onnxtr && uv pip install --python /opt/v/onnxtr $COMMON "onnxtr[cpu]==0.10.0"
RUN uv venv /opt/v/easy && uv pip install --python /opt/v/easy $COMMON torch torchvision easyocr==1.7.2

WORKDIR /work

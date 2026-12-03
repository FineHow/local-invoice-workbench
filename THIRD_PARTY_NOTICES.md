# Third-party components

- UI adapted from the supplied `ui_smart-invoice-ocr`; preserve its original source license headers.
- Umi-OCR 2.1.5: https://github.com/hiroi-sora/Umi-OCR — MIT, Copyright (c) 2023 hiroi-sora. The complete MIT license is copied to `runtime/Umi-OCR-LICENSE.txt` in the portable build. The full upstream engine directory and its existing notices are preserved.
- PaddleOCR-json and pretrained models are distributed inside the original UmiOCR runtime. Upstream: https://github.com/hiroi-sora/PaddleOCR-json and https://github.com/PaddlePaddle/PaddleOCR.
- PyMuPDF 1.26.7: https://pymupdf.readthedocs.io/ — GNU Affero GPL v3 / Artifex commercial dual license. Installed package license notices are included by the packager. Source distribution: https://github.com/pymupdf/PyMuPDF/tree/1.26.7.
- Python, FastAPI, Uvicorn, httpx, Pillow, openpyxl, rarfile, pywebview, pythonnet, React, Vite, Tailwind CSS and lucide-react retain their respective upstream licenses. The dependency versions used for this build are recorded in `requirements-lock.txt` and `frontend/package-lock.json`.
- RARLAB UnRAR 7.23 is bundled for Windows x64 and macOS ARM64, with its freeware/redistribution notice. Official distributions: https://www.rarlab.com/rar_add.htm and https://www.rarlab.com/download.htm.
- The Apple Silicon edition additionally bundles CPython from https://github.com/astral-sh/python-build-standalone, RapidOCR/PP-OCR ONNX models (https://github.com/RapidAI/RapidOCR), ONNX Runtime, OpenCV, numpy, keyring and PyObjC. Their wheel metadata and included license files are retained. Runtime sources and SHA-256 values are included in the Mac package.
- Microsoft Edge WebView2 and macOS Cocoa/WebKit are operating-system components.

This build is a local development deliverable. Include corresponding source, dependency licenses and the applicable distribution terms when redistributing.

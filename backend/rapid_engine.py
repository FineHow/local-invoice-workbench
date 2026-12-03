"""Offline macOS OCR using packaged PP-OCR ONNX models, without downloads."""
import threading
import os
from pathlib import Path

LOCK = threading.Lock()
ENGINE = None


def recognize_rapid(png, width, height):
    global ENGINE
    from .providers import normalize_umi
    with LOCK:
        if ENGINE is None:
            import rapidocr_onnxruntime
            from rapidocr_onnxruntime import RapidOCR
            model_dir = Path(rapidocr_onnxruntime.__file__).parent / 'models'
            models = {'det_model_path': model_dir / 'ch_PP-OCRv4_det_infer.onnx',
                      'cls_model_path': model_dir / 'ch_ppocr_mobile_v2.0_cls_infer.onnx',
                      'rec_model_path': model_dir / 'ch_PP-OCRv4_rec_infer.onnx'}
            for model in models.values():
                if not model.is_file():
                    raise ValueError('本地 OCR 模型不完整，请重新解压软件包（不会在线下载模型）')
            ENGINE = RapidOCR(**{k: str(v) for k, v in models.items()},
                              intra_op_num_threads=min(os.cpu_count() or 2, 4), inter_op_num_threads=1,
                              det_limit_side_len=2880)
        result, _ = ENGINE(png)
    data = [{'box': row[0], 'text': row[1], 'score': float(row[2])} for row in (result or [])]
    return normalize_umi({'code': 100 if data else 101, 'data': data}, width, height)

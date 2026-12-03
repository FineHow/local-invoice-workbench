import base64
import json
import logging
import sys
import threading
import time
from pathlib import Path
from urllib.parse import urlparse

import httpx

from .parser import parse_invoice, ordered_lines
from .storage import ROOT, RESOURCES, DATA, settings, umi_base_url
from .engine_process import start_engine
from .umi_runtime import prepare_runtime

UMI_LOCK = threading.Lock()  # Umi's own HTTP documentation recommends serial requests.
START_LOCK = threading.Lock()
OWNED_PROCESS = None
START_TIMEOUT = 40
log = logging.getLogger(__name__)


def local_url(url):
    parsed = urlparse(url)
    if parsed.scheme != 'http' or parsed.hostname not in ('127.0.0.1', 'localhost', '::1') or parsed.username:
        raise ValueError('离线服务地址必须是本机 http://127.0.0.1 或 localhost 地址')
    if parsed.path not in ('', '/') or parsed.query or parsed.fragment or parsed.password:
        raise ValueError('本机地址只填写主机和端口，例如 http://127.0.0.1:1224')
    if parsed.port == 0:
        raise ValueError('本机端口必须在 1–65535 之间')
    return url.rstrip('/')


def validate_settings(value):
    if value['localBackend'] not in ('umi', 'rapid'):
        raise ValueError('无效的本地引擎')
    local_url(value['localUrl'])
    if value['cloudProvider'] not in ('umi', 'textin') or value['umiProtocol'] != 'direct':
        raise ValueError('无效的云端服务类型')
    umi_base_url(value['umiUrl'])
    if value['textinUrl']:
        p = urlparse(value['textinUrl'])
        if p.scheme not in ('http', 'https') or not p.hostname or p.username or p.password or p.fragment:
            raise ValueError('云端地址必须是有效的 HTTP/HTTPS 地址')
        if p.scheme != 'https':
            raise ValueError('TextIn 密钥必须通过 HTTPS 发送')


def find_exe(config):
    if config.get('localExe'):
        path = Path(config['localExe'])
        if path.is_file() and path.name.lower() == 'umi-ocr.exe':
            return path.resolve()
        log.warning('Saved Umi path is unavailable; looking for the bundled runtime')
    bases = (ROOT, RESOURCES) if getattr(sys, 'frozen', False) else (ROOT, ROOT.parent, RESOURCES)
    for base in bases:
        for path in (base / 'runtime/Umi-OCR/Umi-OCR.exe', base / 'Umi-OCR_Paddle_v2.1.5/Umi-OCR.exe', base / 'Umi-OCR/Umi-OCR.exe'):
            if path.is_file():
                return path.resolve()
    raise ValueError('没有找到随软件携带的 UmiOCR。请解压并复制整个工作台文件夹（包含 runtime/Umi-OCR），无需另外安装 UmiOCR；也可填写有效的 Umi-OCR.exe 路径')


def umi_ready(client, url):
    response = client.get(url + '/api/ocr/get_options')
    response.raise_for_status()
    options = response.json()
    if not isinstance(options, dict) or not {'data.format', 'tbpu.parser'} <= options.keys():
        raise ValueError('本地端口返回的内容不是 UmiOCR 服务')


def ensure_local(config):
    global OWNED_PROCESS
    url = local_url(config['localUrl'])
    if not START_LOCK.acquire(timeout=START_TIMEOUT + 2):
        raise ValueError('本地引擎正在启动，请稍后再检查')
    try:
        with httpx.Client(timeout=httpx.Timeout(.8, connect=.3), trust_env=False, follow_redirects=False) as client:
            try:
                umi_ready(client, url)
                return url
            except (httpx.ConnectError, httpx.ConnectTimeout):
                if not config['autoStart']:
                    raise ValueError('本地 UmiOCR 未连接。请启动 UmiOCR 并开启 HTTP 服务（默认 1224 端口）')
            except (httpx.HTTPError, ValueError) as exc:
                raise ValueError('本地端口已被其他服务占用或服务无响应，请检查本机 UmiOCR 地址和端口') from exc
            exe = find_exe(config)
            if OWNED_PROCESS is None or OWNED_PROCESS.poll() is not None:
                if exe == (ROOT / 'runtime/Umi-OCR/Umi-OCR.exe').resolve() or exe == (RESOURCES / 'runtime/Umi-OCR/Umi-OCR.exe').resolve():
                    try:
                        prepare_runtime(exe, urlparse(url).port or 80)
                    except OSError as exc:
                        raise ValueError('无法写入随包引擎配置，请将整个工作台解压到当前用户可写的目录后重试') from exc
                log.info('Starting bundled/local UmiOCR: %s', exe)
                OWNED_PROCESS = start_engine(exe, DATA / 'umi-startup.log')
            deadline = time.monotonic() + START_TIMEOUT
            while time.monotonic() < deadline:
                try:
                    umi_ready(client, url)
                    return url
                except (httpx.HTTPError, ValueError):
                    code = OWNED_PROCESS.poll()
                    if code is not None:
                        log.error('UmiOCR exited during startup: %s', code)
                        raise ValueError(f'本地引擎启动后退出（代码 {code}）。请检查软件包是否完整或被安全软件隔离，详情见数据目录的 umi-startup.log')
                    time.sleep(.25)
    finally:
        START_LOCK.release()
    raise ValueError(f'UmiOCR 启动超过 {START_TIMEOUT} 秒。设置已保存，请检查引擎日志及 HTTP 服务端口后重试')


def normalize_umi(response, width, height):
    code = response.get('code')
    if code != 100:
        raise ValueError('UmiOCR 未检测到文字' if code == 101 else f'UmiOCR 返回错误 {code}: {str(response.get("data", ""))[:250]}')
    raw = response.get('data', [])
    if isinstance(raw, str):
        return parse_invoice(raw)
    blocks = []
    for b in raw:
        box = b.get('box', [])
        if len(box) != 4:
            continue
        xs, ys = [p[0] for p in box], [p[1] for p in box]
        blocks.append(dict(text=b.get('text', ''), x=min(xs)/width, y=min(ys)/height,
                           w=(max(xs)-min(xs))/width, h=(max(ys)-min(ys))/height))
    text = '\n'.join(ordered_lines(blocks))
    scores = [b['score'] for b in raw if isinstance(b.get('score'), (int, float))]
    result = parse_invoice(text, blocks, sum(scores)/len(scores)*100 if scores else None)
    result['ocrBlocks'] = blocks
    return result


def textin_result(payload):
    if payload.get('code') != 200:
        # Never surface authentication headers or credentials.
        raise ValueError(f'TextIn 业务错误 {payload.get("code")}：{str(payload.get("message", "请求失败"))[:200]}')
    raw = payload.get('data', {})
    blocks = []
    for el in raw.get('elements', []):
        coords = el.get('coordinates', [])
        if len(coords) == 8 and el.get('text') and el.get('type') != 'Table':
            xs, ys = coords[::2], coords[1::2]
            blocks.append(dict(text=el['text'], x=min(xs), y=min(ys), w=max(xs)-min(xs), h=max(ys)-min(ys)))
        if el.get('type') == 'Table':
            for cell in el.get('table_structure', {}).get('cells', []):
                c = cell.get('coordinates', [])
                if len(c) == 8:
                    blocks.append(dict(text=cell.get('text', ''), x=min(c[::2]), y=min(c[1::2]), w=max(c[::2])-min(c[::2]), h=max(c[1::2])-min(c[1::2])))
    text = '\n'.join(ordered_lines(blocks)) if blocks else raw.get('markdown', '')
    if not text.strip():
        raise ValueError('TextIn 未返回可解析的文本')
    result = parse_invoice(text, blocks)
    result['ocrBlocks'] = blocks
    return result


def recognize(png, width, height, engine, config=None):
    config = config or settings()
    if engine != 'local':
        validate_settings(config)
    if engine == 'local' and config.get('localBackend') == 'rapid':
        from .rapid_engine import recognize_rapid
        return recognize_rapid(png, width, height)
    if engine == 'local' or config['cloudProvider'] == 'umi':
        url = ensure_local(config) if engine == 'local' else umi_base_url(config['umiUrl'])
        if not url:
            raise ValueError('请先配置服务器 UmiOCR 地址')
        url += '/api/ocr'
        headers = {'Authorization': f'Bearer {config["umiToken"]}'} if engine != 'local' and config['umiToken'] else {}
        # Local HTTP always bypasses machine proxy settings and never follows redirects.
        with UMI_LOCK, httpx.Client(timeout=180, trust_env=False, follow_redirects=False) as client:
            response = client.post(url, headers=headers, json={'base64': base64.b64encode(png).decode(),
                'options': {'data.format': 'dict', 'tbpu.parser': 'none', 'ocr.cls': True, 'ocr.limit_side_len': 4320}})
            response.raise_for_status()
            return normalize_umi(response.json(), width, height)
    if not config['textinAppId'] or not config['textinSecret']:
        raise ValueError('请先配置 TextIn App ID 和 Secret Code')
    with httpx.Client(timeout=240, follow_redirects=False) as client:
        response = client.post(config['textinUrl'], headers={'x-ti-app-id': config['textinAppId'], 'x-ti-secret-code': config['textinSecret']},
            files={'file': ('page.png', png, 'image/png'), 'config': (None, json.dumps({'capabilities': {'include_table_structure': True}}), 'application/json')})
        response.raise_for_status()
        return textin_result(response.json())


def check(engine, config):
    if engine != 'local':
        validate_settings(config)
    if engine == 'local' and config.get('localBackend') == 'rapid':
        import rapidocr_onnxruntime
        model_dir = Path(rapidocr_onnxruntime.__file__).parent / 'models'
        if len(list(model_dir.glob('*.onnx'))) < 3:
            raise ValueError('本地 OCR 模型不完整')
        return 'RapidOCR 本地模型已就绪，首次识别时加载，全程无需外网'
    if engine == 'local':
        ensure_local(config)
        return 'UmiOCR 已连接，可以识别（使用本机引擎，无需另行安装）'
    elif config['cloudProvider'] == 'umi':
        url = umi_base_url(config['umiUrl'])
        if not url:
            raise ValueError('请先配置服务器 UmiOCR 地址')
    else:
        if not config['textinAppId'] or not config['textinSecret']:
            raise ValueError('缺少 TextIn 凭据')
        return 'TextIn 配置已检查；上传票据时验证凭据与权限（此操作未发起计费识别）'
    headers = {'Authorization': f'Bearer {config["umiToken"]}'} if engine != 'local' and config['umiToken'] else {}
    with httpx.Client(timeout=10, trust_env=False) as client:
        r = client.get(url + '/api/ocr/get_options', headers=headers)
        r.raise_for_status()
        if not isinstance(r.json(), dict):
            raise ValueError('返回内容不是 UmiOCR 服务')
    return 'UmiOCR 已连接，可以识别'
